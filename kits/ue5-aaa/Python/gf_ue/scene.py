"""Build a whole level from one JSON spec. Driven by `gf ue5-scene`. Format: docs/guides/04-environment.md"""
import json
import os
import random

import unreal

from .assets import save

from . import lighting, materials, meshes, shots

EAL = unreal.EditorAssetLibrary


def _level(path):
    les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if EAL.does_asset_exist(path):
        les.load_level(path)
    elif not les.new_level(path):
        raise RuntimeError("cannot create level " + path)
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for a in sub.get_all_level_actors():
        if a.get_actor_label().startswith("GF_") or isinstance(a, unreal.InstancedFoliageActor):
            sub.destroy_actor(a)


def _kit(kit_dir):
    """Import every piece of a modular kit once. Returns {piece: mesh path}."""
    with open(os.path.join(kit_dir, "modkit.json"), encoding="utf-8") as fp:
        manifest = json.load(fp)
    folder = "/Game/GF/Kits/" + os.path.basename(os.path.normpath(kit_dir))
    out = {}
    for piece, info in manifest.items():
        out[piece] = meshes.import_mesh(info["file"], folder + "/" + piece)[0]
    return out


def _apply_slots(component, slots):
    """slots = {slot name: material path}; slot names come from the kit: wall, trim, roof."""
    for i, name in enumerate(component.get_material_slot_names()):
        key = next((k for k in slots if str(name).lower().startswith(k)), None)
        if key:
            component.set_material(i, unreal.load_asset(slots[key]))


def _expand(item):
    """`repeat`: {"count": n, "step": [x, y, z]} turns one entry into a row."""
    rep = item.get("repeat", {"count": 1, "step": [0, 0, 0]})
    x, y, z = item.get("at", [0, 0, 0])
    for i in range(rep["count"]):
        if i in rep.get("skip", []):
            continue
        yield [x + rep["step"][0] * i, y + rep["step"][1] * i, z + rep["step"][2] * i]


def _ground_z(world, x, y):
    hit = unreal.SystemLibrary.line_trace_single(
        world, unreal.Vector(x, y, 20000), unreal.Vector(x, y, -20000), unreal.TraceTypeQuery.ECC_VISIBILITY, True, [], unreal.DrawDebugTrace.NONE, True
    )
    if hit is None:
        return None
    parts = hit.to_tuple()
    actor = parts[9]
    if actor is None or actor.get_actor_label() != "GF_ground":
        return None  # landed on a building
    return parts[4].z


def _foliage_type(mesh_path, folder="/Game/GF/Foliage"):
    name = "FT_" + mesh_path.rsplit(".", 1)[-1]
    path = folder + "/" + name
    if EAL.does_asset_exist(path):
        return unreal.load_asset(path)
    ft = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.FoliageType_InstancedStaticMesh, unreal.FoliageType_InstancedStaticMeshFactory())
    ft.set_editor_property("mesh", unreal.load_asset(mesh_path))
    save(ft)
    return ft


def _blocks_a_view(x, y, cameras):
    """True near a camera or in the strip between a camera and what it looks at."""
    for c in cameras:
        ax, ay = c["at"][:2]
        bx, by = c["look"][:2]
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy or 1.0
        t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / length2))
        away = ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2) ** 0.5
        if away < 4.0 + 5.0 * t:
            return True
    return False


def _scatter(world, item, library, cameras):
    """Seeded random scatter on the ground. Keeps out of `keep_out` boxes [x0, y0, x1, y1] (metres).

    Anything taller than 60 cm also stays out of every camera's line of sight.
    """
    rng = random.Random(item.get("seed", 1))
    paths = library[item["model"]]
    if "pick" in item:
        paths = [p for p in paths if any(k in p.lower() for k in item["pick"])] or paths
    x0, y0, x1, y1 = item["area"]
    lo, hi = item.get("scale", [0.85, 1.2])
    per = {p: [] for p in paths}
    tall = max(unreal.load_asset(p).get_bounding_box().max.z for p in paths) > 60.0
    tries = 0
    total = 0
    while total < item["count"] and tries < item["count"] * 6:
        tries += 1
        x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
        if any(a <= x <= c and b <= y <= d for a, b, c, d in item.get("keep_out", [])):
            continue
        if tall and _blocks_a_view(x, y, cameras):
            continue
        z = _ground_z(world, x * 100, y * 100)
        if z is None:
            continue
        s = rng.uniform(lo, hi)
        rot = unreal.Rotator(roll=rng.uniform(-3, 3), pitch=rng.uniform(-3, 3), yaw=rng.uniform(0, 360))
        t = unreal.Transform(unreal.Vector(x * 100, y * 100, z - 100 * item.get("sink", 0.02)), rot, unreal.Vector(s, s, s))
        per[rng.choice(paths)].append(t)
        total += 1
    for p, transforms in per.items():
        if transforms:
            unreal.InstancedFoliageActor.add_instances(world, _foliage_type(p), transforms)
    return total


def _light(label, at, spec):
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    a = sub.spawn_actor_from_class(unreal.PointLight, unreal.Vector(*[v * 100 for v in at]))
    a.set_actor_label(label)
    c = a.get_component_by_class(unreal.PointLightComponent)
    c.set_mobility(unreal.ComponentMobility.MOVABLE)
    c.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS)
    c.set_intensity(spec.get("candela", 60.0))
    c.set_attenuation_radius(spec.get("radius_m", 12.0) * 100)
    c.set_editor_property("use_temperature", True)
    c.set_temperature(spec.get("kelvin", 2200.0))
    c.set_editor_property("source_radius", 8.0)
    c.set_cast_shadows(True)


