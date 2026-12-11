"""Mixamo (or any humanoid FBX) -> UE Mannequin through Epic's IK Retargeter, hips translation and root motion kept."""
import os

import unreal

from .assets import save

EAL = unreal.EditorAssetLibrary
MANNY = "/Game/Characters/Mannequins/Meshes/SKM_Manny_Simple"
ROOT = "/Game/GF/Anim"


def _create(name, folder, cls, factory):
    path = folder + "/" + name
    if EAL.does_asset_exist(path):
        return unreal.load_asset(path)
    return unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, cls, factory)


def import_fbx(path, name):
    """Import one FBX with skin. Returns (SkeletalMesh, AnimSequence)."""
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    folder = ROOT + "/Source/" + name
    if not EAL.does_directory_exist(folder):
        ui = unreal.FbxImportUI()
        ui.set_editor_properties(
            {
                "import_mesh": True,
                "import_as_skeletal": True,
                "import_animations": True,
                "import_materials": False,
                "import_textures": False,
                "mesh_type_to_import": unreal.FBXImportType.FBXIT_SKELETAL_MESH,
                "create_physics_asset": False,
            }
        )
        task = unreal.AssetImportTask()
        task.set_editor_properties(
            {"filename": path, "destination_path": folder, "destination_name": name, "automated": True, "replace_existing": True, "save": True, "options": ui}
        )
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    mesh = anim = None
    for p in EAL.list_assets(folder, recursive=True):
        a = unreal.load_asset(p)
        if isinstance(a, unreal.SkeletalMesh):
            mesh = a
        elif isinstance(a, unreal.AnimSequence):
            anim = a
    if not mesh or not anim:
        raise RuntimeError("FBX needs a skinned mesh and one animation: " + path)
    return mesh, anim


def ik_rig(mesh, name):
    rig = _create(name, ROOT + "/Rigs", unreal.IKRigDefinition, unreal.IKRigDefinitionFactory())
    c = unreal.IKRigController.get_controller(rig)
    c.set_skeletal_mesh(mesh)
    if not c.get_retarget_chains():
        if not c.apply_auto_generated_retarget_definition():
            raise RuntimeError("skeleton not recognised as a humanoid: " + mesh.get_name())
        c.apply_auto_fbik()
    save(rig)
    return rig


def retargeter(src_mesh, root_motion=False, target_path=MANNY):
    dst_mesh = unreal.load_asset(target_path)
    name = "RTG_" + src_mesh.get_editor_property("skeleton").get_name() + ("_RM" if root_motion else "")
    src, dst = ik_rig(src_mesh, "IK_" + src_mesh.get_editor_property("skeleton").get_name()), ik_rig(dst_mesh, "IK_" + dst_mesh.get_name())
    rtg = _create(name, ROOT + "/Rigs", unreal.IKRetargeter, unreal.IKRetargetFactory())
    c = unreal.IKRetargeterController.get_controller(rtg)
    c.remove_all_ops()
    S, T = unreal.RetargetSourceOrTarget.SOURCE, unreal.RetargetSourceOrTarget.TARGET
    c.set_ik_rig(S, src)
    c.set_ik_rig(T, dst)
    c.set_preview_mesh(S, src_mesh)
    c.set_preview_mesh(T, dst_mesh)
    c.add_default_ops()
    c.assign_ik_rig_to_all_ops(S, src)
    c.assign_ik_rig_to_all_ops(T, dst)
    c.auto_map_chains(unreal.AutoMapChainType.FUZZY, True)
    c.auto_align_all_bones(T)
    save(rtg)
    return rtg


