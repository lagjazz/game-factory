"""Combat hit test in Play-In-Editor. Three editor jobs: begin() -> swing() -> end(). Driven by `gf ue5-hittest`."""
import json
import time

import unreal

ENEMY = "/Game/Variant_Combat/Blueprints/AI/BP_CombatEnemy.BP_CombatEnemy_C"
MAP = "/Game/GF/Maps/GFTestFloor"
GAME_MODE = "/Game/Variant_Combat/Blueprints/BP_CombatGameMode.BP_CombatGameMode_C"


def _levels():
    return unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)


def _make_test_floor():
    """Flat, empty, 200 m: results must not depend on slopes or walls."""
    _levels().new_level(MAP)
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    floor = sub.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, -50))
    floor.static_mesh_component.set_static_mesh(unreal.load_asset("/Engine/BasicShapes/Cube"))
    floor.set_actor_scale3d(unreal.Vector(200, 200, 1))
    sub.spawn_actor_from_class(unreal.PlayerStart, unreal.Vector(0, 0, 100))
    sub.spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 500), unreal.Rotator(roll=0, pitch=-50, yaw=30))
    sub.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 500))
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    world.get_world_settings().set_editor_property("default_game_mode", unreal.load_class(None, GAME_MODE))
    _levels().save_current_level()


def begin(map_path=MAP, enemy=ENEMY):
    """Open the map, add a passive target and press Play. The map is never saved."""
    if _levels().is_in_play_in_editor():
        raise RuntimeError("already playing: run end() first")
    if map_path == MAP and not unreal.EditorAssetLibrary.does_asset_exist(MAP):
        _make_test_floor()
    elif not _levels().load_level(map_path):
        raise RuntimeError("cannot load " + map_path)
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    start = next(a for a in sub.get_all_level_actors() if isinstance(a, unreal.PlayerStart))
    cls = unreal.load_class(None, enemy)
    target = sub.spawn_actor_from_class(cls, start.get_actor_location() + unreal.Vector(400, 0, 0))
    target.set_editor_property("auto_possess_ai", unreal.AutoPossessAI.DISABLED)
    target.set_actor_label("GFTarget")
    unreal.GFMontageTools.play_in_new_window()


def end():
    if _levels().is_in_play_in_editor():
        _levels().editor_request_end_play()


def swing(montage_path, distance_cm, out, seconds=5.0):
    """Put the target `distance_cm` in front of the player, play the montage, write a JSON report to `out`."""
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_game_world()
    if world is None:
        raise RuntimeError("not playing yet")
    player = unreal.GameplayStatics.get_player_pawn(world, 0)
    target = next(a for a in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.Character) if a != player)
    player.set_actor_rotation(unreal.Rotator(0, 0, 0), False)
    origin = player.get_actor_location()
    target.set_actor_location_and_rotation(origin + unreal.Vector(distance_cm, 0, 0), unreal.Rotator(0, 0, 180), False, True)
    rep = {"distance_cm": distance_cm, "hits": [], "hitstop_frames": 0, "frames": 0}
    t0 = time.time()

    def on_hit(hit):
        p = hit.location
        rep["hits"].append({"t": round(time.time() - t0, 2), "side": str(hit.side), "at": [round(p.x), round(p.y), round(p.z)]})

    player.get_component_by_class(unreal.GFMeleeComponent).on_melee_hit.add_callable(on_hit)
    hp0 = target.get_editor_property("current_hp")
    rep["montage_s"] = player.play_anim_montage(unreal.load_asset(montage_path))

    def tick(_dt):
        try:
            rep["frames"] += 1
            rep["hitstop_frames"] += int(player.custom_time_dilation < 0.5)
            if time.time() - t0 < seconds:
                return
            rep["player_moved_cm"] = round((player.get_actor_location() - origin).length())
            alive = unreal.SystemLibrary.is_valid(target)
            rep["damage"] = round(hp0 - (target.get_editor_property("current_hp") if alive else 0.0), 2)
        except Exception as exc:  # the report must always appear, or the caller waits forever
            rep["error"] = repr(exc)
        unreal.unregister_slate_post_tick_callback(handle)
        with open(out, "w", encoding="utf-8") as fp:
            json.dump(rep, fp, indent=1)

    handle = unreal.register_slate_post_tick_callback(tick)


def walk(out, seconds=4.0, clicks=(), shots=None):
    """Run forward, then stop and (optionally) press attack at each time in `clicks`. Report to `out`.

    shots = {"path.png": time} saves in-game screenshots.
    """
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_game_world()
    if world is None:
        raise RuntimeError("not playing yet")
    player = unreal.GameplayStatics.get_player_pawn(world, 0)
    for a in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.Character):
        if a != player:
            a.set_actor_location(player.get_actor_location() + unreal.Vector(0, 0, 5000), False, True)
    mesh = player.mesh
    rows, sections, events, todo = [], [], [], sorted(clicks)
    t0, start = time.time(), player.get_actor_location()
    pending = sorted((t, path) for path, t in (shots or {}).items())

    def foot(b):
        v = mesh.get_socket_location(b)
        return (v.x, v.y, v.z)

    def tick(dt):
        try:
            now = time.time() - t0
            if now < seconds:
                player.add_movement_input(unreal.Vector(1, 0, 0), 1.0, True)
                if now > 1.5:  # up to speed
                    rows.append((unreal.GameplayStatics.get_time_seconds(world), player.get_velocity().length(), foot("ball_l"), foot("ball_r")))
            while pending and now >= pending[0][0]:
                unreal.SystemLibrary.execute_console_command(world, "HighResShot 1280x720 filename=\"%s\"" % pending.pop(0)[1])
            while todo and now >= todo[0]:
                todo.pop(0)
                player.do_combo_attack_start()
            montage = player.get_current_montage()
            if montage:
                name = str(mesh.get_anim_instance().montage_get_current_section(montage))
                if not sections or sections[-1] != name:
                    sections.append(name)
                    events.append([round(now, 2), name, montage.get_name()])
            if now < (max(clicks) + 3.0 if clicks else seconds):
                return
            rep = _walk_report(rows, sections, (player.get_actor_location() - start).length())
        except Exception as exc:
            rep = {"error": repr(exc)}
        unreal.unregister_slate_post_tick_callback(handle)
        with open(out, "w", encoding="utf-8") as fp:
            json.dump(rep, fp, indent=1)

    handle = unreal.register_slate_post_tick_callback(tick)


def _walk_report(rows, sections, moved):
    floor = min(min(r[2][2], r[3][2]) for r in rows)
    slides = []
    for a, b in zip(rows, rows[1:]):
        for k in (2, 3):
            if b[0] > a[0] and max(a[k][2], b[k][2]) < floor + 2.5:
                slides.append(((a[k][0] - b[k][0]) ** 2 + (a[k][1] - b[k][1]) ** 2) ** 0.5 / (b[0] - a[0]))
    slides.sort()
    speeds = sorted(r[1] for r in rows)
    lift = max(max(r[2][2], r[3][2]) for r in rows) - floor
    speed = speeds[len(speeds) // 2]
    slide = slides[len(slides) // 2] if slides else None
    return {
        "speed_cm_s": round(speed),
        "moved_cm": round(moved),
        "frames": len(rows),
        "foot_lift_cm": round(lift, 1),
        "planted_slide_cm_s": None if slide is None else round(slide, 1),
        "slide_ratio": None if slide is None else round(slide / max(speed, 1.0), 2),
        "combo_sections": sections,
    }
