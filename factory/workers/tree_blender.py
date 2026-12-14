"""Grows a tree from parameters (runs INSIDE Blender, see tree_worker.py) - gf tree.

Ported from the sweethome atelier's tree grower. Image-to-3D cannot make a tree crown (thousands of
leaves with gaps: no surface), so the tree is grown the way tree tools do it: attraction points in the
crown's shape pull branches toward them (space colonization, Runions et al. 2007), radii by Leonardo's
rule, bark tubes, leaf cards with cut-out edges at the twig ends in three tints. Objects: "Tree" (bark)
and "Tree_Foliage" (leaves). Same params + seed = the same tree.

Arguments after --: params.json seed out.glb [preview.png]
"""
from __future__ import annotations

import math
import random

import bmesh
import bpy
import mathutils
from mathutils import Vector
from mathutils.kdtree import KDTree

import json
import sys


# ---- helpers (from the atelier library) ----

def _rgb(c, alpha: bool = False):
    if c is None:
        c = (1.0, 1.0, 1.0)
    if isinstance(c, str):
        h = c.lstrip("#")
        if len(h) != 6:
            raise ValueError(f"bad colour {c!r}")
        c = tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    c = tuple(float(x) for x in c)
    if len(c) == 3 and alpha:
        c = c + (1.0,)
    return c if alpha else c[:3]


def _pack_rgba_image(name: str, w: int, h: int, rgba_flat, colorspace: str = "sRGB"):
    """Create a Blender image from a flat RGBA float list/array and pack it so glTF/GLB exports it."""
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True)
    img.pixels.foreach_set(rgba_flat)
    if colorspace != "sRGB":
        try:
            img.colorspace_settings.name = colorspace
        except Exception:
            pass
    img.pack()
    return img


def _fbm_2d(U, V, octaves: int = 5, freq_u: float = 6.0, freq_v: float = 3.0, seed: int = 7):
    """Fast tileable-in-V multi-octave 2D turbulence/fBm using numpy (no external deps)."""
    import numpy as np
    rng = np.random.default_rng(seed)
    acc = np.zeros_like(U, dtype=np.float32)
    amp = 0.55
    fu, fv = float(freq_u), float(freq_v)
    two_pi = 2.0 * np.pi
    for _ in range(octaves):
        # Sum 3 rotated wave components per octave for isotropic organic turbulence
        layer = np.zeros_like(U, dtype=np.float32)
        for _k in range(3):
            ph = float(rng.uniform(0.0, two_pi))
            ku = float(rng.uniform(0.75, 1.35)) * fu
            kv = max(1.0, round(float(rng.uniform(0.75, 1.35)) * fv))
            sgn = 1.0 if rng.random() > 0.5 else -1.0
            layer += np.sin(two_pi * (ku * U + sgn * kv * V) + ph)
        acc += amp * (layer / 3.0)
        fu *= 2.05
        fv *= 2.0
        amp *= 0.52
    return (acc - acc.min()) / (np.ptp(acc) + 1e-6)


def _make_bark_texture(prefix: str, bark_color="#4a3728", size: int = 256):
    """Packed procedural furrowed tree-bark RGBA texture with subtle mossy crevices."""
    import numpy as np
    rgb = _rgb(bark_color)
    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    U, V = np.meshgrid(u, v)
    furrow = _fbm_2d(U, V, octaves=5, freq_u=14.0, freq_v=3.0, seed=19)
    fine = _fbm_2d(U, V, octaves=3, freq_u=28.0, freq_v=10.0, seed=47)
    ridge = np.clip(0.55 + 0.55 * furrow + 0.20 * fine, 0.22, 1.15)
    moss = np.clip((0.36 - furrow) * 2.4, 0.0, 1.0) * np.clip(1.0 - V * 1.4, 0.0, 1.0) * 0.45
    alb = np.empty((size, size, 4), dtype=np.float32)
    alb[:, :, 0] = np.clip(rgb[0] * ridge * (1.0 - moss) + 0.14 * moss, 0.0, 1.0)
    alb[:, :, 1] = np.clip(rgb[1] * ridge * (1.0 - moss) + 0.28 * moss, 0.0, 1.0)
    alb[:, :, 2] = np.clip(rgb[2] * ridge * (1.0 - moss) + 0.10 * moss, 0.0, 1.0)
    alb[:, :, 3] = 1.0
    return _pack_rgba_image(f"{prefix}_BarkAlbedo", size, size, alb.ravel(), colorspace="sRGB")


