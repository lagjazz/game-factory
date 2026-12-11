"""Give a template character its own idle/run and a press-to-continue combo."""
import unreal

from .assets import save

EAL = unreal.EditorAssetLibrary
BASE_ABP = "/Game/Variant_Combat/Anims/ABP_Manny_Combat"
BASE_BS = "/Game/Characters/Mannequins/Anims/Unarmed/BS_Idle_Walk_Run"
BASE_IDLE = "/Game/Characters/Mannequins/Anims/Unarmed/MM_Idle"
FOLDER = "/Game/GF/Anim/Manny"
MANNY = "/Game/Characters/Mannequins/Meshes/SKM_Manny_Simple"
BLEND_OUT = 0.15  # seconds
WALK_UP_TO = 200.0  # blend-space rows below this speed (cm/s) use the walk clip


def _fresh_copy(src, dst):
    if EAL.does_asset_exist(dst):
        EAL.delete_asset(dst)
    copy = EAL.duplicate_asset(src, dst)
    if copy is None:
        raise RuntimeError("cannot copy %s to %s" % (src, dst))
    return copy


def blend_space(name, idle, walk, run, walk_speed, run_speed):
    """Template blend space with our clips. Play rates are matched to ground speed, so feet do not skate."""
    bs = _fresh_copy(BASE_BS, FOLDER + "/BS_" + name)
    samples = list(bs.get_editor_property("sample_data"))
    for s in samples:
        speed = s.get_editor_property("sample_value").y
        if speed <= 1.0:
            clip, rate = idle, 1.0
        elif speed <= WALK_UP_TO:
            clip, rate = walk, speed / walk_speed
        else:
            clip, rate = run, speed / run_speed
        s.set_editor_property("animation", clip)
        s.set_editor_property("rate_scale", max(0.5, min(2.0, rate)))
    bs.set_editor_property("sample_data", samples)
    save(bs)
    return bs


def anim_blueprint(name, idle, bs):
    """Child of the template ABP with idle and walk/run swapped: no graph editing."""
    path = FOLDER + "/ABP_" + name
    if EAL.does_asset_exist(path):
        abp = unreal.load_asset(path)
    else:
        parent = unreal.load_asset(BASE_ABP)
        f = unreal.AnimBlueprintFactory()
        f.set_editor_property("parent_class", parent.generated_class())
        f.set_editor_property("target_skeleton", unreal.load_asset(MANNY).get_editor_property("skeleton"))
        abp = unreal.AssetToolsHelpers.get_asset_tools().create_asset("ABP_" + name, FOLDER, unreal.AnimBlueprint, f)
    abp.add_node_asset_override(unreal.load_asset(BASE_IDLE), idle)
    abp.add_node_asset_override(unreal.load_asset(BASE_BS), bs)
    unreal.BlueprintEditorLibrary.compile_blueprint(abp)
    save(abp)
    return abp


def sections_from_windows(windows):
    """Cut a montage into one section per swing.

    Returns [(name, start, check)]. `check` is when a queued press continues to the next section (None for
    the last). It must come before the section starts to blend out, or the press is always lost. Swings
    too close together for that stay in one section.
    """
    out, start = [], 0.0
    for a, b in zip(windows, windows[1:]):
        check = a[1] + 0.04
        cut = max((a[1] + b[0]) / 2.0, check + BLEND_OUT + 0.04)
        if cut > b[0] - 0.05:
            continue
        out.append((start, check))
        start = cut
    out.append((start, None))
    return [("Melee%02d" % (i + 1), s, c) for i, (s, c) in enumerate(out)]


def combo(montage_path, windows):
    """Cut the montage into one section per swing and let the attack button continue it."""
    montage = unreal.load_asset(montage_path)
    parts = sections_from_windows(windows)
    names = [p[0] for p in parts]
    if not unreal.GFMontageTools.set_montage_sections(montage, names, [p[1] for p in parts]):
        raise RuntimeError("bad sections %s for %s" % (parts, montage_path))
    blend = montage.get_editor_property("blend_out")
    blend.set_editor_property("blend_time", BLEND_OUT)
    montage.set_editor_property("blend_out", blend)
    lib = unreal.AnimationLibrary
    track = "GFCombo"
    if track in [str(t) for t in lib.get_animation_notify_track_names(montage)]:
        lib.remove_animation_notify_events_by_track(montage, track)
    else:
        lib.add_animation_notify_track(montage, track)
    for _, _, check in parts:
        if check is not None:
            lib.add_animation_notify_event(montage, track, check, unreal.AnimNotify_CheckCombo)
    save(montage)
    return names


def _tinted(color):
    """Mannequin materials in another colour, so friend and foe can be told apart."""
    out = []
    for src in unreal.load_asset(MANNY).get_editor_property("materials"):
        parent = src.get_editor_property("material_interface")
        name = "%s_%02x%02x%02x" % ((parent.get_name(),) + tuple(int(c * 255) for c in color))
        path = FOLDER + "/" + name
        mi = unreal.load_asset(path) if EAL.does_asset_exist(path) else EAL.duplicate_asset(parent.get_path_name().split(".")[0], path)
        lib = unreal.MaterialEditingLibrary
        for param in lib.get_vector_parameter_names(mi):
            if any(k in str(param).lower() for k in ("tint", "color", "colour")):
                lib.set_material_instance_vector_parameter_value(mi, param, unreal.LinearColor(color[0], color[1], color[2], 1.0))
        save(mi)
        out.append(mi)
    return out


def apply(bp_path, abp, run_speed, montage_path=None, section_names=None, tint=None):
    """Put the mesh, animation, speed and combo on a character Blueprint."""
    bp = unreal.load_asset(bp_path)
    cdo = unreal.get_default_object(bp.generated_class())
    cdo.mesh.set_skeletal_mesh_asset(unreal.load_asset(MANNY))  # clips were fitted to these proportions
    cdo.mesh.set_anim_instance_class(abp.generated_class())
    cdo.character_movement.set_editor_property("max_walk_speed", run_speed * (1.0 if isinstance(cdo, unreal.CombatCharacter) else 0.75))
    if montage_path:
        cdo.set_editor_property("combo_attack_montage", unreal.load_asset(montage_path))
        cdo.set_editor_property("combo_section_names", section_names)
        if isinstance(cdo, unreal.CombatCharacter):  # enemies have no input to remember
            cdo.set_editor_property("combo_input_cache_time_tolerance", 0.6)
    if tint:
        cdo.mesh.set_editor_property("override_materials", _tinted(tint))
    unreal.BlueprintEditorLibrary.compile_blueprint(bp)
    save(bp)
