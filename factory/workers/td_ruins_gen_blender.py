# Blender script: ruined buildings made from pictures (gf gen2d + gf gen3d) -> one GLB for a tower defence city.
# blender -b -P td_ruins_gen_blender.py -- job.json
# job: {"out": "x.glb", "info": "x.json", "houses": [{"name": "apartment", "src": "a.glb", "w": 10, "tris": 15000, "turn": 0}...]}
# Each building becomes one object house_<name>: its widest side w metres, standing on z = 0, centred on its footprint.
import json
import math
import sys

import bpy
from mathutils import Matrix, Vector

with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
    job = json.load(f)
bpy.ops.wm.read_factory_settings(use_empty=True)


def bounds(obj):
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])


def drop_strays(obj):
    """gen3d sometimes leaves a crumb floating far off; it would make the house look tiny once scaled to its width."""
    import bmesh
    import numpy as np

    co = np.empty(len(obj.data.vertices) * 3)
    obj.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    lo, hi = np.percentile(co[:, :2], 0.5, axis=0), np.percentile(co[:, :2], 99.5, axis=0)
    pad = (hi - lo) * 0.1
    far = np.any((co[:, :2] < lo - pad) | (co[:, :2] > hi + pad), axis=1)
    if far.any():
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(far)], context="VERTS")
        bm.to_mesh(obj.data)
        bm.free()


def one_building(spec):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=spec["src"])
    meshes = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    for o in [o for o in bpy.data.objects if o not in before and o.type != "MESH"]:
        for child in o.children:
            child.matrix_world = child.matrix_world.copy()  # keep where it is once its parent goes
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in [o for o in bpy.data.objects if o not in before and o != obj]:
        bpy.data.objects.remove(o)
    # gen3d makes a few hundred thousand triangles; a house seen from above needs far fewer
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if tris > spec["tris"]:
        mod = obj.modifiers.new("less", "DECIMATE")
        mod.ratio = spec["tris"] / tris
        bpy.ops.object.modifier_apply(modifier=mod.name)
    drop_strays(obj)
    if spec.get("turn"):
        obj.data.transform(Matrix.Rotation(math.radians(spec["turn"]), 4, "Z"))
    lo, hi = bounds(obj)
    scale = spec["w"] / max(hi.x - lo.x, hi.y - lo.y)
    obj.data.transform(Matrix.Scale(scale, 4) @ Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
    obj.name = obj.data.name = f"house_{spec['name']}"
    for mat in obj.data.materials:  # pictures packed in a GLB count as missing until something reads them
        for node in mat.node_tree.nodes if mat and mat.use_nodes else []:
            if node.type == "TEX_IMAGE" and node.image is not None and node.image.packed_file is None and not node.image.has_data:
                node.image.reload()
    lo, hi = bounds(obj)
    return {"name": obj.name, "w": round(hi.x - lo.x, 2), "d": round(hi.y - lo.y, 2), "height": round(hi.z - lo.z, 2), "tris": sum(len(p.vertices) - 2 for p in obj.data.polygons)}


info = [one_building(spec) for spec in job["houses"]]
bpy.ops.export_scene.gltf(filepath=job["out"], export_format="GLB", export_apply=True, export_yup=True)
with open(job["info"], "w", encoding="utf-8") as f:
    json.dump(info, f)
