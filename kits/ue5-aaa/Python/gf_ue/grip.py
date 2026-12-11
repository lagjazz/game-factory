"""Two-handed grip baked into a retargeted Manny clip: both fists end up on the handle, no AnimBP node needed."""
import unreal

from .assets import save

from .anim import _fist, _pose

M = unreal.MathLibrary
X = unreal.AnimPoseExtensions
W = unreal.AnimPoseSpaces.WORLD
ONE = unreal.Vector(1, 1, 1)
CHAIN = ("upperarm", "lowerarm", "hand")
REACH = 0.995  # never fully straighten an elbow
LET_GO_CM = (30.0, 45.0)  # left hand further than this from the handle: the clip lets go on purpose


def _between(u, v):
    return M.quat_find_between_normals(M.normal(u), M.normal(v))


def _arm(cs, side, wrist, wrist_rot):
    """Two-bone IK. Returns world transforms of upperarm, lowerarm and hand for `side`."""
    up, low, hand = (cs[b + "_" + side] for b in CHAIN)
    sh, el, wr = up.translation, low.translation, hand.translation
    l1, l2 = (el - sh).length(), (wr - el).length()
    reach = min((wrist - sh).length(), (l1 + l2) * REACH)
    d = M.normal(wrist - sh)
    wrist = sh + d * reach
    cos_a = max(-1.0, min(1.0, (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach)))
    pole = el - sh
    pole = M.normal(pole - d * pole.dot(d))
    elbow = sh + d * (l1 * cos_a) + pole * (l1 * (1 - cos_a * cos_a) ** 0.5)
    up_rot = M.multiply_quat_quat(_between(el - sh, elbow - sh), up.rotation)
    low_rot = M.multiply_quat_quat(_between(wr - el, wrist - elbow), low.rotation)
    return {
        "upperarm_" + side: unreal.Transform(sh, up_rot.rotator(), ONE),
        "lowerarm_" + side: unreal.Transform(elbow, low_rot.rotator(), ONE),
        "hand_" + side: unreal.Transform(wrist, wrist_rot.rotator(), ONE),
    }


def _solve(pose, cs, grip, off_hand_cm, max_turn):
    """New arm transforms for one frame plus (gap before, gap after, weight)."""
    weapon = M.compose_transforms(grip, cs["hand_r"])
    handle = M.transform_direction(weapon, unreal.Vector(0, 0, 1))
    target = M.transform_location(weapon, unreal.Vector(0, 0, off_hand_cm))
    fist, axis, _ = _fist(pose, "l")
    before = (fist - target).length()
    near, far = LET_GO_CM
    weight = max(0.0, min(1.0, (far - before) / (far - near)))
    identity = unreal.Quat(0, 0, 0, 1)
    turn = _between(axis, handle)
    angle = M.radians_to_degrees(2.0 * M.acos(min(1.0, abs(turn.w))))
    limit = min(1.0, max_turn / angle) if angle > 0.01 else 1.0
    turn = M.quat_slerp(identity, turn, limit * weight)
    hand_l, hand_r = cs["hand_l"], cs["hand_r"]
    offset = M.quat_rotate_vector(turn, fist - hand_l.translation)
    sh = cs["upperarm_l"].translation
    arm = (cs["lowerarm_l"].translation - sh).length() + (hand_l.translation - cs["lowerarm_l"].translation).length()
    wrist = target - offset
    # out of reach: carry the weapon (right hand) towards the left shoulder by exactly what is missing
    missing = max(0.0, (wrist - sh).length() - arm * REACH)
    shift = M.normal(sh - wrist) * (missing * weight)
    aim = hand_l.translation + (target + shift - offset - hand_l.translation) * weight
    new = _arm(cs, "r", hand_r.translation + shift, hand_r.rotation)
    new.update(_arm(cs, "l", aim, M.multiply_quat_quat(turn, hand_l.rotation)))
    real_weapon = M.compose_transforms(grip, new["hand_r"])
    real_target = M.transform_location(real_weapon, unreal.Vector(0, 0, off_hand_cm))
    after = (new["hand_l"].translation + offset - real_target).length()
    return new, before, after, weight


def bake_two_handed(anim_path, grip, off_hand_cm=-14.0, max_wrist_turn_deg=70.0):
    """Rewrite both arm tracks. Run ONCE on a freshly retargeted clip. off_hand_cm: left fist on weapon Z."""
    seq = unreal.load_asset(anim_path)
    keys = unreal.AnimationLibrary.get_num_frames(seq) + 1
    length = seq.get_play_length()
    bones = [b + "_" + s for s in "lr" for b in CHAIN]
    tracks = {b: ([], [], []) for b in bones}
    before, after, let_go = [], [], 0
    for i in range(keys):
        pose = _pose(anim_path, length * i / (keys - 1))
        cs = {b: X.get_bone_pose(pose, b, W) for b in bones + ["clavicle_l", "clavicle_r"]}
        new, gap0, gap1, weight = _solve(pose, cs, grip, off_hand_cm, max_wrist_turn_deg)
        before.append(gap0)
        if weight >= 1.0:
            after.append(gap1)
        elif weight <= 0.0:
            let_go += 1
        for s in "lr":
            parent = cs["clavicle_" + s]
            for b in (c + "_" + s for c in CHAIN):
                local = M.make_relative_transform(new[b], parent)
                tracks[b][0].append(X.get_bone_pose(pose, b, unreal.AnimPoseSpaces.LOCAL).translation)
                tracks[b][1].append(local.rotation)
                tracks[b][2].append(ONE)
                parent = new[b]
    ctl = seq.get_editor_property("controller")
    ctl.open_bracket("GF two-handed bake", False)
    try:
        for b in bones:
            if not ctl.set_bone_track_keys(b, *tracks[b], False):
                raise RuntimeError("could not write track " + b)
    finally:
        ctl.close_bracket(False)
    save(seq)
    worst = max(after) if after else None
    return {
        "frames": keys,
        "gap_before_cm": round(max(before), 1),
        "gap_after_cm": None if worst is None else round(worst, 1),
        "let_go_frames": let_go,
        "ok": worst is not None and worst < 3.0,
    }
