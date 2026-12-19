# blender -b -P tools/anim/biped_to_mixamo.py -- OUT_DIR CLIP.fbx [CLIP.fbx ...]
# A motion on a 3ds Max Biped skeleton, written again with Mixamo bone names (factory/workers/biped.py), so the
# character baker retargets it like any Mixamo clip. The motion itself is not touched.
import os
import sys

import bpy

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "factory", "workers"))
import biped  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
out, files = args[0], args[1:]
os.makedirs(out, exist_ok=True)
for f in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=f, automatic_bone_orientation=True)  # Biped bones run along X: point them down the limb
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    renamed = 0
    for b in arm.data.bones:
        n = biped.mixamo_name(b.name)
        if n:
            b.name = n  # Blender renames the pose bones and the action's channels with it
            renamed += 1
    if "Hips" not in arm.data.bones:
        raise SystemExit(f"{f}: no Biped pelvis, not a Biped clip")
    sc = bpy.context.scene  # the export takes the scene's range: make it the clip's
    sc.frame_start, sc.frame_end = (round(v) for v in arm.animation_data.action.frame_range)
    dst = os.path.join(out, os.path.basename(f))
    bpy.ops.export_scene.fbx(filepath=dst, use_selection=False, object_types={"ARMATURE"}, add_leaf_bones=True,
                             bake_anim=True, bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False)
    print(f"BIPED {os.path.basename(f)}: {renamed} bones renamed")
