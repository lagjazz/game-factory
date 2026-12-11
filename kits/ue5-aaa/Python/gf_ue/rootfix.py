"""Make a retargeted clip obey Mannequin conventions.

Mixamo has no root bone, so the retargeter leaves the Mannequin's root at hip height and its ik_* bones
far from the limbs. Nothing looks wrong until the root is locked (locomotion): the body sinks into the
floor and the template's Foot IK drags the feet to the wrong place.
"""
import unreal

from .anim import _pose
from .assets import save

X = unreal.AnimPoseExtensions
WORLD = unreal.AnimPoseSpaces.WORLD
FOLLOWS = {"ik_foot_l": "foot_l", "ik_foot_r": "foot_r", "ik_hand_gun": "hand_r", "ik_hand_l": "hand_l", "ik_hand_r": "hand_r"}
PARENT = {"ik_foot_l": "ik_foot_root", "ik_foot_r": "ik_foot_root", "ik_hand_gun": "ik_hand_root", "ik_hand_l": "ik_hand_gun", "ik_hand_r": "ik_hand_gun"}
ONE = unreal.Vector(1, 1, 1)


def _times(path):
    seq = unreal.load_asset(path)
    keys = unreal.AnimationLibrary.get_num_frames(seq) + 1
    return seq, [seq.get_play_length() * i / (keys - 1) for i in range(keys)]


def _write(seq, tracks):
    have = {str(n) for n in unreal.AnimationLibrary.get_animation_track_names(seq)}
    ctl = seq.get_editor_property("controller")
    ctl.open_bracket("GF root fix", False)
    try:
        for bone, transforms in tracks.items():
            if bone not in have and not ctl.add_bone_curve(bone, False):
                raise RuntimeError("could not add track " + bone)
            keys = [t.translation for t in transforms], [t.rotation for t in transforms], [t.scale3d for t in transforms]
            if not ctl.set_bone_track_keys(bone, *keys, False):
                raise RuntimeError("could not write track " + bone)
    finally:
        ctl.close_bracket(False)
    save(seq)


def ground_root(path, in_place):
    """Root on the floor under the hips. In-place clips get steady travel, so hip sway stays in the hips."""
    seq, times = _times(path)
    poses = [_pose(path, t) for t in times]
    hips = [X.get_bone_pose(p, "pelvis", WORLD) for p in poses]
    first, last = hips[0].translation, hips[-1].translation
    tracks = {"root": [], "pelvis": []}
    for i, hip in enumerate(hips):
        k = i / (len(hips) - 1)
        at = first + (last - first) * k if in_place else hip.translation
        root = unreal.Transform(unreal.Vector(at.x, at.y, 0.0), unreal.Rotator(0, 0, 0), ONE)
        tracks["root"].append(root)
        tracks["pelvis"].append(unreal.MathLibrary.make_relative_transform(hip, root))
    _write(seq, tracks)


def sync_ik_bones(path):
    """ik_* bones onto the limbs they stand for. Run last: the grip bake moves the hands."""
    seq, times = _times(path)
    poses = [_pose(path, t) for t in times]
    ident = unreal.Transform(unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0), ONE)
    tracks = {b: [ident] * len(times) for b in ("ik_foot_root", "ik_hand_root")}
    for bone, limb in FOLLOWS.items():
        base = {"ik_foot_root": "root", "ik_hand_root": "root", "ik_hand_gun": "hand_r"}[PARENT[bone]]
        tracks[bone] = [
            unreal.MathLibrary.make_relative_transform(X.get_bone_pose(p, limb, WORLD), X.get_bone_pose(p, base, WORLD)) for p in poses
        ]
    _write(seq, tracks)


def problems(path):
    """What the Mannequin would trip over. Empty list = fine."""
    out = []
    _, times = _times(path)
    for t in times[:: max(1, len(times) // 8)]:
        pose = _pose(path, t)
        if abs(X.get_bone_pose(pose, "root", WORLD).translation.z) > 1.0:
            return ["root bone is not on the floor"]
        for bone, limb in FOLLOWS.items():
            gap = (X.get_bone_pose(pose, bone, WORLD).translation - X.get_bone_pose(pose, limb, WORLD).translation).length()
            if gap > 1.0:
                out.append("%s is %.0f cm from %s" % (bone, gap, limb))
        if out:
            return out
    return out