def retarget(fbx, name, root_motion=True):
    """One FBX to one Manny AnimSequence at /Game/GF/Anim/Manny/A_<name>.

    root_motion=True moves the capsule with the clip; leave it on unless the clip stays on the spot
    (idle, hit react) or the mesh will slide off its own collision.
    """
    mesh, anim = import_fbx(fbx, name)
    rtg = retargeter(mesh, root_motion)
    out = ROOT + "/Manny/A_" + name
    job = unreal.IKRetargetBatchOperationInputs()
    job.set_editor_properties(
        {
            "assets_to_retarget": [EAL.find_asset_data(anim.get_path_name())],
            "source_mesh": mesh,
            "target_mesh": unreal.load_asset(MANNY),
            "ik_retarget_asset": rtg,
            "target_path": ROOT + "/Manny",
            "search": anim.get_name(),
            "replace": "A_" + name,
            "overwrite_existing_files": True,
            "include_referenced_assets": False,
        }
    )
    unreal.IKRetargetBatchOperation.run_batch_retarget(job)
    if not EAL.does_asset_exist(out):
        raise RuntimeError("retarget produced nothing for " + name)
    from . import rootfix  # it imports this module

    seq = unreal.load_asset(out)
    seq.set_editor_property("enable_root_motion", False)  # the raw pose is needed below
    seq.set_editor_property("force_root_lock", False)
    if "KimodoRoot" in [str(b) for b in unreal.AnimPoseExtensions.get_bone_names(unreal.AnimPoseExtensions.get_reference_pose(mesh.get_editor_property("skeleton")))]:
        _drop_first_frame(seq)
    rootfix.ground_root(out, in_place=not root_motion)
    seq.set_editor_property("enable_root_motion", root_motion)
    seq.set_editor_property("force_root_lock", not root_motion)  # in-place clips must not drag the mesh away
    save(seq)
    return out


def _drop_first_frame(seq):
    """Shift every key one frame earlier. resize_number_of_frames always cuts at the end, whatever range it is given."""
    X, lib = unreal.AnimPoseExtensions, unreal.AnimationLibrary
    frames = lib.get_num_frames(seq)
    opts = unreal.AnimPoseEvaluationOptions()
    poses = [X.get_anim_pose_at_frame(seq, i, opts) for i in range(1, frames + 1)]
    tracks = {str(b): [X.get_bone_pose(p, b, unreal.AnimPoseSpaces.LOCAL) for p in poses] for b in lib.get_animation_track_names(seq)}
    ctl = seq.get_editor_property("controller")
    ctl.resize_number_of_frames(unreal.FrameNumber(frames - 1), unreal.FrameNumber(frames - 1), unreal.FrameNumber(frames), False)
    for bone, t in tracks.items():
        ctl.set_bone_track_keys(bone, [k.translation for k in t], [k.rotation for k in t], [k.scale3d for k in t], False)


