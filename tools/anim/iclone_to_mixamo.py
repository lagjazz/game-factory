# blender -b -P tools/anim/iclone_to_mixamo.py -- OUT_DIR CLIP.fbx|DIR [CLIP.fbx|DIR ...]
# Motions from iClone / Reallusion packs (iClone_Animation, Maxion_Animation) written again so the character baker
# retargets them upright (factory/workers/iclone.py says why they don't as shipped). A folder is searched for .fbx
# files; the pack's character files (Beta.fbx, two frames) are skipped. Output names keep the pack folder:
# OUT_DIR/31_standing_block.fbx. The motion itself is not touched.
import os
import sys

import bpy

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "factory", "workers"))
import iclone  # noqa: E402


def clips(paths):
    for p in paths:
        if os.path.isdir(p):
            for root, _, names in sorted(os.walk(p)):
                yield from (os.path.join(root, n) for n in sorted(names) if n.lower().endswith(".fbx"))
        else:
            yield p


def convert(f, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=f, automatic_bone_orientation=True)  # lay each bone along its limb
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm is None or not (arm.animation_data and arm.animation_data.action):
        return "no animated armature"
    first, last = arm.animation_data.action.frame_range
    if not iclone.is_clip(first, last):
        return "character file, not a motion"
    for b in arm.data.bones:
        n = iclone.mixamo_name(b.name)
        if n and n != b.name:
            b.name = n  # Blender renames the pose bones and the action's channels with it
    lacking = iclone.missing(b.name for b in arm.data.bones)
    if lacking:
        return "not a Mixamo-named skeleton, missing " + ", ".join(lacking[:4])
    sc = bpy.context.scene  # the export takes the scene's range: make it the clip's
    sc.frame_start, sc.frame_end = round(first), round(last)
    bpy.ops.export_scene.fbx(filepath=os.path.join(out, iclone.out_name(f)), use_selection=False,
                             object_types={"ARMATURE"}, add_leaf_bones=True, bake_anim=True,
                             bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False)
    return None


args = sys.argv[sys.argv.index("--") + 1:]
if len(args) < 2:
    raise SystemExit("usage: blender -b -P iclone_to_mixamo.py -- OUT_DIR CLIP.fbx|DIR ...")
out = args[0]
os.makedirs(out, exist_ok=True)
done = skipped = failed = 0
for f in clips(args[1:]):
    try:
        why = convert(f, out)
    except Exception as e:  # one broken file must not stop a pack of thousands
        print(f"ICLONE FAIL {f}: {e}")
        failed += 1
        continue
    if why:
        print(f"ICLONE SKIP {f}: {why}")
        skipped += 1
    else:
        print(f"ICLONE {iclone.out_name(f)}")
        done += 1
print(f"ICLONE done {done}, skipped {skipped}, failed {failed}")
sys.exit(1 if failed else 0)