def _make_cutout_foliage_mat(name: str, img, roughness: float = 0.62, subsurface: float = 0.25):
    """Principled BSDF material with packed alpha-cutout RGBA image (Cycles + EEVEE + glTF)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    try:
        mat.blend_method = "CLIP"
        mat.alpha_threshold = 0.38
    except Exception:
        pass
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = float(roughness)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.22
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = float(subsurface)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat

SHAPES = ("round", "oval", "weeping", "conical", "columnar", "umbrella", "irregular")
LEAF_TYPES = ("broadleaf", "willow", "needle")

DEFAULTS = {
    "height_m": 6.0,           # the whole tree
    "trunk_frac": 0.35,        # clear trunk below the crown, of the height
    "trunk_radius_frac": 0.045,  # trunk radius at the base, of the height
    "lean_deg": 0.0,           # the trunk leans this much (toward lean_dir_deg)
    "lean_dir_deg": 0.0,
    "crown_shape": "round",
    "crown_width_frac": 0.8,   # crown width / tree height
    "branchiness": 0.5,        # 0 few big branches .. 1 many fine ones
    "gnarl": 0.3,              # 0 straight .. 1 twisted
    "density": 0.6,            # leaves: 0 bare .. 1 dense
    "leaf_size": 0.5,          # 0 small .. 1 large
    "leaf_type": "broadleaf",
    "leaf_colors": ["#4f7a2e", "#6b9a3a", "#3c5f24"],
    "bark_color": "#4a3a2c",
    "flowers": 0.0,            # blossom: 0 none .. 1 covered (a cherry in spring)
    "flower_color": "#f4b6c8",
    "fruit": 0.0,              # fruit hanging under the twigs: 0 none .. 1 laden
    "fruit_color": "#c8302a",
    "fruit_size": 0.08,        # one fruit's diameter, metres (apple 0.08, cherry 0.02, orange 0.09)
}


def clean(params: dict | None) -> dict:
    """Params with defaults, clamped to sane ranges (the AI's numbers are only suggestions)."""
    p = {**DEFAULTS, **(params or {})}
    def f(k, lo, hi):
        try:
            p[k] = min(hi, max(lo, float(p[k])))
        except (TypeError, ValueError):
            p[k] = DEFAULTS[k]
    f("height_m", 0.5, 60)
    f("trunk_frac", 0.05, 0.8)
    f("trunk_radius_frac", 0.01, 0.12)
    f("lean_deg", -40, 40)
    f("lean_dir_deg", -360, 360)
    f("crown_width_frac", 0.15, 2.0)
    f("fruit_size", 0.01, 0.4)
    for k in ("branchiness", "gnarl", "density", "leaf_size", "flowers", "fruit"):
        f(k, 0.0, 1.0)
    if p["crown_shape"] not in SHAPES:
        p["crown_shape"] = "round"
    if p["leaf_type"] not in LEAF_TYPES:
        p["leaf_type"] = "broadleaf"
    cols = [c for c in (p.get("leaf_colors") or []) if isinstance(c, str) and len(c) == 7 and c.startswith("#")]
    p["leaf_colors"] = (cols or DEFAULTS["leaf_colors"])[:3]
    for k in ("bark_color", "flower_color", "fruit_color"):
        if not (isinstance(p[k], str) and len(p[k]) == 7 and p[k].startswith("#")):
            p[k] = DEFAULTS[k]
    return p


def envelope(shape: str, u: float, az: float = 0.0, phase: float = 0.0) -> float:
    """Crown radius (fraction of its widest) at height u (0 = crown base .. 1 = top)."""
    u = min(1.0, max(0.0, u))
    if shape == "round":
        return math.sqrt(max(0.0, 1 - (2 * u - 1) ** 2))
    if shape == "oval":
        return math.sin(math.pi * u) ** 0.9
    if shape == "weeping":        # a dome that comes far down (its twigs then hang below)
        return math.sqrt(max(0.0, 1 - (1.1 * u - 0.1) ** 2)) if u > 0.0 else 0.0
    if shape == "conical":
        return (1 - u) * min(1.0, u * 8)
    if shape == "columnar":
        return math.sin(math.pi * u) ** 0.35 * 0.55
    if shape == "umbrella":       # wide flat top, narrow below
        return min(1.0, u * 1.6) ** 2 * math.sqrt(max(0.0, 1 - u ** 6))
    # irregular: a round crown with lobes
    lobes = 0.75 + 0.25 * math.sin(3 * az + phase) + 0.12 * math.sin(5 * az + 2 * phase)
    return math.sqrt(max(0.0, 1 - (2 * u - 1) ** 2)) * lobes


def _inside(p: dict, v: Vector, R: float, base: float, top: float, phase: float, lean: Vector) -> bool:
    w = v - lean * v.z
    u = (v.z - base) / max(top - base, 1e-6)
    if not 0.0 <= u <= 1.0:
        return False
    az = math.atan2(w.y, w.x)
    return math.hypot(w.x, w.y) <= R * envelope(p["crown_shape"], u, az, phase) + 1e-6


def crown_points(p: dict, rng: random.Random, n: int) -> list[Vector]:
    """Attraction points in the crown, gathered in clumps (a real crown is clusters of leaves with
    gaps between them where the branches show), each clump inside the envelope."""
    h = p["height_m"]
    base = h * p["trunk_frac"] * (0.6 if p["crown_shape"] == "weeping" else 1.0)
    top = h
    R = p["crown_width_frac"] * h / 2
    phase = rng.uniform(0, 6.28)
    lean = _lean(p)
    def any_point() -> Vector | None:
        for _ in range(60):
            u = rng.random()
            az = rng.uniform(0, 2 * math.pi)
            r = R * envelope(p["crown_shape"], u, az, phase) * math.sqrt(rng.random())
            z = base + (top - base) * u
            v = Vector((math.cos(az) * r, math.sin(az) * r, z)) + lean * z
            if _inside(p, v, R, base, top, phase, lean):
                return v
        return None
    k = int(6 + 18 * p["branchiness"])
    centres = [c for c in (any_point() for _ in range(k)) if c is not None]
    sigma = max(R, (top - base) / 2) * (0.22 - 0.08 * p["branchiness"])
    out = []
    tries = 0
    while len(out) < n and tries < n * 20 and centres:
        tries += 1
        c = centres[rng.randrange(len(centres))]
        v = c + Vector((rng.gauss(0, sigma), rng.gauss(0, sigma), rng.gauss(0, sigma * 0.8)))
        if _inside(p, v, R, base, top, phase, lean):
            out.append(v)
    return out


def _lean(p: dict) -> Vector:
    a, d = math.radians(p["lean_deg"]), math.radians(p["lean_dir_deg"])
    return Vector((math.cos(d) * math.tan(a), math.sin(d) * math.tan(a), 0.0))


def colonize(p: dict, rng: random.Random) -> tuple[list[Vector], list[int]]:
    """Branch nodes (positions, parent index; -1 = the root)."""
    h = p["height_m"]
    step = h / (38 + 30 * p["branchiness"])
    n_attr = int(400 + 2600 * (0.35 + 0.65 * p["branchiness"]))
    attr = crown_points(p, rng, n_attr)
    influence, kill = step * (9 - 3 * p["branchiness"]), step * 1.6
    lean = _lean(p)
    pos = [Vector((0, 0, 0))]
    parent = [-1]
    # the clear trunk: straight up (with its lean and a little wander) to the crown
    crown_base = h * p["trunk_frac"] * (0.6 if p["crown_shape"] == "weeping" else 1.0)
    while pos[-1].z < crown_base:
        last = pos[-1]
        wander = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)) * step * 0.25 * p["gnarl"]
        nxt = last + (Vector((0, 0, 1)) + lean).normalized() * step + wander
        pos.append(nxt)
        parent.append(len(pos) - 2)
    up = {"conical": 0.35, "columnar": 0.5, "weeping": -0.15, "umbrella": 0.05}.get(p["crown_shape"], 0.12)
    for _ in range(400):
        if not attr:
            break
        kd = KDTree(len(pos))
        for i, v in enumerate(pos):
            kd.insert(v, i)
        kd.balance()
        pull: dict[int, Vector] = {}
        for a in attr:
            co, i, d = kd.find(a)
            if d <= influence:
                pull.setdefault(i, Vector())
                pull[i] += (a - pos[i]).normalized()
        if not pull:
            # nothing in reach: the top of the trunk climbs on toward the crown
            tip = max(range(len(pos)), key=lambda k: pos[k].z)
            pos.append(pos[tip] + Vector((0, 0, step)))
            parent.append(tip)
            if pos[-1].z > h * 1.05:
                break
            continue
        grown = 0
        for i, d in pull.items():
            d = d.normalized() + Vector((0, 0, up)) + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1),
                                                              rng.uniform(-1, 1))) * 0.35 * p["gnarl"]
            if d.length < 1e-6:
                continue
            nxt = pos[i] + d.normalized() * step
            if any((nxt - pos[j]).length < step * 0.3 for j in (i, parent[i]) if j >= 0):
                continue
            pos.append(nxt)
            parent.append(i)
            grown += 1
        kd = KDTree(len(pos))
        for i, v in enumerate(pos):
            kd.insert(v, i)
        kd.balance()
        attr = [a for a in attr if kd.find(a)[2] > kill]
        if not grown:
            break
    return pos, parent


