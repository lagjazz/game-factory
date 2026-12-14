"""Blender side of hymotion_worker: HY-Motion's FBX (SMPL-H skeleton) -> the same motion with Mixamo bone names,
standing on the ground. Args: in.fbx out.fbx NAMES_JSON. gf web-char then retargets it onto any Mixamo character by bone
name (rest poses may differ), as it does a Mixamo clip."""
import json
import sys

import bpy
from mathutils import Vector

src, dst, names_json = sys.argv[sys.argv.index("--") + 1 :][:3]
NAMES = json.loads(names_json)  # HY-Motion joint -> Mixamo bone (smplh_mixamo.py)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
names = {b.name: NAMES.get(b.name) for b in rig.data.bones}
missing = [n for n, m in names.items() if m is None]
if missing:
    raise SystemExit(f"bones HY-Motion has that Mixamo does not: {missing}")
for bone in rig.data.bones:  # two passes: Spine2 -> Spine1 must not collide with Spine1 -> Spine
    bone.name = "tmp:" + bone.name
for bone in rig.data.bones:
    bone.name = "mixamorig:" + names[bone.name[4:]]

# HY-Motion puts the rest pose's origin at the pelvis (feet a metre below the floor) while the motion itself walks
# on the floor. Lift the rig so the rest pose stands on the floor too (web-char scales the hips' travel by the
# rest height), and lower the hips by as much on every frame, so the motion stays where it was.
scene = bpy.context.scene
scene.frame_start, scene.frame_end = (int(f) for f in rig.animation_data.action.frame_range)
hips = rig.pose.bones["mixamorig:Hips"]
world = []
for f in range(scene.frame_start, scene.frame_end + 1):
    scene.frame_set(f)
    world.append(rig.matrix_world @ hips.matrix)
toes = [b for b in rig.data.bones if b.name.endswith("ToeBase")]
low = min((rig.matrix_world @ b.head_local).z for b in toes)
rig.location.z -= low
bpy.context.view_layer.update()
for f, w in zip(range(scene.frame_start, scene.frame_end + 1), world):
    scene.frame_set(f)
    hips.matrix = rig.matrix_world.inverted() @ w
    hips.keyframe_insert("location", frame=f)
# HY-Motion's bones all keep the world's axes; Mixamo's (and gf web-char's retarget) run each bone's Y axis from
# its joint to the next. Build a skeleton like that on the same joints and carry the motion over in world space:
# every bone turns from its rest as the source bone turns from its own.
bpy.context.view_layer.update()
src_rig = rig
frames = range(scene.frame_start, scene.frame_end + 1)
order = [b.name for b in src_rig.data.bones]  # parents before children
rest = {n: src_rig.matrix_world @ src_rig.data.bones[n].matrix_local for n in order}
heads = {n: rest[n].to_translation() for n in order}
parent = {n: (src_rig.data.bones[n].parent.name if src_rig.data.bones[n].parent else None) for n in order}
FOLLOW = {"Hips": "Spine", "Spine2": "Neck", "LeftHand": "LeftHandMiddle1", "RightHand": "RightHandMiddle1",
          "LeftShoulder": "LeftArm", "RightShoulder": "RightArm"}


def tail_of(n):
    short = n.split(":")[1]
    kids = [k for k in order if parent[k] == n]
    pick = f"mixamorig:{FOLLOW[short]}" if short in FOLLOW else (kids[0] if len(kids) == 1 else None)
    if pick:
        return heads[pick]
    if short == "Head":
        return heads[n] + Vector((0, 0, 0.18))
    along = (heads[n] - heads[parent[n]]).normalized()  # toes and finger tips: on along the last bone
    return heads[n] + along * (0.08 if "Toe" in short else 0.025)


poses = []
for f in frames:
    scene.frame_set(f)
    poses.append({n: src_rig.matrix_world @ src_rig.pose.bones[n].matrix for n in order})
new = bpy.data.objects.new("Armature", bpy.data.armatures.new("Armature"))
scene.collection.objects.link(new)
bpy.context.view_layer.objects.active = new
bpy.ops.object.mode_set(mode="EDIT")
for n in order:
    eb = new.data.edit_bones.new(n)
    eb.head, eb.tail = heads[n], tail_of(n)
    eb.roll = 0.0
    if parent[n]:
        eb.parent = new.data.edit_bones[parent[n]]
bpy.ops.object.mode_set(mode="POSE")
new_rest = {n: new.data.bones[n].matrix_local.copy() for n in order}
for f, pose in zip(frames, poses):
    for n in order:  # parents first: a child's matrix is set in armature space, after its parent's
        turn = pose[n].to_quaternion() @ rest[n].to_quaternion().inverted()
        m = (turn.to_matrix() @ new_rest[n].to_3x3()).to_4x4()
        m.translation = pose[n].to_translation()
        pb = new.pose.bones[n]
        pb.matrix = m
        bpy.context.view_layer.update()
        pb.keyframe_insert("rotation_quaternion", frame=f)
        if parent[n] is None:
            pb.keyframe_insert("location", frame=f)
bpy.ops.object.mode_set(mode="OBJECT")
for o in [o for o in bpy.data.objects if o is not new]:
    bpy.data.objects.remove(o, do_unlink=True)

# a little box on every bone, so the take can be looked at (gf motion's strips) and imported as a skinned body
verts, faces, groups = [], [], []
CORNERS = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
QUADS = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
for bone in new.data.bones:
    # a block along the bone (its Y axis), thick for the trunk and limbs, thin for fingers
    w = min(0.07, max(0.012, bone.length * 0.22))
    base = len(verts)
    verts += [tuple(bone.matrix_local @ Vector((x * w, (y + 1) / 2 * bone.length, z * w))) for x, y, z in CORNERS]
    faces += [tuple(base + i for i in q) for q in QUADS]
    groups.append((bone.name, list(range(base, base + 8))))
mesh = bpy.data.meshes.new("Body")
mesh.from_pydata(verts, [], faces)
body = bpy.data.objects.new("Body", mesh)
scene.collection.objects.link(body)
for name, idx in groups:
    body.vertex_groups.new(name=name).add(idx, 1.0, "REPLACE")
body.parent = new
body.modifiers.new("rig", "ARMATURE").object = new
bpy.ops.export_scene.fbx(
    filepath=dst,
    object_types={"ARMATURE", "MESH"},
    add_leaf_bones=False,
    bake_anim=True,
    bake_anim_use_all_actions=False,
    bake_anim_use_nla_strips=False,
    bake_anim_simplify_factor=0.0,
)
print(f"HYMOTION bones={len(names)} lifted={-low:.3f}")
