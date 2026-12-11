"""One JSON spec -> weapon + retargeted, gripped, damage-windowed clips. Driven by `gf ue5-moveset`."""
import json

import unreal

from . import anim, audio, combat, grip, layer, locomotion, meshes, rootfix
from .assets import save

MAX_SLIDE_CM_S = 15.0
MAX_SLIDE_RATIO = 0.08  # of the clip's own ground speed


def build(spec):
    """See kits/ue5-aaa/specs/greatsword.json for the format. Returns a report; report["ok"] is the verdict."""
    two_handed = bool(spec.get("two_handed", False))
    clips = spec["clips"]
    names = [c["name"] for c in clips]
    if spec["grip_from"] not in names:
        raise ValueError("grip_from must name one of the clips: " + ", ".join(names))
    for i, c in enumerate(clips):
        if c.get("upper_from") and c["upper_from"] not in names[:i]:
            raise ValueError("%s: upper_from must name a clip listed before it" % c["name"])
    for c in clips:
        anim.retarget(c["fbx"], c["name"], c.get("root_motion", True))

    base = anim.ROOT + "/Manny/"
    fit, info = anim.fit_grip(base + "A_" + spec["grip_from"], two_handed)
    report = {"grip": info, "clips": {}, "problems": []}
    if not info["ok"]:
        report["problems"].append("grip: hands never line up in grip_from; choose another clip")

    off_hand = spec.get("off_hand_cm", -14.0)
    for c in clips:
        path = base + "A_" + c["name"]
        row = {}
        if two_handed and c.get("two_handed", True) and not c.get("upper_from"):
            row["bake"] = grip.bake_two_handed(path, fit, off_hand)
            if not row["bake"]["ok"]:
                report["problems"].append(c["name"] + ": left hand does not reach the handle")
        if c.get("upper_from"):  # must come after that clip in the list: it is copied as already baked
            row["upper_tracks"] = layer.upper_body(path, base + "A_" + c["upper_from"])
        rootfix.sync_ik_bones(path)
        report["problems"] += ["%s: %s" % (c["name"], p) for p in rootfix.problems(path)]
        row["motion"] = anim.measure(path)
        slide = row["motion"]["planted_slide_cm_s_median"]
        speed = max(row["motion"]["root_travel_cm"]) / row["motion"]["length_s"]
        if slide is not None and slide > max(MAX_SLIDE_CM_S, MAX_SLIDE_RATIO * speed):
            report["problems"].append("%s: feet slide %.1f cm/s" % (c["name"], slide))
        if c.get("attack"):
            montage = base + "AM_" + c["name"]
            combat.montage(path, montage)
            windows = [tuple(w) for w in c["windows"]] if c.get("windows") else anim.suggest_windows(path)
            combat.set_trace_windows(montage, [(a, b, c.get("damage_scale", 1.0)) for a, b in windows])
            row["montage"], row["windows"] = montage, windows
        report["clips"][c["name"]] = row

    w = spec["weapon"]
    folder = "/Game/GF/Weapons/" + w["name"]
    mesh = meshes.import_mesh(w["glb"], folder, nanite=False, complex_collision=False)[0]
    tip = unreal.load_asset(mesh).get_bounding_box().max.z - 2.0
    data = combat.weapon_data(
        folder + "/DA_" + w["name"],
        mesh,
        attach_socket="hand_r",
        grip_offset=fit,
        two_handed=two_handed,
        blade_base=unreal.Vector(0, 0, w.get("blade_base_cm", 15.0)),
        blade_tip=unreal.Vector(0, 0, tip),
        blade_radius=w.get("blade_radius_cm", 5.0),
        damage=w.get("damage", 1.0),
        hitstop=w.get("hitstop_s", 0.08),
    )
    if w.get("sounds"):
        with open(w["sounds"]["manifest"], encoding="utf-8") as fp:
            report["sounds"] = audio.equip(json.load(fp), folder + "/DA_" + w["name"], w["sounds"]["swing"], w["sounds"]["impact"])
    if w.get("impact_vfx"):
        vfx = unreal.load_asset(w["impact_vfx"])
        if vfx is None:
            report["problems"].append("impact_vfx %s does not exist: run gf ue5-vfx first" % w["impact_vfx"])
        else:
            data.set_editor_property("impact_vfx", vfx)
            save(data)
    if w.get("impact_shake"):
        data.set_editor_property("impact_shake", unreal.load_class(None, w["impact_shake"]))
        save(data)
    react = None
    if spec.get("hit_react"):
        react = base + "AM_" + spec["hit_react"]
        combat.montage(base + "A_" + spec["hit_react"], react)
        unreal.EditorAssetLibrary.save_asset(react)
    for bp in spec.get("equip", []):
        combat.add_melee(bp, data, react)
    if spec.get("locomotion"):
        report["locomotion"] = _locomotion(spec, report["clips"])
    report["weapon"] = {"mesh": mesh, "blade_tip_cm": round(tip, 1)}
    report["ok"] = not report["problems"]
    return report


def _locomotion(spec, rows):
    """spec["locomotion"] = {"idle": clip, "walk": clip, "run": clip, "combo": clip}"""
    loco = spec["locomotion"]
    base = anim.ROOT + "/Manny/"

    def speed(name):
        m = rows[name]["motion"]
        return max(m["root_travel_cm"]) / m["length_s"]

    seq = {k: unreal.load_asset(base + "A_" + loco[k]) for k in ("idle", "walk", "run")}
    run_speed = round(speed(loco["run"]))
    name = spec["weapon"]["name"]
    bs = locomotion.blend_space(name, seq["idle"], seq["walk"], seq["run"], speed(loco["walk"]), run_speed)
    abp = locomotion.anim_blueprint(name, seq["idle"], bs)
    montage = sections = None
    if loco.get("combo"):
        montage = rows[loco["combo"]]["montage"]
        sections = locomotion.combo(montage, rows[loco["combo"]]["windows"])
    for bp in spec.get("equip", []):
        locomotion.apply(bp, abp, run_speed, montage, sections, spec.get("tint", {}).get(bp))
    return {"run_speed_cm_s": run_speed, "walk_speed_cm_s": round(speed(loco["walk"])), "combo_sections": sections}
