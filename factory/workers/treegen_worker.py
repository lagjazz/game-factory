"""Procedural Botanical Tree Generator Worker (TreeGen) for Game Factory.

Generates unique, lightweight, real-time wind-ready 3D trees via headless Blender 5.3:
  - 4-level recursive botanical branching (flared buttress roots -> gnarled trunk -> primary boughs -> limbs -> twigs)
  - Curved 3D botanical leaf-sprig cards with full UV [0..1] mapping for Masked RGBA foliage textures
  - SpeedTree-style spherical outward canopy normals for soft, luminous sunlit foliage shading
  - Baked Vertex Colors for zero-CPU GPU wind shaders across UE5 / Godot / Three.js:
      * R = Height sway weight (0 at roots, 1 at crown)
      * G = Leaf-edge flutter weight (0 on bark, 1 on outer leaf-card corners)
      * B = Per-sprig random phase offset (0..1)

Supports species presets: coastal_oak, nordic_pine, weeping_willow, ancient_banyan.
"""
from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path

from factory.config import PATHS

SPECIES_PRESETS: dict[str, dict] = {
    "towering_ancient_oak": {
        "height_m": 26.0,
        "trunk_radius": 1.48,
        "trunk_segs": 10,
        "trunk_gnarl": 0.62,
        "root_count": 8,
        "primary_boughs": 8,
        "secondary_per_bough": 4,
        "twigs_per_secondary": 3,
        "bough_spread_deg": 56.0,
        "leaf_card_size": 3.25,
        "cards_per_twig": 11,
        "cards_per_secondary": 6,
    },
    "coastal_oak": {
        "height_m": 15.0,
        "trunk_radius": 0.92,
        "trunk_segs": 8,
        "trunk_gnarl": 0.38,
        "root_count": 6,
        "primary_boughs": 6,
        "secondary_per_bough": 4,
        "twigs_per_secondary": 3,
        "bough_spread_deg": 52.0,
        "leaf_card_size": 2.35,
        "cards_per_twig": 9,
        "cards_per_secondary": 5,
    },
    "nordic_pine": {
        "height_m": 18.0,
        "trunk_radius": 0.55,
        "trunk_segs": 10,
        "trunk_gnarl": 0.14,
        "root_count": 5,
        "primary_boughs": 10,
        "secondary_per_bough": 3,
        "twigs_per_secondary": 2,
        "bough_spread_deg": 74.0,
        "leaf_card_size": 2.0,
        "cards_per_twig": 8,
        "cards_per_secondary": 4,
    },
    "weeping_willow": {
        "height_m": 14.0,
        "trunk_radius": 0.78,
        "trunk_segs": 8,
        "trunk_gnarl": 0.42,
        "root_count": 6,
        "primary_boughs": 7,
        "secondary_per_bough": 4,
        "twigs_per_secondary": 4,
        "bough_spread_deg": 62.0,
        "leaf_card_size": 2.6,
        "cards_per_twig": 10,
        "cards_per_secondary": 4,
    },
    "ancient_banyan": {
        "height_m": 16.5,
        "trunk_radius": 1.25,
        "trunk_segs": 8,
        "trunk_gnarl": 0.48,
        "root_count": 8,
        "primary_boughs": 7,
        "secondary_per_bough": 4,
        "twigs_per_secondary": 3,
        "bough_spread_deg": 60.0,
        "leaf_card_size": 2.5,
        "cards_per_twig": 10,
        "cards_per_secondary": 6,
    },
}

