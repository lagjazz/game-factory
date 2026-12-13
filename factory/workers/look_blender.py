# Blender script: pictures of one model from four sides and from above, for gf look.
# blender -b -P look_blender.py -- MODEL.glb OUT_PREFIX SIZE
# Writes OUT_PREFIX_0.png .. _4.png (front -y, right +x, back +y, left -x, top) and prints LOOK {json} with its size.
import json
import math
import sys

import bpy
from mathutils import Vector

src, prefix, size_px = sys.argv[sys.argv.index("--") + 1:][:3]
bpy.ops.wm.read_factory_settings(use_empty=True)
if src.lower().endswith((".glb", ".gltf")):
    bpy.ops.import_scene.gltf(filepath=src)
else:
    bpy.ops.wm.fbx_import(filepath=src)
shapes = {b.custom_shape for a in bpy.data.objects if a.type == "ARMATURE" for b in a.pose.bones if b.custom_shape}
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o not in shapes]  # not the importer's bone-drawing sphere
if not meshes:
    raise SystemExit(f"no mesh in {src} (a GLB packed with meshopt cannot be read here: look at the source model)")
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()  # skinned meshes: measure them as the skeleton poses them, not their raw data
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.evaluated_get(deps).bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
mid, span = (lo + hi) / 2, max(hi - lo)
scene = bpy.context.scene
engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
scene.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in engines else "BLENDER_EEVEE_NEXT"
scene.render.resolution_x = scene.render.resolution_y = int(size_px)
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (0.5, 0.5, 0.52, 1)
bg.inputs[1].default_value = 1.5
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
scene.collection.objects.link(sun)
sun.data.energy = 3
sun.rotation_euler = (math.radians(40), 0, math.radians(-35))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = "ORTHO"
cam.data.ortho_scale = span * 1.25
views = [(-90, 25), (0, 25), (90, 25), (180, 25), (-90, 89)]  # azimuth from +x, elevation: front, right, back, left, top
for i, (az, el) in enumerate(views):
    a, e = math.radians(az), math.radians(el)
    cam.location = mid + Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))) * span * 3
    cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = f"{prefix}_{i}.png"
    bpy.ops.render.render(write_still=True)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
print("LOOK " + json.dumps({"min": [round(v, 3) for v in lo], "max": [round(v, 3) for v in hi], "size": [round(v, 3) for v in hi - lo], "tris": tris, "objects": len(meshes)}))
