"""Gate 2-Q: does this GLB actually carry the detail its file size claims?

Catches the failures that shipped as "AAA 2K PBR" before: one UV island per triangle, an empty
atlas, flat-shaded facets, a missing normal map, metal rock.
"""
from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pygltflib
from PIL import Image

_COMPONENT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
_WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
_RASTER = 1024
MAX_ISLANDS_PER_1K_FACES = 120
MIN_UV_COVERAGE = 0.35
MAX_FLAT_FRACTION = 0.5
MAX_METAL_FRACTION_NONMETAL = 0.05
MIN_TEX_SIZE = 1024


@dataclass(frozen=True)
class Primitive:
    pos: np.ndarray
    nrm: np.ndarray | None
    uv: np.ndarray | None
    idx: np.ndarray
    material: int | None


def _accessor(g: pygltflib.GLTF2, blob: bytes, i: int) -> np.ndarray:
    a = g.accessors[i]
    if a.bufferView is None:
        raise ValueError("sparse/empty accessors are not supported")
    bv = g.bufferViews[a.bufferView]
    dtype, width = np.dtype(_COMPONENT[a.componentType]), _WIDTH[a.type]
    start = (bv.byteOffset or 0) + (a.byteOffset or 0)
    item = dtype.itemsize * width
    stride = bv.byteStride or item
    if stride == item:
        return np.frombuffer(blob, dtype, a.count * width, start).reshape(a.count, width)
    raw = np.frombuffer(blob, np.uint8, stride * (a.count - 1) + item, start)
    rows = np.lib.stride_tricks.as_strided(raw, (a.count, item), (stride, 1))
    return np.ascontiguousarray(rows).view(dtype).reshape(a.count, width)


def load_primitives(g: pygltflib.GLTF2) -> list[Primitive]:
    blob = g.binary_blob()
    out = []
    for mesh in g.meshes:
        for p in mesh.primitives:
            pos = _accessor(g, blob, p.attributes.POSITION)
            idx = np.arange(len(pos)) if p.indices is None else _accessor(g, blob, p.indices).ravel()
            nrm = _accessor(g, blob, p.attributes.NORMAL) if p.attributes.NORMAL is not None else None
            uv = _accessor(g, blob, p.attributes.TEXCOORD_0) if p.attributes.TEXCOORD_0 is not None else None
            out.append(Primitive(pos, nrm, uv, idx.astype(np.int64).reshape(-1, 3), p.material))
    return out


def count_islands(faces: np.ndarray, n_verts: int) -> int:
    """Connected components over shared vertex indices; exporters split vertices exactly at UV seams."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    used, inv = np.unique(faces, return_inverse=True)
    f = inv.reshape(-1, 3)
    rows, cols = np.r_[f[:, 0], f[:, 1]], np.r_[f[:, 1], f[:, 2]]
    graph = coo_matrix((np.ones(len(rows), np.int8), (rows, cols)), shape=(len(used), len(used)))
    return int(connected_components(graph, directed=False)[0])


def uv_coverage(uv: np.ndarray, faces: np.ndarray, size: int = _RASTER) -> float:
    """Fraction of the 0-1 atlas touched by any triangle (union, so overlaps are not double counted)."""
    from PIL import ImageDraw

    img = Image.new("1", (size, size))
    draw = ImageDraw.Draw(img)
    for tri in np.clip(uv[faces], 0, 1) * (size - 1):
        draw.polygon([tuple(p) for p in tri], fill=1)
    return float(np.asarray(img).mean())


def flat_fraction(p: Primitive) -> float:
    """Share of triangles whose three corner normals all equal the face normal."""
    if p.nrm is None:
        return 1.0
    v = p.pos[p.idx]
    fn = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    length = np.linalg.norm(fn, axis=1)
    ok = length > 1e-12
    if not ok.any():
        return 1.0
    fn = fn[ok] / length[ok, None]
    dots = np.einsum("ijk,ik->ij", p.nrm[p.idx][ok], fn)
    return float((dots > 0.9999).all(axis=1).mean())


def _image(g: pygltflib.GLTF2, tex_index: int) -> Image.Image:
    img = g.images[g.textures[tex_index].source]
    bv = g.bufferViews[img.bufferView]
    start = bv.byteOffset or 0
    return Image.open(io.BytesIO(g.binary_blob()[start : start + bv.byteLength]))


def evaluate_asset_quality(glb: Path, metallic: bool = False, tiling: bool = False) -> dict:
    """metallic: the subject really is metal. tiling: modular kit piece using tiling materials (UV rules relaxed)."""
    g = pygltflib.GLTF2().load(str(glb))
    prims = load_primitives(g)
    checks: list[dict] = []

    def add(name: str, passed: bool, detail: str, fix: str) -> None:
        checks.append({"name": name, "passed": bool(passed), "detail": detail, "fix": "" if passed else fix})

    faces = sum(len(p.idx) for p in prims)
    add("has_faces", faces > 0, f"faces={faces}", "regenerate the mesh")
    if not faces:
        return _report(glb, checks)

    flat = sum(flat_fraction(p) * len(p.idx) for p in prims) / faces
    if not tiling:
        add("smooth_shading", flat <= MAX_FLAT_FRACTION, f"flat_fraction={flat:.2f}", "gf uv-prep writes smooth normals")

    with_uv = [p for p in prims if p.uv is not None]
    add("uv_everywhere", len(with_uv) == len(prims), f"{len(with_uv)}/{len(prims)} primitives", "gf uv-prep")
    if with_uv and not tiling:
        islands = sum(count_islands(p.idx, len(p.pos)) for p in with_uv)
        per_1k = islands / faces * 1000
        add("uv_islands", per_1k <= MAX_ISLANDS_PER_1K_FACES, f"{islands} islands, {per_1k:.0f}/1k faces", "gf uv-prep (weld + xatlas)")
        cover = min(uv_coverage(p.uv, p.idx) for p in with_uv)
        add("uv_coverage", cover >= MIN_UV_COVERAGE, f"coverage={cover:.3f}", "gf uv-prep (weld + xatlas)")

    for i, m in enumerate(g.materials or []):
        pbr = m.pbrMetallicRoughness
        base = pbr.baseColorTexture if pbr else None
        add(f"mat{i}_base_color_map", base is not None, m.name or str(i), "texture the mesh")
        add(f"mat{i}_normal_map", m.normalTexture is not None, m.name or str(i), "gf normal-bake from the high-poly")
        if base is not None:
            size = min(_image(g, base.index).size)
            add(f"mat{i}_tex_size", size >= MIN_TEX_SIZE, f"{size}px", f"use textures >= {MIN_TEX_SIZE}px")
        if pbr and not metallic:
            frac = float(pbr.metallicFactor if pbr.metallicFactor is not None else 1.0)
            if pbr.metallicRoughnessTexture is not None:
                blue = np.asarray(_image(g, pbr.metallicRoughnessTexture.index).convert("RGB").resize((256, 256)))[..., 2]
                frac *= float((blue > 128).mean())
            add(f"mat{i}_not_metal", frac <= MAX_METAL_FRACTION_NONMETAL, f"metal_fraction={frac:.2f}", "set metallic to 0, or pass --metallic")
    if not g.materials:
        add("has_material", False, "no material", "texture the mesh")
    return _report(glb, checks)


def _report(glb: Path, checks: list[dict]) -> dict:
    passed = all(c["passed"] for c in checks)
    return {"asset": str(glb), "status": "PASS" if passed else "FAIL", "passed": passed, "checks": checks}
