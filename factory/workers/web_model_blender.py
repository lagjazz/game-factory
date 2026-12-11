"""Runs inside Blender: one scanned model -> few enough triangles for a browser.

Leaves are thinned (whole cards removed, the rest enlarged) because collapsing edges of alpha cards destroys them.
"""
import json
import sys

import bpy
import numpy as np

src, dst, target, masked = sys.argv[sys.argv.index("--") + 1 :]
target, masked = int(target), set(json.loads(masked))


def islands(nv, edges):
    """Connected component of every vertex, by pointer jumping."""
    label = np.arange(nv)
    while True:
        low = np.minimum(label[edges[:, 0]], label[edges[:, 1]])
        new = label.copy()
        np.minimum.at(new, edges[:, 0], low)
        np.minimum.at(new, edges[:, 1], low)
        new = new[new]
        if (new == label).all():
            return label
        label = new


def thin(ob, ratio):
    me = ob.data
    me.calc_loop_triangles()
    nv, nt = len(me.vertices), len(me.loop_triangles)
    co, tri, loops = np.empty(nv * 3, np.float32), np.empty(nt * 3, np.int64), np.empty(nt * 3, np.int64)
    me.vertices.foreach_get("co", co)
    me.loop_triangles.foreach_get("vertices", tri)
    me.loop_triangles.foreach_get("loops", loops)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", uv)
    co, t3, uv = co.reshape(-1, 3), tri.reshape(-1, 3), uv.reshape(-1, 2)[loops]
    # a glTF import splits vertices at every UV seam, so weld by position first
    _, weld = np.unique(np.round(co, 5), axis=0, return_inverse=True)
    weld = weld.ravel()
    w3 = weld[t3]
    lab = islands(weld.max() + 1, np.concatenate([w3[:, :2], w3[:, 1:]]))[weld]
    ids = np.unique(lab)
    rng = np.random.default_rng(1)
    kept = rng.choice(ids, max(1, int(len(ids) * ratio)), replace=False)
    keep_v = np.isin(lab, kept)
    grow = min(6.0, (1 / ratio) ** 0.5)
    count = np.bincount(lab, minlength=nv).clip(1)
    centre = np.stack([np.bincount(lab, co[:, k], minlength=nv) / count for k in range(3)], 1)[lab]
    co = centre + (co - centre) * grow
    keep_t = keep_v[t3[:, 0]]
    remap = np.cumsum(keep_v) - 1
    new = bpy.data.meshes.new(me.name + "_thin")
    new.from_pydata(co[keep_v].tolist(), [], remap[t3[keep_t]].tolist())
    layer = new.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", uv.reshape(-1, 3, 2)[keep_t].ravel())
    for m in me.materials:
        new.materials.append(m)
    new.polygons.foreach_set("use_smooth", [True] * len(new.polygons))
    ob.data = new


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
for o in [o for o in bpy.data.objects if o.type == "MESH"]:
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    if len(o.data.materials) > 1:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.separate(type="MATERIAL")
        bpy.ops.object.mode_set(mode="OBJECT")
objs = [o for o in bpy.data.objects if o.type == "MESH" and len(o.data.polygons)]


def is_leaf(o):
    return any(m and m.name in masked for m in o.data.materials)


faces = {o: len(o.data.polygons) for o in objs}
leaves = sum(n for o, n in faces.items() if is_leaf(o))
solid = sum(faces.values()) - leaves
share = 0.7 if leaves and solid else 1.0
for o in objs:
    budget = target * (share if is_leaf(o) else (1 - share if leaves else 1))
    ratio = budget / max(leaves if is_leaf(o) else solid, 1)
    if ratio >= 1:
        continue
    if is_leaf(o):
        thin(o, ratio)
    else:
        bpy.context.view_layer.objects.active = o
        mod = o.modifiers.new("d", "DECIMATE")
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier="d")
bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_apply=True)
tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
top = max((o.matrix_world @ v.co).z for o in objs for v in o.data.vertices)
width = max(max(abs(v.co.x), abs(v.co.y)) for o in objs for v in o.data.vertices)
json.dump({"tris": tris, "height": round(top, 2), "radius": round(width, 2), "was": sum(faces.values())}, open(dst + ".json", "w"))
