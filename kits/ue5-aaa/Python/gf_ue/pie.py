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
    if enemy is None:  # a level that brings its own
        unreal.GFMontageTools.play_in_new_window()
        return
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


REACH_CM = 170.0


def fight(out, seconds=60.0, shot_dir=None, wait=20.0):
    """A bot plays the open level: walks up to the nearest enemy and attacks until one side is dead."""
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_game_world()
    if world is None:
        raise RuntimeError("not playing yet")
    player = unreal.GameplayStatics.get_player_pawn(world, 0)
    enemies = list(unreal.GameplayStatics.get_all_actors_of_class(world, unreal.CombatEnemy))
    state = {"t0": time.time(), "press": 0.0, "shot": 0.0, "frames": 0, "game0": unreal.GameplayStatics.get_time_seconds(world), "ended": None, "shots": 0}
    home = [e.get_actor_location() for e in enemies]
    moved, swung = [0.0] * len(enemies), [False] * len(enemies)
    dead, hp = [False] * len(enemies), [e.get_editor_property("current_hp") for e in enemies]
    full = list(hp)
    hp0 = player.get_editor_property("current_hp")
    low = [hp0]

    def observe(now):
        for i, e in enumerate(enemies):
            if dead[i]:
                continue
            if not unreal.SystemLibrary.is_valid(e) or e.get_editor_property("current_hp") <= 0:
                dead[i] = True
                continue
            if hp[i] >= full[i]:  # after the first hit it may just be knocked back
                moved[i] = max(moved[i], (e.get_actor_location() - home[i]).length())
            playing = e.get_current_montage()
            swung[i] = swung[i] or (playing is not None and playing in (e.get_editor_property("combo_attack_montage"), e.get_editor_property("charged_attack_montage")))
            life = e.get_editor_property("current_hp")
            if life < hp[i]:
                hp[i] = life
                if shot_dir and now - state["shot"] > 1.0 and state["shots"] < 4:
                    state["shot"], state["shots"], state["due"] = now, state["shots"] + 1, now + 0.12
        if state.get("due") and now >= state["due"]:  # past the hitstop, with the sparks in the air
            state["due"] = None
            unreal.SystemLibrary.execute_console_command(world, "HighResShot 1280x720 filename=\"%s/hit_%d.png\"" % (shot_dir, state["shots"]))
        low[0] = min(low[0], player.get_editor_property("current_hp"))

    def steer(now):
        if now < wait and low[0] == hp0 and not any(swung):
            return  # stand still first: will they come and fight?
        alive = [e for e, d in zip(enemies, dead) if not d]
        me = player.get_actor_location()
        near = min(alive, key=lambda e: (e.get_actor_location() - me).length())
        to = near.get_actor_location() - me
        to.z = 0.0
        player.add_movement_input(unreal.MathLibrary.normal(to), 1.0 if to.length() > REACH_CM else 0.15, False)
        if to.length() < REACH_CM and now - state["press"] > 0.3:
            state["press"] = now
            player.do_combo_attack_start()
        player.get_controller().set_control_rotation(unreal.Rotator(roll=0, pitch=-15, yaw=unreal.MathLibrary.conv_vector_to_rotator(to).yaw))

    def tick(_dt):
        now = time.time() - state["t0"]
        try:
            state["frames"] += 1
            observe(now)
            if low[0] <= 0:
                state["ended"] = "player died"
            elif all(dead):
                state["ended"] = "enemies dead"
            elif now > seconds:
                state["ended"] = "time up"
            else:
                steer(now)
                return
            rep = {
                "ended": state["ended"],
                "seconds": round(now, 1),
                "fps": round(state["frames"] / max(now, 0.01)),
                "enemies": len(enemies),
                "killed": sum(dead),
                "enemies_moved_cm": [round(m) for m in moved],
                "enemies_attacked": sum(swung),
                "player_hp": [hp0, low[0]],
            }
        except Exception as exc:
            rep = {"error": repr(exc)}
        unreal.unregister_slate_post_tick_callback(handle)
        with open(out, "w", encoding="utf-8") as fp:
            json.dump(rep, fp, indent=1)

    handle = unreal.register_slate_post_tick_callback(tick)