def radii(pos: list[Vector], parent: list[int], p: dict) -> list[float]:
    """Leonardo's rule from the twigs down, the trunk scaled to the asked base radius."""
    n = len(pos)
    kids = [[] for _ in range(n)]
    for i, q in enumerate(parent):
        if q >= 0:
            kids[q].append(i)
    r = [0.0] * n
    twig = 1.0
    order = sorted(range(n), key=lambda i: -_depth(i, parent))
    for i in order:
        r[i] = twig if not kids[i] else sum(r[k] ** 2.0 for k in kids[i]) ** (1 / 2.0)
    scale = p["height_m"] * p["trunk_radius_frac"] / max(r[0], 1e-6)
    out = [max(v * scale, p["height_m"] * 0.0016) for v in r]
    out[0] *= 1.35                                   # root flare
    if n > 1:
        out[1] *= 1.12
    return out


_depth_cache: dict = {}


def _depth(i: int, parent: list[int]) -> int:
    key = (id(parent), i)
    if key in _depth_cache:
        return _depth_cache[key]
    d, j = 0, i
    while parent[j] >= 0:
        j = parent[j]
        d += 1
    _depth_cache[key] = d
    return d


def chains(parent: list[int], r: list[float]) -> list[list[int]]:
    """Branches as node chains: the thickest child continues its parent, the others start anew
    (from the parent node, so every branch is attached)."""
    n = len(parent)
    kids = [[] for _ in range(n)]
    for i, q in enumerate(parent):
        if q >= 0:
            kids[q].append(i)
    out = []
    stack = [[0]]
    while stack:
        ch = stack.pop()
        i = ch[-1]
        while kids[i]:
            ks = sorted(kids[i], key=lambda k: -r[k])
            for k in ks[1:]:
                stack.append([i, k])
            i = ks[0]
            ch.append(i)
        out.append(ch)
    return out


