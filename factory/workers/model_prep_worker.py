"""Split a downloaded glTF into one GLB per object: pivot at base centre, leaves alpha-masked, no LOD duplicates."""
from __future__ import annotations

import json
from pathlib import Path

import pygltflib

from factory.workers.blender_worker import _run_blender_script

_SCRIPT = r"""
import bpy, sys, os, re, json
import numpy as np
from mathutils import Vector, Matrix
src, out = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
keep = [o for o in objs if not re.search(r"_LOD[1-9]", o.name)] or objs
made = []
for o in keep:
    o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
    co = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(0), co.max(0)
    base = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]))
    if hi[2] - lo[2] > 2.0:  # trees: the trunk, not the crown, decides where the pivot goes
        base.x, base.y = co[co[:, 2] < lo[2] + 0.05 * (hi[2] - lo[2])][:, :2].mean(0).tolist()
    o.data.transform(Matrix.Translation(-base))
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    name = re.sub(r"[^A-Za-z0-9_]", "_", o.name)
    path = os.path.join(out, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True)
    made.append({"file": path, "size_m": [round(d, 2) for d in o.dimensions]})
with open(os.path.join(out, "prepared.json"), "w") as fp:
    json.dump(made, fp, indent=1)
"""


def mask_leaves(glb: Path, cutoff: float = 0.35) -> int:
    """Nanite cannot draw translucent leaves. Turn BLEND materials into two-sided alpha-masked ones."""
    g = pygltflib.GLTF2().load(str(glb))
    changed = 0
    for m in g.materials:
        if m.alphaMode == "BLEND":
            m.alphaMode, m.alphaCutoff, m.doubleSided = "MASK", cutoff, True
            changed += 1
    if changed:
        g.save(str(glb))
    return changed


def prepare_model(src: Path) -> list[dict]:
    """Idempotent. Returns [{file, size_m}], one entry per object."""
    out = src.parent / "prepared"
    manifest = out / "prepared.json"
    if not manifest.exists():
        out.mkdir(exist_ok=True)
        _run_blender_script(_SCRIPT, [str(src), str(out)], timeout=600)
        for item in json.loads(manifest.read_text(encoding="utf-8")):
            mask_leaves(Path(item["file"]))
    return json.loads(manifest.read_text(encoding="utf-8"))
