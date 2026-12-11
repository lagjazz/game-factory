"""Warmed-up beauty shots. SceneCapture2D one-shots are forbidden: they do not converge Lumen."""
import unreal


def camera(label, location, look_at, fov=45.0):
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    cam = next((a for a in sub.get_all_level_actors() if a.get_actor_label() == label), None)
    if cam is None:
        cam = sub.spawn_actor_from_class(unreal.CameraActor, unreal.Vector(*location))
        cam.set_actor_label(label)
    loc = unreal.Vector(*location)
    rot = unreal.MathLibrary.find_look_at_rotation(loc, unreal.Vector(*look_at))
    cam.set_actor_location_and_rotation(loc, rot, False, False)
    cam.camera_component.set_field_of_view(fov)
    cam.camera_component.set_constraint_aspect_ratio(False)
    return cam


def shoot(label, path, res=(1920, 1080), delay=4.0):
    """Asynchronous: returns at once, file appears after `delay` seconds of warm-up."""
    cam = camera_by_label(label)
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    for cmd in ("r.Lumen.ScreenProbeGather.Temporal.MaxFramesAccumulated 20", "r.Streaming.FullyLoadUsedTextures 1"):
        unreal.SystemLibrary.execute_console_command(world, cmd)
    unreal.AutomationLibrary.finish_loading_before_screenshot()  # shaders and textures, or you get a checkerboard
    unreal.AutomationLibrary.take_high_res_screenshot(res[0], res[1], path, cam, delay=delay, force_game_view=True)
    return path


def camera_by_label(label):
    for a in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
        if a.get_actor_label() == label and isinstance(a, unreal.CameraActor):
            return a
    raise LookupError("no camera labelled " + label)
