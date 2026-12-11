"""Static mesh import with Nanite on and collision checked."""
import os

import unreal

from .assets import save


def import_mesh(path, dest, nanite=True, complex_collision=True):
    """Import a GLB/FBX into dest ('/Game/...'). Returns the StaticMesh paths."""
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    if not dest.startswith("/Game/"):
        raise ValueError("dest must start with /Game/: " + dest)
    task = unreal.AssetImportTask()
    task.set_editor_properties(
        {"filename": path, "destination_path": dest, "automated": True, "replace_existing": True, "save": True}
    )
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    meshes = []
    # only what this import produced: the folder may hold older assets
    for asset_path in task.get_editor_property("imported_object_paths"):
        asset = unreal.load_asset(str(asset_path))
        if isinstance(asset, unreal.StaticMesh):
            configure(asset, nanite, complex_collision)
            meshes.append(asset.get_path_name())
    if not meshes:
        raise RuntimeError("import produced no StaticMesh: " + path)
    return meshes


def configure(mesh, nanite=True, complex_collision=True):
    if mesh.get_editor_property("nanite_settings").enabled != nanite:
        s = mesh.get_editor_property("nanite_settings")
        s.enabled = nanite
        unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem).set_nanite_settings(mesh, s, True)
    if complex_collision:
        body = mesh.get_editor_property("body_setup")
        body.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
    save(mesh)


def place(mesh_path, label, location=(0, 0, 0), rotation=(0, 0, 0), scale=1.0):
    """rotation = (roll, pitch, yaw) degrees. Re-uses the actor with the same label."""
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    actor = next((a for a in actors.get_all_level_actors() if a.get_actor_label() == label), None)
    if actor is None:
        actor = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
        actor.set_actor_label(label)
    actor.static_mesh_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    actor.static_mesh_component.set_static_mesh(unreal.load_asset(mesh_path))
    actor.set_actor_location_and_rotation(unreal.Vector(*location), unreal.Rotator(*rotation), False, False)
    actor.set_actor_scale3d(unreal.Vector(scale, scale, scale))
    actor.static_mesh_component.set_mobility(unreal.ComponentMobility.STATIC)
    return actor