def _tube(bm, uv, pts: list[Vector], rads: list[float], sides: int) -> None:
    """A bark tube along a branch, its rings carried along without twisting (parallel transport;
    the shared atelier_lib helper flips its frame every ring, which turns a trunk into a screw)."""
    n = len(pts)
    tans = []
    for i in range(n):
        t = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)])
        tans.append(t.normalized() if t.length > 1e-9 else Vector((0, 0, 1)))
    ref = Vector((1, 0, 0)) if abs(tans[0].z) > 0.9 else Vector((0, 0, 1))
    normal = tans[0].cross(ref).normalized()
    rings, v_acc = [], 0.0
    for i in range(n):
        if i:
            q = tans[i - 1].rotation_difference(tans[i])
            normal = (q @ normal).normalized()
        binormal = tans[i].cross(normal).normalized()
        ring = [bm.verts.new(pts[i] + (normal * math.cos(2 * math.pi * k / sides)
                                        + binormal * math.sin(2 * math.pi * k / sides)) * rads[i]) for k in range(sides)]
        rings.append((ring, v_acc))
        if i + 1 < n:
            v_acc += (pts[i + 1] - pts[i]).length / max(0.05, rads[i] * 4.0)
    for i in range(n - 1):
        (r0, v0), (r1, v1) = rings[i], rings[i + 1]
        for k in range(sides):
            kn = (k + 1) % sides
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            except ValueError:
                continue
            f.smooth = True
            for loop, co in zip(f.loops, ((k / sides, v0), ((k + 1) / sides, v0), ((k + 1) / sides, v1), (k / sides, v1))):
                loop[uv].uv = co


def _smooth(pts: list[Vector], rounds: int = 3) -> list[Vector]:
    """A branch without the zigzag of its growth steps (the ends stay put: it stays attached)."""
    pts = [v.copy() for v in pts]
    for _ in range(rounds):
        pts = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, len(pts) - 1)] + [pts[-1]]
    return pts


def _add_blossoms(lb, luv, p: dict, rng: random.Random, tips: list[Vector], card: float) -> int:
    """Blossom cards on the twig ends, pushed to the outside of the crown where flowers show.
    Material index = after the leaf tints. Returns how many were added."""
    if p["flowers"] <= 0 or not tips:
        return 0
    mid = sum(tips, Vector()) / len(tips)
    mat = len(p["leaf_colors"])
    n = 0
    for t in tips:
        if rng.random() > p["flowers"]:
            continue
        out = t - mid
        out = Vector((out.x, out.y, out.z * 0.5)).normalized() if out.length > 1e-6 else Vector((0, 0, 1))
        for _ in range(1 + int(round(2 * p["flowers"]))):
            c = t + out * card * 0.35 + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.5, 1))) * card * 0.5
            w = card * rng.uniform(0.85, 1.2)
            rot = mathutils.Euler((rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0), rng.uniform(0, 6.28)), "XYZ").to_matrix()
            vs = [lb.verts.new(rot @ Vector(((uu - 0.5) * w, (vv - 0.5) * w, 0.0)) + c) for uu, vv in ((0, 0), (1, 0), (1, 1), (0, 1))]
            try:
                f = lb.faces.new(vs)
            except ValueError:
                continue
            f.material_index = mat
            for loop, (uu, vv) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                loop[luv].uv = (uu, vv)
            n += 1
    return n


