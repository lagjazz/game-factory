# blender -b -P tools/anim/mixamo_char_glb.py -- IN.fbx OUT.glb [DROP,...] : a Mixamo character (mesh + rig, no animation) as a glTF;
# meshes whose names start with a DROP prefix (a prop baked into the character, e.g. BattleAxe) are left out
import bpy, sys
args = sys.argv[sys.argv.index("--") + 1:]
src, out = args[:2]
drop = args[2].split(",") if len(args) > 2 else []
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
for o in list(bpy.context.scene.objects):
    if o.type == "MESH" and any(o.name.startswith(d) for d in drop):
        bpy.data.objects.remove(o, do_unlink=True)
        continue
    if o.animation_data:
        o.animation_data_clear()
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=False, export_yup=True)
print("OUT", out)
