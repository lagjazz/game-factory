"""Blender side of kimodo_worker: BVH -> skinned FBX with Mixamo bone names. Args: in.bvh out.fbx"""
import sys

import bpy

src, dst = sys.argv[sys.argv.index("--") + 1 :][:2]
RENAME = {"Spine1": "Spine", "Spine2": "Spine1", "Chest": "Spine2", "Neck1": "Neck", "LeftLeg": "LeftUpLeg", "LeftShin": "LeftLeg", "RightLeg": "RightUpLeg", "RightShin": "RightLeg"}

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 0.01  # the BVH is in centimetres, like Unreal
bpy.ops.import_anim.bvh(filepath=src, global_scale=1.0, update_scene_fps=True, update_scene_duration=True, axis_forward="-Z", axis_up="Y")
rig = bpy.context.object
rig.name = "Armature"
scene.frame_start, scene.frame_end = (int(f) for f in rig.animation_data.action.frame_range)  # the default 250 frames pad the clip
# Unreal takes the first frame as the rest pose, and retargets wrongly if that is a crouch. So: one T-pose
# frame in front. gf_ue.anim cuts it off again when it sees the KimodoRoot bone.
scene.frame_start -= 1
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
    bone.keyframe_insert("location", frame=scene.frame_start)
    bone.keyframe_insert("rotation_euler", frame=scene.frame_start)
# Two passes: Spine2 -> Spine1 must not collide with Spine1 -> Spine.
for bone in rig.data.bones:
    bone.name = "tmp:" + bone.name
for bone in rig.data.bones:
    old = bone.name.split(":", 1)[1]
    bone.name = "mixamorig:" + RENAME.get(old, old) if old != "Root" else "KimodoRoot"

# Unreal only imports a skeleton that carries a skin, so every bone gets a little box.
verts, faces, groups = [], [], []
CORNERS = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
QUADS = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
for bone in rig.data.bones:
    mid, r = (bone.head_local + bone.tail_local) / 2.0, max(1.0, bone.length * 0.3)
    base = len(verts)
    verts += [(mid.x + x * r, mid.y + y * r, mid.z + z * r) for x, y, z in CORNERS]
    faces += [tuple(base + i for i in q) for q in QUADS]
    groups.append((bone.name, list(range(base, base + 8))))
mesh = bpy.data.meshes.new("Body")
mesh.from_pydata(verts, [], faces)
body = bpy.data.objects.new("Body", mesh)
scene.collection.objects.link(body)
for name, idx in groups:
    body.vertex_groups.new(name=name).add(idx, 1.0, "REPLACE")
body.parent = rig
body.modifiers.new("rig", "ARMATURE").object = rig

bpy.ops.export_scene.fbx(
    filepath=dst,
    object_types={"ARMATURE", "MESH"},
    add_leaf_bones=False,
    bake_anim=True,
    bake_anim_use_all_actions=False,
    bake_anim_use_nla_strips=False,
    bake_anim_simplify_factor=0.0,
)
