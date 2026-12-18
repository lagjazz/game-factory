# blender -b -P arena_bake_blender.py -- JOB.json OUT.glb
# Many copies of a few models (a street's wall modules) -> one GLB scene. JOB: [{"model", "at": [x, y, z], "yaw", "scale"}]
# in game coordinates (x east, y north, z up), which are Blender's own; yaw turns about the up axis, in degrees.
# Each source is imported once and its meshes linked into every copy; gltf-transform joins them by material after.
import json
import math
import sys

import bpy
from mathutils import Matrix

job_path, out = sys.argv[sys.argv.index("--") + 1:]
rows = json.load(open(job_path, encoding="utf-8"))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
sources = {}
for model in dict.fromkeys(r["model"] for r in rows):
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=model)
    parts = [o for o in scene.objects if o not in before and o.type == "MESH"]
    bpy.context.view_layer.update()  # each part's place inside its model (its parents included) is in matrix_world
    sources[model] = [(o.data, o.matrix_world.copy()) for o in parts]
    for o in [o for o in scene.objects if o not in before]:
        bpy.data.objects.remove(o)
for i, r in enumerate(rows):
    x, y, z = r["at"]
    yaw = math.radians(r.get("yaw", 0))
    s = r.get("scale", 1.0)
    for j, (mesh, local) in enumerate(sources[r["model"]]):
        o = bpy.data.objects.new(f"p{i}_{j}", mesh)
        scene.collection.objects.link(o)
        o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(s, 4) @ local
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_apply=True)
print("BAKED", len(rows), "copies of", len(sources), "models")