GAME_MODE = "/Game/Variant_Combat/Blueprints/BP_CombatGameMode.BP_CombatGameMode_C"
ENEMY = "/Game/Variant_Combat/Blueprints/AI/BP_CombatEnemy.BP_CombatEnemy_C"


def _gameplay(world, g):
    """{"start": [x, y, yaw], "enemies": [[x, y], ...], "arena": [x0, y0, x1, y1]}, metres. Makes the level playable."""
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    world.get_world_settings().set_editor_property("default_game_mode", unreal.load_class(None, GAME_MODE))

    def spawn(cls, label, x, y, z, yaw=0.0):
        a = sub.spawn_actor_from_class(cls, unreal.Vector(x * 100, y * 100, z), unreal.Rotator(roll=0, pitch=0, yaw=yaw))
        a.set_actor_label(label)
        return a

    x, y, yaw = (list(g["start"]) + [0.0])[:3]
    spawn(unreal.PlayerStart, "GF_start", x, y, 110.0, yaw)
    for i, (ex, ey) in enumerate(g.get("enemies", [])):
        face = unreal.MathLibrary.find_look_at_rotation(unreal.Vector(ex, ey, 0), unreal.Vector(x, y, 0)).yaw
        spawn(unreal.load_class(None, ENEMY), "GF_enemy_%d" % i, ex, ey, 110.0, face)
    x0, y0, x1, y1 = g["arena"]
    nav = spawn(unreal.NavMeshBoundsVolume, "GF_nav", (x0 + x1) / 2.0, (y0 + y1) / 2.0, 200.0)
    nav.set_actor_scale3d(unreal.Vector((x1 - x0) / 2.0, (y1 - y0) / 2.0, 5.0))  # the default brush is 2 m
    return {"enemies": len(g.get("enemies", []))}


def resize_navigation():
    """Scaling the volume from Python does not tell the navigation system; without this it bakes a 2 m square."""
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    system = unreal.NavigationSystemV1.get_navigation_system(world)
    for volume in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.NavMeshBoundsVolume):
        system.on_navigation_bounds_updated(volume)


def bake_navigation():
    """Ask for a navmesh. Must be its own job, some frames after resize_navigation()."""
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    for mesh in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.RecastNavMesh):
        # A rebuild on load does not finish before Play starts, and then there is no navmesh at all.
        mesh.set_editor_property("force_rebuild_on_load", False)
    unreal.SystemLibrary.execute_console_command(world, "RebuildNavigation")


def finish_navigation(enemies):
    """Save the navmesh. Returns the enemies standing where they cannot walk."""
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    stuck = []
    for i, (x, y) in enumerate(enemies):
        at = unreal.Vector(x * 100, y * 100, 100)
        if unreal.NavigationSystemV1.project_point_to_navigation(world, at, None, None, unreal.Vector(100, 100, 300)) is None:
            stuck.append("enemies[%d] at %s is not on walkable ground" % (i, [x, y]))
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
    return stuck


def build(spec):
    level = spec["level"]
    if not level.startswith("/Game/"):
        raise ValueError("level must start with /Game/")
    surf = {k: materials.surface(v["id"], v["maps"], v["size_m"], name=k, **v.get("params", {})) for k, v in spec["surfaces"].items()}
    kit = _kit(spec["kit_dir"])
    library = {k: [meshes.import_mesh(f, "/Game/GF/Models/" + k)[0] for f in files] for k, files in spec.get("models", {}).items()}
    _level(level)
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    report = {"pieces": 0, "scattered": {}, "missing_surface": []}

    default = {k: surf[v] for k, v in spec["slots"].items()}
    ground = meshes.place(meshes.import_mesh(spec["ground"]["glb"], "/Game/GF/Kits/ground")[0], "GF_ground")
    ground.static_mesh_component.set_material(0, unreal.load_asset(surf[spec["ground"]["surface"]]))

    for n, item in enumerate(spec["pieces"]):
        if item["piece"] not in kit:
            raise ValueError("unknown piece %r; have: %s" % (item["piece"], ", ".join(sorted(kit))))
        base = dict(default, wall=default["floor"]) if item["piece"] == "floor" and "floor" in default else default
        slots = dict(base, **{k: surf[v] for k, v in item.get("slots", {}).items()})
        for i, at in enumerate(_expand(item)):
            actor = meshes.place(kit[item["piece"]], "GF_%s_%d_%d" % (item["piece"], n, i), [v * 100 for v in at], (0, 0, item.get("yaw", 0)), item.get("scale", 1.0))
            _apply_slots(actor.static_mesh_component, slots)
            report["pieces"] += 1

    for n, item in enumerate(spec.get("props", [])):
        for i, at in enumerate(_expand(item)):
            meshes.place(library[item["model"]][item.get("index", 0)], "GF_prop_%d_%d" % (n, i), [v * 100 for v in at], (0, 0, item.get("yaw", 0)), item.get("scale", 1.0))
    for item in spec.get("scatter", []):
        report["scattered"][item["model"]] = report["scattered"].get(item["model"], 0) + _scatter(world, item, library, list(spec["cameras"].values()))
    for n, item in enumerate(spec.get("lights", [])):
        for i, at in enumerate(_expand(item)):
            _light("GF_light_%d_%d" % (n, i), at, item)

    lighting.setup(spec.get("lighting", "golden"))
    for name, c in spec["cameras"].items():
        shots.camera("GF_cam_" + name, [v * 100 for v in c["at"]], [v * 100 for v in c["look"]], c.get("fov", 50))
    if spec.get("gameplay"):
        report["gameplay"] = _gameplay(world, spec["gameplay"])
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
    report["models"] = {k: len(v) for k, v in library.items()}
    return report
