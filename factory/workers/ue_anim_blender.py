"""Runs inside Blender (see ue_anim.py): Unreal Mannequin motions -> FBX on Mixamo names with a T-pose rest.

argv after --: the job JSON file ({"clips": [{"src", "dst"}], "report"}), and the folder holding ue_names.py.

Per clip: record every bone's pose (armature space) in every frame; give the skeleton the T-pose rest with bones aimed
at their children; key each bone so it is where it was. A bone's frame changes only where it was re-aimed, so its new
pose is old pose @ C, with C the turn from its T-posed frame to its aimed frame.
"""
import json
import sys
import traceback
from pathlib import Path

import bpy
from mathutils import Matrix

ARGS = sys.argv[sys.argv.index("--") + 1 :]
JOB = json.loads(Path(ARGS[0]).read_text(encoding="utf-8"))
sys.path.insert(0, ARGS[1])
from ue_names import to_mixamo
from ue_rest import aim, t_pose


def one(src, dst):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene  # a new one after every reset
    # leaf bones kept: Unreal's head, toes and finger tips are leaves, and Blender's option would drop them too
    if src.lower().endswith(".bvh"):
        # Kimodo writes centimetres, Y up
        bpy.ops.import_anim.bvh(filepath=src, global_scale=0.01, update_scene_fps=True, update_scene_duration=True)
    else:
        bpy.ops.import_scene.fbx(filepath=src, automatic_bone_orientation=False, ignore_leaf_bones=False)
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if len(arms) != 1:
        raise ValueError(f"expected one skeleton, found {len(arms)}")
    arm = arms[0]
    for o in [o for o in bpy.data.objects if o is not arm]:
        bpy.data.objects.remove(o, do_unlink=True)  # a mannequin mesh some packs leave in each clip
    action = arm.animation_data.action if arm.animation_data else None
    if action is None:
        raise ValueError("no motion in the file")
    f0, f1 = (round(v) for v in action.frame_range)
    names = to_mixamo([b.name for b in arm.data.bones])
    bones = [b.name for b in arm.data.bones]
    order = sorted(bones, key=lambda b: len(arm.data.bones[b].parent_recursive))

    poses = []
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        poses.append({b: arm.pose.bones[b].matrix.copy() for b in bones})

    arm.animation_data.action = None
    bpy.data.actions.remove(action)
    for old, new in names.items():
        arm.data.bones[old].name = new
    rename = {b: names.get(b, b) for b in bones}
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis = Matrix.Identity(4)
    t_pose(arm)
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    t_rest = {b: arm.data.bones[b].matrix_local.to_3x3() for b in rename.values()}
    aim(arm, set(names.values()))
    rest = {b: arm.data.bones[b].matrix_local.copy() for b in rename.values()}
    turn = {b: (t_rest[b].inverted() @ rest[b].to_3x3()).to_4x4() for b in rest}

    act = bpy.data.actions.new(Path(dst).stem)
    arm.animation_data_create()
    arm.animation_data.action = act
    bpy.ops.object.mode_set(mode="POSE")
    for i, frame in enumerate(poses):
        new = {rename[b]: m @ turn[rename[b]] for b, m in frame.items()}
        for b in order:
            n = rename[b]
            bone = arm.data.bones[n]
            if bone.parent:
                p = bone.parent.name
                basis = (rest[p].inverted() @ rest[n]).inverted() @ new[p].inverted() @ new[n]
            else:
                basis = rest[n].inverted() @ new[n]
            pb = arm.pose.bones[n]
            pb.matrix_basis = basis
            pb.keyframe_insert("rotation_quaternion", frame=f0 + i)
            pb.keyframe_insert("location", frame=f0 + i)
    bpy.ops.object.mode_set(mode="OBJECT")
    scene.frame_start, scene.frame_end = f0, f1
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.fbx(filepath=dst, object_types={"ARMATURE"}, add_leaf_bones=True,  # gf web-char strips these, not the head bake_anim=True, bake_anim_use_all_actions=False,
                             bake_anim_use_nla_strips=False, bake_anim_simplify_factor=0.0, primary_bone_axis="Y", secondary_bone_axis="X")
    return {"src": src, "dst": dst, "frames": f1 - f0 + 1, "mapped": len(names)}


done, failed = [], []
for clip in JOB["clips"]:
    try:
        done.append(one(clip["src"], clip["dst"]))
    except Exception as exc:  # noqa: BLE001 - one bad clip must not stop the batch: it is reported
        failed.append({"src": clip["src"], "error": f"{exc}"[:300]})
        traceback.print_exc()
Path(JOB["report"]).write_text(json.dumps({"done": done, "failed": failed}))
