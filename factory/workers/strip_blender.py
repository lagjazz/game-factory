# Blender script: one animation (FBX/GLB with a skinned body) as a strip of frames seen from the side and from the
# front, for gf motion-strip. blender -b -P strip_blender.py -- MOTION OUT_PREFIX FRAMES SIZE
# Writes OUT_PREFIX_side_NN.png and OUT_PREFIX_front_NN.png; prints STRIP {json}. The camera follows the hips
# sideways only, so travel shows as the body moving across a fixed floor grid.
import json
import math
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
src, prefix, count, size_px = args[:4]
clip = args[4] if len(args) > 4 else ""
count, size_px = int(count), int(size_px)
bpy.ops.wm.read_factory_settings(use_empty=True)
if src.lower().endswith((".glb", ".gltf")):
    bpy.ops.import_scene.gltf(filepath=src)
else:
    bpy.ops.import_scene.fbx(filepath=src)
arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
if arm is not None and clip:
    action = bpy.data.actions.get(clip) or next((a for a in bpy.data.actions if a.name.split("|")[-1] == clip or a.name.startswith(clip)), None)
    if action is None:
        raise SystemExit(f"no clip {clip!r} in {src}: it has {[a.name for a in bpy.data.actions]}")
    arm.animation_data_create()
    for track in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(track)
    arm.animation_data.action = action
if arm is None or not arm.animation_data or not arm.animation_data.action:
    raise SystemExit(f"no animated skeleton in {src}")
hips = next(b for b in arm.pose.bones if b.name.endswith("Hips"))
plain = bpy.data.materials.new("body")  # a take's stand-in blocks have no material: make them stand out
plain.diffuse_color = (0.2, 0.32, 0.6, 1)
plain.use_nodes = True
next(n for n in plain.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.2, 0.32, 0.6, 1)
for o in bpy.data.objects:
    if o.type == "MESH" and not o.data.materials:
        o.data.materials.append(plain)
scene = bpy.context.scene
first, last = (int(v) for v in arm.animation_data.action.frame_range)
frames = [round(first + (last - first) * i / max(1, count - 1)) for i in range(count)]

track = []
for f in range(first, last + 1):
    scene.frame_set(f)
    track.append(arm.matrix_world @ hips.head)
lo = Vector([min(p[i] for p in track) for i in range(3)])
hi = Vector([max(p[i] for p in track) for i in range(3)])
height = max(p.z for p in track) * 1.9 + 0.3  # room for a body standing on the hips' highest point

engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
scene.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in engines else "BLENDER_EEVEE_NEXT"
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (0.55, 0.57, 0.62, 1)
bg.inputs[1].default_value = 1.2
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
scene.collection.objects.link(sun)
sun.data.energy = 3
sun.rotation_euler = (math.radians(40), 0, math.radians(-35))
scene.render.resolution_x = scene.render.resolution_y = size_px
scene.render.film_transparent = False
# a floor at height 0 with metre squares: the body's shadow shows whether its feet touch it, the squares show travel
bpy.ops.mesh.primitive_plane_add(size=40, location=((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, 0))
floor = bpy.context.active_object
mat = bpy.data.materials.new("floor")
mat.use_nodes = True
nodes, links = mat.node_tree.nodes, mat.node_tree.links
checker = nodes.new("ShaderNodeTexChecker")
checker.inputs["Scale"].default_value = 20  # 40 m plane, 20 pairs: one metre a square
checker.inputs["Color1"].default_value = (0.36, 0.38, 0.42, 1)
checker.inputs["Color2"].default_value = (0.46, 0.48, 0.52, 1)
bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
links.new(checker.outputs["Color"], bsdf.inputs["Base Color"])
floor.data.materials.append(mat)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = "ORTHO"
cam.data.ortho_scale = height
TILT = math.radians(15)  # look down a little, so the floor lines show
views = {
    "side": (Vector((math.cos(TILT), 0, math.sin(TILT))), (math.radians(90) - TILT, 0, math.radians(90))),
    "front": (Vector((0, -math.cos(TILT), math.sin(TILT))), (math.radians(90) - TILT, 0, 0)),
}
out = {"frames": frames, "seconds": (last - first) / scene.render.fps, "travel_m": round((hi - lo).xy.length, 2),
       "hips_min_m": round(lo.z, 2), "hips_max_m": round(hi.z, 2)}
for name, (axis, rot) in views.items():
    cam.rotation_euler = rot
    for i, f in enumerate(frames):
        scene.frame_set(f)
        h = arm.matrix_world @ hips.head
        cam.location = Vector((h.x, h.y, height / 2 - 0.15)) + axis * 10
        scene.render.filepath = f"{prefix}_{name}_{i:02d}.png"
        bpy.ops.render.render(write_still=True)
print("STRIP " + json.dumps(out))