def _add_fruit(lb, luv, p: dict, rng: random.Random, tips: list[Vector], mat: int) -> int:
    """Round fruit hanging just under the twig ends (more on the outside and lower half of the
    crown, as on an apple tree), low-poly spheres slightly squashed. Returns how many."""
    if p["fruit"] <= 0 or not tips:
        return 0
    mid = sum(tips, Vector()) / len(tips)
    zs = sorted(t.z for t in tips)
    ztop = zs[-1]
    n = 0
    for t in tips:
        outer = min(1.0, (Vector((t.x - mid.x, t.y - mid.y, 0)).length / max(1e-3, p["height_m"] * p["crown_width_frac"] * 0.5)))
        low = 1.0 - 0.5 * max(0.0, (t.z - mid.z) / max(1e-3, ztop - mid.z))
        if rng.random() > p["fruit"] * 0.4 * (0.5 + 0.5 * outer) * low:
            continue
        rad = p["fruit_size"] * 0.5 * rng.uniform(0.85, 1.15)
        c = t + Vector((rng.uniform(-1, 1) * rad, rng.uniform(-1, 1) * rad, -rad * rng.uniform(1.2, 2.5)))
        seg, rings = 8, 6
        ring_vs = []
        for j in range(1, rings):
            th = math.pi * j / rings
            ring_vs.append([lb.verts.new(c + Vector((math.sin(th) * math.cos(2 * math.pi * k / seg) * rad,
                                                      math.sin(th) * math.sin(2 * math.pi * k / seg) * rad,
                                                      math.cos(th) * rad * 0.9))) for k in range(seg)])
        top, bot = lb.verts.new(c + Vector((0, 0, rad * 0.8))), lb.verts.new(c - Vector((0, 0, rad * 0.9)))
        faces = [[top, ring_vs[0][k], ring_vs[0][(k + 1) % seg]] for k in range(seg)]
        for a, b in zip(ring_vs, ring_vs[1:]):
            faces += [[a[k], b[k], b[(k + 1) % seg], a[(k + 1) % seg]] for k in range(seg)]
        faces += [[ring_vs[-1][k], bot, ring_vs[-1][(k + 1) % seg]] for k in range(seg)]
        for vs in faces:
            f = lb.faces.new(vs)
            f.material_index = mat
            f.smooth = True
            for loop in f.loops:
                loop[luv].uv = (0.5, 0.5)
        n += 1
    return n


def _hanging(tip: Vector, rng: random.Random, length: float, step: float) -> list[Vector]:
    """A willow's twig: falls from the tip in a soft curve."""
    pts = [tip]
    d = Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), -1)).normalized()
    while (pts[-1] - tip).length < length:
        d = (d + Vector((0, 0, -0.35))).normalized()
        pts.append(pts[-1] + d * step)
    return pts


def _leaf_shape(s, kind: str):
    """Half-width of a leaf (fraction of its length) at s = 0 base .. 1 tip."""
    import numpy as np
    sc = np.clip(s, 0.0, 1.0)
    if kind == "needle":
        return 0.03 * (1.0 - sc ** 3)
    if kind == "willow":                       # lanceolate: long, narrow, widest a third up
        return 0.11 * np.sin(np.pi * sc ** 0.75) ** 0.9
    return 0.36 * np.sin(np.pi * sc ** 0.72) ** 0.85 * (1.0 - 0.25 * sc)   # ovate, pointed tip


TWIG_END = {"broadleaf": 0.72, "willow": 0.56, "needle": 0.84}   # where the twig stops (UV v), leaves fit above