_BLENDER_TREEGEN_SCRIPT = r'''
import json
import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index("--") + 1:]
cfg = json.loads(argv[0])
dst_glb = cfg["dst_glb"]
seed = int(cfg["seed"])
p = cfg["preset"]
rng = random.Random(seed)

bpy.ops.wm.read_factory_settings(use_empty=True)

def make_mat(name, color, rough=0.80):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
    return m

m_bark = make_mat("OakBark", (0.26, 0.20, 0.14), rough=0.90)
m_leaf = make_mat("OakFoliage", (0.16, 0.30, 0.11), rough=0.68)

bm = bmesh.new()
uv_layer = bm.loops.layers.uv.verify()
col_layer = bm.loops.layers.color.verify()

H = float(p["height_m"])
R0 = float(p["trunk_radius"])
GNARL = float(p["trunk_gnarl"])

def ortho_basis(direction: Vector):
    d = direction.normalized()
    up = Vector((0, 0, 1)) if abs(d.z) < 0.92 else Vector((1, 0, 0))
    t1 = d.cross(up).normalized()
    t2 = d.cross(t1).normalized()
    return t1, t2

def add_tube(points, radii, segs=7, uv_v_start=0.0, uv_scale=0.55, phase=0.0):
    """Add a smooth tapered bark tube along a 3D polyline with cylindrical UVs and height-based wind vertex colors."""
    rings = []
    v_acc = uv_v_start
    for idx, (pt, rad) in enumerate(zip(points, radii)):
        if idx > 0:
            v_acc += (pt - points[idx - 1]).length
        if idx == 0:
            tangent = (points[1] - points[0]).normalized()
        elif idx == len(points) - 1:
            tangent = (points[-1] - points[-2]).normalized()
        else:
            tangent = (points[idx + 1] - points[idx - 1]).normalized()
        t1, t2 = ortho_basis(tangent)
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * (s / segs)
            offset = (t1 * math.cos(ang) + t2 * math.sin(ang)) * max(rad, 0.025)
            v = bm.verts.new(pt + offset)
            ring.append((v, s / segs, v_acc * uv_scale))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segs):
            s_next = (s + 1) % segs
            v00, u00, vv00 = r0[s]
            v01, u01, vv01 = r0[s_next]
            v11, u11, vv11 = r1[s_next]
            v10, u10, vv10 = r1[s]
            if s_next == 0:
                u01 = 1.0
                u11 = 1.0
            try:
                f = bm.faces.new((v00, v01, v11, v10))
            except ValueError:
                continue
            f.material_index = 0
            uvs = [(u00, vv00), (u01, vv01), (u11, vv11), (u10, vv10)]
            for l, uv in zip(f.loops, uvs):
                l[uv_layer].uv = uv
                h_w = max(0.0, min(1.0, l.vert.co.z / H)) ** 1.4
                # Bark: R = height sway, G = 0 (no leaf flutter), B = branch phase
                l[col_layer] = (h_w, 0.0, phase, 1.0)

# 1. Build Flared Buttress Roots anchored down to Z = -0.35m (never floats on slopes!)
n_roots = int(p["root_count"])
for i in range(n_roots):
    ang = (2.0 * math.pi * i / n_roots) + rng.uniform(-0.28, 0.28)
    dx, dy = math.cos(ang), math.sin(ang)
    rl = R0 * rng.uniform(2.2, 3.2)
    pts = [
        Vector((dx * R0 * 0.35, dy * R0 * 0.35, H * 0.13)),
        Vector((dx * rl * 0.45, dy * rl * 0.45, H * 0.045)),
        Vector((dx * rl * 0.85, dy * rl * 0.85, 0.05)),
        Vector((dx * rl * 1.15, dy * rl * 1.15, -0.45)),
    ]
    rads = [R0 * 0.52, R0 * 0.36, R0 * 0.22, R0 * 0.10]
    add_tube(pts, rads, segs=6, phase=0.0)

# 2. Build Gnarled Curving Main Trunk (up to ~46% of total tree height)
trunk_h = H * rng.uniform(0.42, 0.50)
n_tseg = int(p["trunk_segs"])
trunk_pts = [Vector((0.0, 0.0, -0.35))]
trunk_rads = [R0 * 1.38]
cur = Vector((0.0, 0.0, 0.0))
lean_x = rng.uniform(-GNARL * 0.8, GNARL * 0.8)
lean_y = rng.uniform(-GNARL * 0.8, GNARL * 0.8)
for i in range(1, n_tseg + 1):
    t = i / n_tseg
    z = t * trunk_h
    wiggle_x = math.sin(t * math.pi * 1.6 + seed) * GNARL * 0.9 + lean_x * t
    wiggle_y = math.cos(t * math.pi * 1.3 + seed * 1.7) * GNARL * 0.9 + lean_y * t
    cur = Vector((wiggle_x, wiggle_y, z))
    rad = R0 * (1.18 * (1.0 - t) ** 0.55 + 0.38 * t)
    trunk_pts.append(cur)
    trunk_rads.append(rad)
add_tube(trunk_pts, trunk_rads, segs=9, phase=0.1)
trunk_top = trunk_pts[-1]
trunk_top_r = trunk_rads[-1]

# Track foliage spawn anchors: list of (pos, dir_vec, scale_mult, phase)
leaf_anchors = []

# 3. Recursive Boughs -> Secondary Limbs -> Twigs
n_boughs = int(p["primary_boughs"])
spread_rad = math.radians(float(p["bough_spread_deg"]))
for b in range(n_boughs):
    b_phase = rng.uniform(0.0, 1.0)
    # Start 1-2 boughs slightly lower on the trunk for naturalistic asymmetric silhouette
    start_idx = n_tseg if b >= 2 else max(n_tseg - 2, 2)
    p0 = trunk_pts[start_idx].copy()
    r_start = trunk_rads[start_idx] * rng.uniform(0.55, 0.72)

    az = (2.0 * math.pi * b / n_boughs) + rng.uniform(-0.35, 0.35)
    elev = math.radians(90.0) - spread_rad * rng.uniform(0.65, 1.15)
    # Central crown leader climbs steeper
    if b == n_boughs - 1:
        elev = math.radians(rng.uniform(62.0, 78.0))
    b_len = H * rng.uniform(0.32, 0.44)
    b_dir = Vector((math.cos(az) * math.cos(elev), math.sin(az) * math.cos(elev), math.sin(elev))).normalized()

    b_pts = [p0]
    b_rads = [r_start]
    cp = p0.copy()
    cd = b_dir.copy()
    for s in range(1, 5):
        st = s / 4.0
        # Organic upward curve + slight gnarl
        cd = (cd + Vector((rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), rng.uniform(0.02, 0.14)))).normalized()
        cp = cp + cd * (b_len / 4.0)
        b_pts.append(cp.copy())
        b_rads.append(r_start * (1.0 - 0.68 * st))
    add_tube(b_pts, b_rads, segs=7, phase=b_phase)

    # Secondary limbs branching from each primary bough
    n_sec = int(p["secondary_per_bough"])
    for j in range(n_sec):
        frac = rng.uniform(0.45, 1.0)
        seg_i = min(3, int(frac * 3.99))
        sp0 = b_pts[seg_i].lerp(b_pts[seg_i + 1], (frac * 4.0) % 1.0)
        sr0 = b_rads[seg_i] * rng.uniform(0.48, 0.65)
        s_az = az + rng.uniform(-1.1, 1.1)
        s_el = elev + rng.uniform(-0.35, 0.45)
        s_dir = Vector((math.cos(s_az) * math.cos(s_el), math.sin(s_az) * math.cos(s_el), math.sin(s_el))).normalized()
        s_len = b_len * rng.uniform(0.42, 0.62)
        sp1 = sp0 + s_dir * (s_len * 0.5) + Vector((0, 0, rng.uniform(0.1, 0.4)))
        sp2 = sp1 + (s_dir + Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), 0.15))).normalized() * (s_len * 0.5)
        add_tube([sp0, sp1, sp2], [sr0, sr0 * 0.6, sr0 * 0.25], segs=5, phase=b_phase)

        for _ in range(int(p["cards_per_secondary"])):
            leaf_anchors.append((sp1.lerp(sp2, rng.uniform(0.2, 1.0)), s_dir, rng.uniform(0.85, 1.25), b_phase))

        # Tertiary twigs at outer canopy
        n_tw = int(p["twigs_per_secondary"])
        for k in range(n_tw):
            tp0 = sp1.lerp(sp2, rng.uniform(0.35, 1.0))
            t_dir = (s_dir + Vector((rng.uniform(-0.7, 0.7), rng.uniform(-0.7, 0.7), rng.uniform(-0.2, 0.6)))).normalized()
            tp1 = tp0 + t_dir * rng.uniform(1.1, 2.2)
            add_tube([tp0, tp1], [sr0 * 0.28, 0.035], segs=4, phase=b_phase)
            for _ in range(int(p["cards_per_twig"])):
                pos = tp0.lerp(tp1, rng.uniform(0.15, 1.0)) + Vector((rng.uniform(-0.9, 0.9), rng.uniform(-0.9, 0.9), rng.uniform(-0.5, 0.7)))
                leaf_anchors.append((pos, t_dir, rng.uniform(0.75, 1.30), rng.uniform(0.0, 1.0)))

# 4. Spawn Curved 3D Botanical Leaf-Sprig Cards (2x2 gently cupped quad so cards look volumetric from EVERY angle!)
card_base = float(p["leaf_card_size"])
canopy_center = Vector((0.0, 0.0, H * 0.64))

def add_curved_leaf_card(center: Vector, size: float, phase: float):
    # Random organic 3D orientation biased slightly outward from canopy center
    out_dir = (center - canopy_center)
    if out_dir.length < 0.1:
        out_dir = Vector((0, 0, 1))
    out_dir.normalize()
    rot = Euler((
        rng.uniform(-1.1, 1.1),
        rng.uniform(-1.1, 1.1),
        rng.uniform(0.0, 2.0 * math.pi),
    ), 'XYZ').to_matrix()

    hs = size * 0.5
    cup = size * 0.16  # Gentle 3D bowl curvature so card never reads as a flat paper plane!
    # 3x3 grid -> 4 quads per sprig (curved leaf bough)
    grid_v = []
    for iy in range(3):
        v_coord = iy * 0.5
        ly = (v_coord - 0.5) * size
        row = []
        for ix in range(3):
            u_coord = ix * 0.5
            lx = (u_coord - 0.5) * size
            # Bowl droop at corners
            d2 = (u_coord - 0.5) ** 2 + (v_coord - 0.5) ** 2
            lz = -cup * d2 * 2.4
            world_p = center + rot @ Vector((lx, ly, lz))
            v = bm.verts.new(world_p)
            # Flutter weight: 0.35 at center stem, 1.0 at outer leaf tips!
            flutter = min(1.0, 0.35 + math.sqrt(d2) * 1.15)
            row.append((v, u_coord, v_coord, flutter))
        grid_v.append(row)

    for iy in range(2):
        for ix in range(2):
            v00, u00, w00, fl00 = grid_v[iy][ix]
            v10, u10, w10, fl10 = grid_v[iy][ix + 1]
            v11, u11, w11, fl11 = grid_v[iy + 1][ix + 1]
            v01, u01, w01, fl01 = grid_v[iy + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.material_index = 1
            for l, (u, w, fl) in zip(f.loops, [(u00, w00, fl00), (u10, w10, fl10), (u11, w11, fl11), (u01, w01, fl01)]):
                l[uv_layer].uv = (u, w)
                h_w = max(0.0, min(1.0, l.vert.co.z / H)) ** 1.25
                l[col_layer] = (h_w, fl, phase, 1.0)

for pos, _dir, smult, ph in leaf_anchors:
    add_curved_leaf_card(pos, card_base * smult, ph)

bm.normal_update()
me = bpy.data.meshes.new(os.path.splitext(os.path.basename(dst_glb))[0])
bm.to_mesh(me)
bm.free()

for poly in me.polygons:
    poly.use_smooth = True

# Apply SpeedTree-style spherical outward canopy normals on leaf cards so sunlight wraps softly across the crown!
custom_normals = []
for poly in me.polygons:
    for loop_idx in poly.loop_indices:
        v = me.vertices[me.loops[loop_idx].vertex_index]
        if poly.material_index == 1:
            n_out = (v.co - canopy_center)
            if n_out.length > 1e-4:
                n_out.normalize()
            else:
                n_out = Vector((0, 0, 1))
            # Blend 75% spherical outward normal + 25% upward sky bias for luminous AAA foliage shading
            n_final = (n_out * 0.75 + Vector((0, 0, 0.25))).normalized()
            custom_normals.append(n_final)
        else:
            custom_normals.append(v.normal)
me.normals_split_custom_set(custom_normals)

obj = bpy.data.objects.new(me.name, me)
bpy.context.collection.objects.link(obj)
obj.data.materials.append(m_bark)
obj.data.materials.append(m_leaf)

bpy.ops.object.select_all(action="DESELECT")
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
os.makedirs(os.path.dirname(dst_glb), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=dst_glb,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_normals=True,
    export_attributes=True,
)
print(f"TREEGEN_EXPORTED {os.path.basename(dst_glb)}: {len(me.vertices)} verts, {len(me.polygons)} faces, {len(leaf_anchors)} leaf_cards (seed={seed})")
'''


