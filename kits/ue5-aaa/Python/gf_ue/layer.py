"""Legs from one clip, upper body from another. Turns an unarmed run into an armed one."""
import unreal

from .anim import _pose
from .assets import save

X = unreal.AnimPoseExtensions
LOCAL = unreal.AnimPoseSpaces.LOCAL
LOWER = ("root", "pelvis", "thigh", "calf", "foot", "ball", "ik_", "interaction", "center_of_mass", "weapon_")


def is_upper(bone):
    return not bone.startswith(LOWER)


def upper_body(legs_path, upper_path):
    """Overwrite the upper body of legs_path with upper_path, one upper cycle per leg cycle."""
    seq, upper = unreal.load_asset(legs_path), unreal.load_asset(upper_path)
    keys = unreal.AnimationLibrary.get_num_frames(seq) + 1
    names = [str(n) for n in X.get_bone_names(_pose(upper_path, 0.0))]
    bones = [n for n in names if is_upper(n)]
    tracks = {b: ([], [], []) for b in bones}
    for i in range(keys):
        pose = _pose(upper_path, upper.get_play_length() * i / (keys - 1))
        for b in bones:
            t = X.get_bone_pose(pose, b, LOCAL)
            tracks[b][0].append(t.translation)
            tracks[b][1].append(t.rotation)
            tracks[b][2].append(t.scale3d)
    have = {str(n) for n in unreal.AnimationLibrary.get_animation_track_names(seq)}
    ctl = seq.get_editor_property("controller")
    ctl.open_bracket("GF upper body", False)
    written = 0
    try:
        for b in bones:
            if b in have:
                if not ctl.set_bone_track_keys(b, *tracks[b], False):
                    raise RuntimeError("could not write track " + b)
                written += 1
    finally:
        ctl.close_bracket(False)
    if "upperarm_l" not in have or "spine_01" not in have:
        raise RuntimeError("clip has no upper body tracks: " + legs_path)
    save(seq)
    return written
