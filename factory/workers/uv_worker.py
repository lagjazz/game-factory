"""High-poly AI mesh -> clean, UV-unwrapped runtime mesh + baked tangent-space normal map.

Replaces the external uvprep.py, whose Blender smart_project produced roughly one UV island per
triangle on TripoSG output (0.2-10% of the atlas used, so a 4K texture carried almost no detail).
Order matters: weld -> decimate -> xatlas -> smooth normals -> texture -> bake normals from the high-poly.
"""
from __future__ import annotations

import textwrap
import time
from pathlib import Path

import numpy as np
import pymeshlab
import trimesh
import xatlas

from factory.workers.blender_worker import _run_blender_script

# Gutters survive three mip levels at this padding.
ATLAS_PADDING_PX = 6
WELD_PERCENT = 0.002
MIN_FLOATER_FACES = 64


def _load_merged(path: Path) -> trimesh.Trimesh:
    mesh = trimesh.load(str(path), force="mesh", process=False)
    if not isinstance(mesh, trimesh.Trimesh) or len(mesh.faces) == 0:
        raise ValueError(f"No triangle mesh in {path}")
    return mesh


def _weld_and_decimate(mesh: trimesh.Trimesh, target_faces: int) -> tuple[np.ndarray, np.ndarray]:
    ms = pymeshlab.MeshSet()
    ms.add_mesh(pymeshlab.Mesh(np.asarray(mesh.vertices, np.float64), np.asarray(mesh.faces, np.int32)))
    ms.meshing_merge_close_vertices(threshold=pymeshlab.PercentageValue(WELD_PERCENT))
    ms.meshing_remove_duplicate_faces()
    ms.meshing_remove_null_faces()
    ms.meshing_remove_connected_component_by_face_number(mincomponentsize=MIN_FLOATER_FACES)
    if ms.current_mesh().face_number() > target_faces:
        ms.meshing_decimation_quadric_edge_collapse(
            targetfacenum=int(target_faces), qualitythr=0.4, preservenormal=True, planarquadric=True, autoclean=True
        )
    ms.meshing_remove_unreferenced_vertices()
    cur = ms.current_mesh()
    return cur.vertex_matrix().astype(np.float32), cur.face_matrix().astype(np.uint32)


def _unwrap(v: np.ndarray, f: np.ndarray, tex_size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, int]:
    atlas = xatlas.Atlas()
    atlas.add_mesh(v, f)
    pack = xatlas.PackOptions()
    pack.padding = ATLAS_PADDING_PX
    pack.resolution = tex_size
    pack.bilinear = True
    atlas.generate(xatlas.ChartOptions(), pack)
    if len(atlas) != 1:
        raise RuntimeError("xatlas returned no mesh")
    vmap, idx, uv = atlas[0]
    return vmap, idx, uv, int(atlas.chart_count)


def prepare_uv_mesh(src: Path, dst: Path, target_faces: int = 60000, tex_size: int = 4096, unit_cube: bool = True) -> dict:
    """Write a welded, decimated, UV-unwrapped, smooth-shaded GLB. unit_cube matches the Stage-7 texture contract."""
    t0 = time.time()
    if target_faces < 100:
        raise ValueError(f"target_faces too small: {target_faces}")
    raw = _load_merged(src)
    v, f = _weld_and_decimate(raw, target_faces)
    if unit_cube:
        lo, hi = raw.bounds
        v = ((v - (lo + hi) / 2.0) / float((hi - lo).max())).astype(np.float32)
    smooth = trimesh.Trimesh(v, f, process=False).vertex_normals
    vmap, idx, uv, charts = _unwrap(v, f, tex_size)
    out = trimesh.Trimesh(
        vertices=v[vmap],
        faces=idx,
        vertex_normals=smooth[vmap],
        visual=trimesh.visual.TextureVisuals(uv=uv, material=trimesh.visual.material.PBRMaterial(name="uvholder")),
        process=False,
    )
    dst.parent.mkdir(parents=True, exist_ok=True)
    out.export(str(dst), include_normals=True)
    return {
        "src_faces": len(raw.faces),
        "faces": len(idx),
        "verts": len(vmap),
        "uv_charts": charts,
        "elapsed_s": round(time.time() - t0, 1),
        "output": str(dst),
    }


_NORMAL_BAKE = textwrap.dedent("""
import bpy, sys, json
hi_path, lo_path, dst, size, flip_g, ray = sys.argv[sys.argv.index("--") + 1:]
size = int(size); ray = float(ray)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 4

def load(path, name):
    before = set(sc.objects)
    if path.lower().endswith(".ply"):
        bpy.ops.wm.ply_import(filepath=path)
        # trimesh PLYs are glTF-space (Y up); the GLB importer rotates to Z up, so match it.
        for o in set(sc.objects) - before:
            o.rotation_euler = (1.5707963267948966, 0, 0)
    else:
        bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in set(sc.objects) - before if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    return ob

hi = load(hi_path, "hi")
for p in hi.data.polygons:
    p.use_smooth = True
lo = load(lo_path, "lo")

def fit_box(ob):
    xs = [v.co for v in ob.data.vertices]
    mn = [min(c[i] for c in xs) for i in range(3)]; mx = [max(c[i] for c in xs) for i in range(3)]
    return mn, mx
hb, lb = fit_box(hi), fit_box(lo)
drift = max(abs(hb[k][i] - lb[k][i]) for k in (0, 1) for i in range(3))
span = max(lb[1][i] - lb[0][i] for i in range(3))
if drift > 0.02 * span:
    raise RuntimeError(f"high/low meshes do not overlap: drift={drift:.4f} span={span:.4f}")

mat = lo.data.materials[0]
mat.use_nodes = True
nt = mat.node_tree
img = bpy.data.images.new("GF_Normal", size, size, alpha=False)
img.colorspace_settings.name = "Non-Color"
node = nt.nodes.new("ShaderNodeTexImage")
node.image = img
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
for n in nt.nodes:
    n.select = False
node.select = True
nt.nodes.active = node
bk = sc.render.bake
bk.use_selected_to_active = True
bk.cage_extrusion = ray * span
bk.max_ray_distance = ray * span * 2.5
bk.margin = 8
bk.normal_space = "TANGENT"
bk.normal_g = "NEG_Y" if flip_g == "1" else "POS_Y"
bpy.ops.object.select_all(action="DESELECT")
hi.select_set(True); lo.select_set(True)
bpy.context.view_layer.objects.active = lo
bpy.ops.object.bake(type="NORMAL")
img.pack()
nm = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(node.outputs["Color"], nm.inputs["Color"])
nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
bpy.data.objects.remove(hi, do_unlink=True)
lo.select_set(True)
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", export_yup=True, use_selection=True, export_tangents=True)
print("NORMAL_BAKE_OK", json.dumps({"drift": drift}))
""")


def bake_normals_from_high(high: Path, textured_low: Path, dst: Path, size: int = 4096, ray_ratio: float = 0.012) -> dict:
    """Bake the detail lost in decimation into a tangent normal map (glTF/OpenGL +Y; UE's glTF importer flips green)."""
    t0 = time.time()
    out = _run_blender_script(
        _NORMAL_BAKE, [str(high), str(textured_low), str(dst), str(size), "0", str(ray_ratio)], timeout=1800
    )
    if "NORMAL_BAKE_OK" not in (out or "") or not dst.exists():
        raise RuntimeError(f"normal bake failed:\n{(out or '')[-1500:]}")
    return {"output": str(dst), "size": size, "elapsed_s": round(time.time() - t0, 1)}