def measure(path, fps=30.0):
    """Objective motion report. planted_slide_cm_s is how fast a planted foot skates."""
    seq = unreal.load_asset(path)
    mesh = unreal.load_asset(MANNY)
    opts = unreal.AnimPoseEvaluationOptions()
    opts.set_editor_property("optional_skeletal_mesh", mesh)
    opts.set_editor_property("incorporate_root_motion_into_pose", True)
    n = max(2, int(seq.get_play_length() * fps))
    W = unreal.AnimPoseSpaces.WORLD
    X = unreal.AnimPoseExtensions
    rows = {b: [] for b in ("root", "pelvis", "foot_l", "foot_r", "ball_l", "ball_r", "hand_r", "hand_l")}
    for i in range(n):
        pose = X.get_anim_pose_at_time(seq, i / fps, opts)
        for b in rows:
            v = X.get_bone_pose(pose, b, W).translation
            rows[b].append((v.x, v.y, v.z))
    floor = min(p[2] for b in ("ball_l", "ball_r") for p in rows[b])
    slides = []
    for b in ("ball_l", "ball_r"):
        for p, q in zip(rows[b], rows[b][1:]):
            if max(p[2], q[2]) < floor + 2.5:
                slides.append(((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) ** 0.5 * fps)
    slides.sort()

    def span(b, a):
        vals = [r[a] for r in rows[b]]
        return round(max(vals) - min(vals), 1)

    return {
        "length_s": round(seq.get_play_length(), 2),
        "pelvis_height_range_cm": span("pelvis", 2),
        "pelvis_travel_cm": [span("pelvis", 0), span("pelvis", 1)],
        "root_travel_cm": [span("root", 0), span("root", 1)],
        "lowest_ball_z_cm": round(floor, 1),
        "planted_slide_cm_s_median": round(slides[len(slides) // 2], 1) if slides else None,
        "peak_right_hand_cm_s": round(max(sum((a - b) ** 2 for a, b in zip(p, q)) ** 0.5 for p, q in zip(rows["hand_r"], rows["hand_r"][1:])) * fps),
    }


def _pose(path, t):
    opts = unreal.AnimPoseEvaluationOptions()
    opts.set_editor_property("optional_skeletal_mesh", unreal.load_asset(MANNY))
    return unreal.AnimPoseExtensions.get_anim_pose_at_time(unreal.load_asset(path), t, opts)


def _fist(pose, side):
    """(centre, handle axis towards the thumb, knuckle direction) of a closed hand, in component space."""
    X, W = unreal.AnimPoseExtensions, unreal.AnimPoseSpaces.WORLD

    def p(b):
        return X.get_bone_pose(pose, b + "_" + side, W).translation

    joints = [p(f + n) for f in ("index_0", "middle_0", "ring_0", "pinky_0") for n in ("1", "2", "3")]
    centre = joints[0]
    for j in joints[1:]:
        centre = centre + j
    centre = centre / len(joints)
    axis = unreal.MathLibrary.normal(p("index_02") - p("pinky_02"))
    knuckle = unreal.MathLibrary.normal(p("middle_01") - p("hand"))
    return centre, axis, knuckle


def _weapon_at(pose):
    """Weapon (origin = grip, +Z = blade) implied by the closed right hand."""
    centre, axis, knuckle = _fist(pose, "r")
    return unreal.Transform(centre, unreal.MathLibrary.make_rot_from_zx(axis, knuckle), unreal.Vector(1, 1, 1))


def fit_grip(anim_path, two_handed=False, samples=24):
    """Grip transform relative to hand_r for a weapon whose origin is the main grip and whose blade is +Z.

    Samples the clip and uses the frame whose hands agree best (two-handed: right fist lined up with the
    left). Returns (transform, diagnostics).
    """
    length = unreal.load_asset(anim_path).get_play_length()
    best = None
    for i in range(samples if two_handed else 1):
        t = length * i / samples
        pose = _pose(anim_path, t)
        right, axis, _ = _fist(pose, "r")
        left, _, _ = _fist(pose, "l")
        score = axis.dot(unreal.MathLibrary.normal(right - left)) if two_handed else 0.0
        if best is None or score > best[0]:
            best = (score, t, pose)
    score, t, pose = best
    hand = unreal.AnimPoseExtensions.get_bone_pose(pose, "hand_r", unreal.AnimPoseSpaces.WORLD)
    grip = unreal.MathLibrary.make_relative_transform(_weapon_at(pose), hand)
    return grip, {"time": round(t, 2), "hands_agree": round(score, 2), "ok": (not two_handed) or score > 0.75}


def suggest_windows(path, fps=60.0, ratio=0.5, min_len=0.06):
    """Damage windows = stretches in which the right hand moves faster than `ratio` of its peak."""
    seq = unreal.load_asset(path)
    n = int(seq.get_play_length() * fps)
    X, W = unreal.AnimPoseExtensions, unreal.AnimPoseSpaces.WORLD
    pts = []
    for i in range(n):
        v = X.get_bone_pose(_pose(path, i / fps), "hand_r", W).translation
        pts.append((v.x, v.y, v.z))
    speed = [sum((a - b) ** 2 for a, b in zip(p, q)) ** 0.5 * fps for p, q in zip(pts, pts[1:])]
    limit = max(speed) * ratio
    out, start = [], None
    for i, s in enumerate(speed + [0.0]):
        if s >= limit and start is None:
            start = i
        elif s < limit and start is not None:
            if (i - start) / fps >= min_len:
                out.append((round(start / fps, 3), round(i / fps, 3)))
            start = None
    merged = []  # one swing that dips for a moment must not hit twice
    for a, b in out:
        if merged and a - merged[-1][1] < 0.12:
            merged[-1] = (merged[-1][0], b)
        else:
            merged.append((a, b))
    return merged