def _twig_leaves(kind: str, rng) -> list[tuple[float, int, float, float, float]]:
    """(where on the twig 0..1, side -1/+1, leaf length, angle from the twig in radians, width scale)."""
    out = []
    if kind == "needle":
        for k in range(46):
            t = 0.05 + 0.75 * k / 45
            for side in (-1, 1):
                out.append((t + rng.uniform(-0.01, 0.01), side, 0.36 * (1.05 - 0.55 * t) * rng.uniform(0.85, 1.1),
                            rng.uniform(0.95, 1.3), 1.0))
        return out
    n = 9 if kind == "willow" else 7
    for k in range(n):
        t = (0.06 + 0.46 * k / (n - 1)) if kind == "willow" else (0.08 + 0.56 * k / (n - 1))
        side = -1 if k % 2 == 0 else 1
        if kind == "willow":
            out.append((t, side, rng.uniform(0.36, 0.46), rng.uniform(0.22, 0.4), 1.0))
        else:
            # lower leaves are bigger and stand out wider; some are seen at a slant (narrower)
            out.append((t, side, (0.40 - 0.13 * t) * rng.uniform(0.88, 1.1), (1.05 - 0.45 * t) + rng.uniform(-0.12, 0.12),
                        rng.choice((1.0, 1.0, 0.65))))
    out.append((TWIG_END.get(kind, 0.72) - 0.01, 0, 0.24 if kind != "willow" else 0.4, 0.0, 1.0))   # the leaf at the end of the twig
    return out