def generate_procedural_tree(
    dst_glb: Path | str,
    species: str = "coastal_oak",
    seed: int = 42,
    height_m: float | None = None,
) -> dict:
    """Generate a unique wind-ready procedural botanical tree GLB via Blender 5.3."""
    dst_path = Path(dst_glb)
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    preset = dict(SPECIES_PRESETS.get(species, SPECIES_PRESETS["coastal_oak"]))
    if height_m is not None:
        preset["height_m"] = float(height_m)

    cfg = {"dst_glb": str(dst_path), "seed": int(seed), "preset": preset}
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as tf:
        tf.write(_BLENDER_TREEGEN_SCRIPT)
        script_path = tf.name

    try:
        cmd = [
            str(PATHS.blender_bin),
            "--background",
            "--python",
            script_path,
            "--",
            json.dumps(cfg),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=True, timeout=120)
        summary_line = ""
        for line in proc.stdout.splitlines():
            if "TREEGEN_EXPORTED" in line:
                summary_line = line.strip()
        return {
            "output": str(dst_path),
            "species": species,
            "seed": seed,
            "height_m": preset["height_m"],
            "summary": summary_line,
            "size_bytes": dst_path.stat().st_size if dst_path.exists() else 0,
        }
    finally:
        Path(script_path).unlink(missing_ok=True)


