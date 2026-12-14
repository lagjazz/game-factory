"""Runs inside Blender (see ue_mixamo.py): Unreal Mannequin character -> Mixamo bone names, T-pose rest, GLB.

argv after --: the job as JSON, and the folder holding ue_names.py.
"""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Matrix

ARGS = sys.argv[sys.argv.index("--") + 1 :]
JOB = json.loads(ARGS[0])
sys.path.insert(0, ARGS[1])
from ue_names import ue_to_mixamo
from ue_rest import aim, t_pose

bpy.ops.wm.read_factory_settings(use_empty=True)
src = Path(JOB["src"])
if src.suffix.lower() == ".fbx":
    try:
        bpy.ops.wm.fbx_import(filepath=str(src))
    except (AttributeError, RuntimeError):
        bpy.ops.import_scene.fbx(filepath=str(src))
else:
    bpy.ops.import_scene.gltf(filepath=str(src))

arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
if len(arms) != 1:
    raise SystemExit(f"expected one skeleton, found {len(arms)}")
arm = arms[0]
shapes = {b.custom_shape for b in arm.pose.bones if b.custom_shape}  # the glTF importer's bone display spheres
for o in list(bpy.data.objects):
    if o in shapes or o.type not in ("ARMATURE", "MESH"):
        bpy.data.objects.remove(o, do_unlink=True)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
if arm.animation_data:
    arm.animation_data_clear()

# bake object transforms in, so armature space is world space (FBX from Unreal comes in centimetres)
bpy.ops.object.select_all(action="SELECT")
bpy.context.view_layer.objects.active = arm
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

names = ue_to_mixamo([b.name for b in arm.data.bones])
for old, new in names.items():
    arm.data.bones[old].name = new  # vertex groups are renamed with their bones

bpy.ops.object.mode_set(mode="POSE")
for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
done = t_pose(arm)

# this pose becomes the rest pose: the skin is moved to it first, then the bones
bpy.ops.object.mode_set(mode="OBJECT")
for m in meshes:
    if m.data.shape_keys:
        raise SystemExit(f"{m.name} has shape keys: the pose cannot be made the rest pose")
    bpy.context.view_layer.objects.active = m
    mod = m.modifiers.new("to_rest", "ARMATURE")
    mod.object = arm
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode="OBJECT")
# Unreal's bones point along other axes, which would tip the whole body over in every clip
aimed = aim(arm, set(names.values()))

bpy.ops.export_scene.gltf(filepath=JOB["dst"], export_format="GLB", export_animations=False, export_skins=True)
Path(JOB["report"]).write_text(json.dumps({
    "mapped": len(names), "aimed": aimed, "straightened": done,
    "triangles": sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in meshes),
    "bones": sorted(b.name for b in arm.data.bones),
}))