def _leaf_texture(name: str, color: str, kind: str = "broadleaf", size: int = 512, seed: int = 1):
    """A twig with real-looking leaves on a clear background: the twig up the middle, leaves on short
    stalks alternating left / right (needles all along it for a conifer), each with a pointed tip, a
    pale midrib, side veins and one half a little darker (the leaf folds along its midrib)."""
    import numpy as np
    rng = random.Random(seed)
    base = np.array(_rgb(color)[:3], dtype=np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    v = yy                                                 # Blender row 0 = bottom = UV v 0
    img = np.zeros((size, size, 4), dtype=np.float32)
    px = 1.0 / size
    bend = rng.uniform(-0.04, 0.04)
    twig_x = lambda t: 0.5 + bend * np.sin(np.pi * t)       # noqa: E731
    bark = np.array((0.30, 0.22, 0.14), dtype=np.float32)

    def over(mask_a, col):
        a = mask_a[..., None]
        img[..., :3] = col * a + img[..., :3] * (1 - a)
        img[..., 3] = np.maximum(img[..., 3], mask_a)

    # the twig
    tw = 0.011 if kind != "needle" else 0.008
    d = np.abs(xx - twig_x(v))
    width = tw * (1.15 - 0.75 * v)
    over(np.clip((width - d) / px, 0, 1) * ((v > 0.0) & (v < TWIG_END.get(kind, 0.72))), bark)
    for t, side, length, ang, wscale in _twig_leaves(kind, rng):
        bx, by = float(twig_x(t)), t
        stalk = 0.0 if kind == "needle" else 0.035
        dx, dy = side * np.sin(ang), np.cos(ang)
        if kind == "willow":
            dy = -dy * 0.3 + 0.7 * dy                        # willow leaves lie close along the twig
        nrm = (dx * dx + dy * dy) ** 0.5
        dx, dy = dx / nrm, dy / nrm
        if stalk:                                          # the leaf stalk
            sx, sy = xx - bx, v - by
            along = np.clip(sx * dx + sy * dy, 0, stalk)
            dist = np.hypot(sx - along * dx, sy - along * dy)
            over(np.clip((0.004 - dist) / px + 0.5, 0, 1), bark * 1.2)
        ox, oy = bx + dx * stalk, by + dy * stalk
        rx, ry = xx - ox, v - oy
        sl = (rx * dx + ry * dy) / length                  # 0 base .. 1 tip
        tl = (-rx * dy + ry * dx) / length                 # across
        hw = _leaf_shape(sl, kind) * wscale
        inside = (sl >= 0) & (sl <= 1)
        edge = (hw - np.abs(tl)) * length / px             # pixels inside the edge
        a = np.clip(edge + 0.5, 0, 1) * inside
        if not a.any():
            continue
        tone = rng.uniform(0.82, 1.15)
        hue = np.array((rng.uniform(-0.03, 0.03), rng.uniform(-0.02, 0.04), 0.0), dtype=np.float32)
        light = 0.85 + 0.3 * np.clip(sl, 0, 1)             # the tip catches more light
        fold = np.where(tl * (side or 1) > 0, 0.86, 1.0)   # one half of the leaf a little darker
        col = np.clip(base[None, None, :] * (tone * light * fold)[..., None] + hue, 0, 1)
        if kind != "needle":
            rel = np.abs(tl) / np.maximum(hw, 1e-4)        # 0 midrib .. 1 edge
            midrib = np.clip(1.0 - np.abs(tl) * length / (1.6 * px), 0, 1) * (sl < 0.92)
            veins = np.clip(1.0 - np.abs(((sl - rel * 0.28) * 7.0) % 1.0 - 0.5) * 2 * 6.0, 0, 1) * (rel < 0.85) * (rel > 0.08)
            rim = np.clip(1.0 - (edge / 2.5), 0, 1) * 0.18  # the very edge a touch darker
            col = col * (1 - rim[..., None]) + (0.20 * midrib + 0.07 * veins)[..., None] * (1.0 - col) * 1.6
            col = np.clip(col, 0, 1)
        over(a, col)
    return _pack_rgba_image(f"{name}_LeafTwig", size, size, img.ravel(), colorspace="sRGB")


def _blossom_texture(name: str, color: str, size: int = 256, seed: int = 1):
    """A cluster of small five-petal flowers (paler toward the middle, a yellow eye) on a clear background."""
    import numpy as np
    rng = np.random.default_rng(seed)
    base = np.array(_rgb(color)[:3], dtype=np.float32)
    eye = np.array((0.95, 0.82, 0.35), dtype=np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    img = np.zeros((size, size, 4), dtype=np.float32)
    for _ in range(14):
        cx, cy = rng.uniform(0.18, 0.82, 2)
        rad = float(rng.uniform(0.11, 0.17))
        turn = float(rng.uniform(0, 6.28))
        dx, dy = xx - cx, yy - cy
        d = np.sqrt(dx * dx + dy * dy) / rad
        ang = np.arctan2(dy, dx) + turn
        petal = d < 0.55 + 0.45 * np.abs(np.cos(ang * 2.5))       # five rounded petals
        if not petal.any():
            continue
        shade = np.clip(1.1 - 0.3 * d, 0.75, 1.1)[..., None]
        col = np.clip(base * shade + (1 - base) * 0.1 * (1 - d[..., None]), 0, 1)
        col = np.where((d < 0.2)[..., None], eye, col)
        img[petal, :3] = col[petal]
        img[petal, 3] = 1.0
    return _pack_rgba_image(f"{name}_Blossom", size, size, img.ravel(), colorspace="sRGB")


def grow_tree(params: dict | None = None, seed: int = 1, name: str = "Tree") -> dict:
    p = clean(params)
    rng = random.Random(int(seed))
    _depth_cache.clear()
    pos, parent = colonize(p, rng)
    r = radii(pos, parent, p)
    h = p["height_m"]
    # ---- bark
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    tips = []
    for ch in chains(parent, r):
        pts = _smooth([pos[i] for i in ch])
        rs = [r[i] for i in ch]
        if len(pts) < 2:
            continue
        sides = 10 if rs[0] > h * 0.02 else 7 if rs[0] > h * 0.008 else 5 if rs[0] > h * 0.003 else 3
        _tube(bm, uv, pts, rs, sides)
        tips.append(ch[-1])
    hang = []
    if p["leaf_type"] == "willow" or p["crown_shape"] == "weeping":
        step = h / 40
        for i in tips:
            if pos[i].z < h * 0.35 or rng.random() > 0.45 + 0.35 * p["density"]:
                continue
            strand = _hanging(pos[i], rng, length=h * rng.uniform(0.15, 0.4), step=step)
            hang.append(strand)            # a hair-thin twig: only its leaves are drawn
    me = bpy.data.meshes.new(f"{name}_BarkMesh")
    bm.to_mesh(me)
    bm.free()
    bark = _make_bark_texture(name, bark_color=p["bark_color"], size=256)
    mat = bpy.data.materials.new(f"{name}_Bark")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bark
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    me.materials.append(mat)
    tree = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(tree)
    # ---- leaves: cards at the twig ends (and along a willow's hanging twigs)
    lb = bmesh.new()
    luv = lb.loops.layers.uv.new("UVMap")
    card = h * (0.03 + 0.05 * p["leaf_size"])
    per_tip = 1 + int(round(4 * p["density"]))
    keep = 0.5 + 0.5 * p["density"]
    spots: list[tuple[Vector, float]] = []
    kids = [0] * len(pos)
    for q in parent:
        if q >= 0:
            kids[q] += 1
    for i in range(len(pos)):
        # the outer twigs: tips and the nodes just behind them
        if (kids[i] == 0 and rng.random() < keep) or (kids[i] == 1 and r[i] < h * 0.003 and rng.random() < 0.25 * p["density"]):
            for _ in range(per_tip):
                spots.append((pos[i] + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.6, 1))) * card * 0.7, 1.0))
    for strand in hang:
        for v in strand[1:]:
            if rng.random() < 0.35 + 0.5 * p["density"]:
                spots.append((v, 0.5))
    tall = {"willow": 1.9, "needle": 1.0}.get(p["leaf_type"], 1.1)
    hanging_cards = p["leaf_type"] == "willow" or p["crown_shape"] == "weeping"
    for c, k in spots:
        w = card * k * rng.uniform(0.75, 1.25)
        ht = w * tall
        if hanging_cards and k < 1.0:
            rot = mathutils.Euler((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), rng.uniform(0, 6.28)), "XYZ").to_matrix()
            rot = rot @ mathutils.Euler((math.pi / 2, 0, 0), "XYZ").to_matrix()   # standing: hangs down
        else:
            rot = mathutils.Euler((rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0), rng.uniform(0, 6.28)), "XYZ").to_matrix()
        corners = [rot @ Vector(((uu - 0.5) * w, (vv - 0.5) * ht, 0.0)) + c for uu, vv in ((0, 0), (1, 0), (1, 1), (0, 1))]
        vs = [lb.verts.new(q) for q in corners]
        try:
            f = lb.faces.new(vs)
        except ValueError:
            continue
        f.material_index = rng.randrange(len(p["leaf_colors"]))
        for loop, (uu, vv) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[luv].uv = (uu, vv)
    blossoms = _add_blossoms(lb, luv, p, rng, [pos[i] for i in range(len(pos)) if kids[i] == 0], card)
    fruit = _add_fruit(lb, luv, p, rng, [pos[i] for i in range(len(pos)) if kids[i] == 0],
                       len(p["leaf_colors"]) + (1 if blossoms else 0))
    lme = bpy.data.meshes.new(f"{name}_FoliageMesh")
    lb.to_mesh(lme)
    lb.free()
    for k, col in enumerate(p["leaf_colors"]):
        img = _leaf_texture(f"{name}_{k}", col, p["leaf_type"], seed=int(seed) + k)
        lme.materials.append(_make_cutout_foliage_mat(f"{name}_Leaves_{k}", img, roughness=0.6, subsurface=0.3))
    if blossoms:
        img = _blossom_texture(name, p["flower_color"], seed=int(seed))
        lme.materials.append(_make_cutout_foliage_mat(f"{name}_Blossom", img, roughness=0.5, subsurface=0.4))
    if fruit:
        fm = bpy.data.materials.new(f"{name}_Fruit")
        fm.use_nodes = True
        fb = fm.node_tree.nodes["Principled BSDF"]
        lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in _rgb(p["fruit_color"])]
        fb.inputs["Base Color"].default_value = (*lin, 1.0)   # a hex colour is sRGB, the socket linear
        fb.inputs["Roughness"].default_value = 0.4
        lme.materials.append(fm)
    leaves = bpy.data.objects.new(f"{name}_Foliage", lme)
    leaves.parent = tree
    bpy.context.scene.collection.objects.link(leaves)
    zs = [v.co.z for v in me.vertices] + [v.co.z for v in lme.vertices]
    xs = [v.co.x for v in me.vertices] + [v.co.x for v in lme.vertices]
    return {"params": p, "seed": int(seed), "nodes": len(pos), "tips": len(tips), "hanging": len(hang),
            "cards": len(lme.polygons), "blossoms": blossoms, "fruit": fruit, "bark_faces": len(me.polygons),
            "height": round(max(zs) - min(zs), 3), "width": round(max(xs) - min(xs), 3)}