_BLENDER_PLANTGEN_SCRIPT = r'''
import json, math, os, random, sys, bpy, bmesh
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:]
cfg = json.loads(argv[0])
dst_glb = cfg["dst_glb"]
plant_type = cfg["plant_type"]
seed = int(cfg["seed"])
scale_m = float(cfg["scale_m"])
rng = random.Random(seed)

bpy.ops.wm.read_factory_settings(use_empty=True)

def make_mat(name, color, rough=0.75):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
    return m

bm = bmesh.new()
uv_layer = bm.loops.layers.uv.verify()
col_layer = bm.loops.layers.color.verify()

def add_curved_card(center, rot_mat, w, h, mat_idx, h_max, phase, anchor_bottom=False):
    grid = []
    for iy in range(3):
        vc = iy * 0.5
        ly = vc * h if anchor_bottom else (vc - 0.5) * h
        row = []
        for ix in range(3):
            uc = ix * 0.5
            lx = (uc - 0.5) * w
            # Gentle 3D arch/cup curvature
            lz = -0.18 * h * (vc ** 1.7) if anchor_bottom else -0.15 * w * ((uc - 0.5) ** 2 + (vc - 0.5) ** 2) * 2.2
            wp = center + rot_mat @ Vector((lx, lz, ly)) if anchor_bottom else center + rot_mat @ Vector((lx, ly, lz))
            v = bm.verts.new(wp)
            fl = vc ** 1.3 if anchor_bottom else min(1.0, 0.35 + math.hypot(uc - 0.5, vc - 0.5) * 1.2)
            row.append((v, uc, vc, fl))
        grid.append(row)
    for iy in range(2):
        for ix in range(2):
            v00, u00, w00, f00 = grid[iy][ix]
            v10, u10, w10, f10 = grid[iy][ix + 1]
            v11, u11, w11, f11 = grid[iy + 1][ix + 1]
            v01, u01, w01, f01 = grid[iy + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.material_index = mat_idx
            for l, (u, v_uv, fl) in zip(f.loops, [(u00, w00, f00), (u10, w10, f10), (u11, w11, f11), (u01, w01, f01)]):
                l[uv_layer].uv = (u, v_uv)
                hw = max(0.0, min(1.0, (l.vert.co.z + 0.1) / max(h_max, 0.2)))
                l[col_layer] = (hw, fl, phase, 1.0)

mats = []
canopy_center = Vector((0.0, 0.0, scale_m * 0.45))

if plant_type == "coastal_bush":
    mats = [make_mat("BushFoliage", (0.14, 0.28, 0.10), 0.68)]
    n_cards = 52
    for i in range(n_cards):
        ang = rng.uniform(0, 2 * math.pi)
        rad = rng.uniform(0.0, scale_m * 0.58)
        z = rng.uniform(0.22, scale_m * 0.78)
        pos = Vector((math.cos(ang) * rad, math.sin(ang) * rad, z))
        rot = Euler((rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0), rng.uniform(0, 6.28)), 'XYZ').to_matrix()
        sz = scale_m * rng.uniform(0.45, 0.72)
        add_curved_card(pos, rot, sz, sz, 0, scale_m, rng.uniform(0, 1), anchor_bottom=False)

elif plant_type == "coastal_grass_tuft":
    mats = [make_mat("GrassFoliage", (0.18, 0.32, 0.10), 0.62)]
    canopy_center = Vector((0.0, 0.0, 0.0))
    n_blades = 18
    for i in range(n_blades):
        ang = (2.0 * math.pi * i / n_blades) + rng.uniform(-0.25, 0.25)
        dist = rng.uniform(0.0, scale_m * 0.45)
        pos = Vector((math.cos(ang) * dist, math.sin(ang) * dist, -0.08))
        rot = Euler((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), ang), 'XYZ').to_matrix()
        bw = scale_m * rng.uniform(0.75, 1.25)
        bh = scale_m * rng.uniform(0.78, 1.18)
        add_curved_card(pos, rot, bw, bh, 0, scale_m, rng.uniform(0, 1), anchor_bottom=True)

elif plant_type == "castle_ivy":
    mats = [make_mat("BushFoliage", (0.12, 0.26, 0.09), 0.66)]
    canopy_center = Vector((0.0, 0.0, 0.0))
    # Cascading drapery hanging down from Z=0 to Z=-scale_m along a wall face (Y=0)
    for v_strand in range(6):
        sx = (v_strand - 2.5) * (scale_m * 0.18) + rng.uniform(-0.2, 0.2)
        strand_len = scale_m * rng.uniform(0.65, 1.05)
        for k in range(9):
            t = k / 8.0
            px = sx + math.sin(t * 4.5 + v_strand) * 0.35
            py = rng.uniform(-0.22, 0.22)
            pz = -t * strand_len
            rot = Euler((rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), rng.uniform(0, 6.28)), 'XYZ').to_matrix()
            sz = scale_m * rng.uniform(0.18, 0.28)
            add_curved_card(Vector((px, py, pz)), rot, sz, sz, 0, scale_m, rng.uniform(0, 1), anchor_bottom=False)

bm.normal_update()
me = bpy.data.meshes.new(os.path.splitext(os.path.basename(dst_glb))[0])
bm.to_mesh(me)
bm.free()
for poly in me.polygons:
    poly.use_smooth = True

# Smooth outward/upward botanical normals so foliage glows softly under sunlight!
custom_normals = []
for poly in me.polygons:
    for loop_idx in poly.loop_indices:
        v = me.vertices[me.loops[loop_idx].vertex_index]
        n_out = (v.co - canopy_center)
        n_out = n_out.normalized() if n_out.length > 1e-4 else Vector((0, 0, 1))
        n_final = (n_out * 0.55 + Vector((0, 0, 0.45))).normalized()
        custom_normals.append(n_final)
me.normals_split_custom_set(custom_normals)

obj = bpy.data.objects.new(me.name, me)
bpy.context.collection.objects.link(obj)
for m in mats:
    obj.data.materials.append(m)

bpy.ops.object.select_all(action="DESELECT")
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
os.makedirs(os.path.dirname(dst_glb), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=dst_glb, export_format="GLB", use_selection=True,
    export_yup=True, export_normals=True, export_attributes=True,
)
print(f"PLANTGEN_EXPORTED {os.path.basename(dst_glb)} ({plant_type}): {len(me.polygons)} faces (seed={seed})")
'''


def generate_procedural_plant(
    dst_glb: Path | str,
    plant_type: str = "coastal_bush",
    seed: int = 42,
    scale_m: float = 2.6,
) -> dict:
    """Generate a wind-ready procedural bush, grass/fern clump, or cascading ivy GLB via Blender 5.3."""
    dst_path = Path(dst_glb)
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    cfg = {"dst_glb": str(dst_path), "plant_type": plant_type, "seed": int(seed), "scale_m": float(scale_m)}
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as tf:
        tf.write(_BLENDER_PLANTGEN_SCRIPT)
        sp = tf.name
    try:
        proc = subprocess.run(
            [str(PATHS.blender_bin), "--background", "--python", sp, "--", json.dumps(cfg)],
            capture_output=True, text=True, check=True, timeout=90,
        )
        summary = next((l.strip() for l in proc.stdout.splitlines() if "PLANTGEN_EXPORTED" in l), "")
        return {"output": str(dst_path), "plant_type": plant_type, "seed": seed, "summary": summary}
    finally:
        Path(sp).unlink(missing_ok=True)