def export_tree(params: dict, seed: int, out: str, preview: str | None = None) -> dict:
    """A fresh scene with just the tree -> GLB (and a front preview render)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stats = grow_tree(params, seed)
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.data.objects:
        o.select_set(o.type == "MESH")
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_yup=True,
                              export_image_format="AUTO")
    if preview:
        _preview(preview, stats)
    return stats


def _preview(png: str, stats: dict) -> None:
    sc = bpy.context.scene
    h = stats["height"]
    cam = bpy.data.objects.new("PreviewCam", bpy.data.cameras.new("PreviewCam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(h, stats["width"]) * 1.15
    cam.location = (0, -h * 4, h / 2)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    cam.data.clip_end = h * 20
    sun = bpy.data.objects.new("PreviewSun", bpy.data.lights.new("PreviewSun", "SUN"))
    sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    sun.data.energy = 3.5
    world = bpy.data.worlds.new("PreviewWorld")
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.92, 0.92, 0.92, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.9
    sc.render.resolution_x = 640
    sc.render.resolution_y = 640
    sc.render.filepath = png
    bpy.ops.render.render(write_still=True)


def main() -> None:
    args = sys.argv[sys.argv.index("--") + 1:]
    with open(args[0], encoding="utf-8") as f:
        params = json.load(f)
    stats = export_tree(params, int(args[1]), args[2], args[3] if len(args) > 3 else None)
    stats.pop("params", None)
    print("TREE " + json.dumps(stats))


main()
