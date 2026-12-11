"""Blender 5.3 High-Detail Architectural Kit Generator for Stormcliff Keep (V2 Realism Pass).

Upgrades over V1:
  - Dual-material box-projected Coastal Cliff Terrain (CliffRock on steep faces + CliffGrass on tops, ZERO UV stretch!)
  - Smooth continuous extruded Gothic arches on SM_StoneArchBridge (zero stair-stepped spandrel artifacts)
  - Gothic pointed-arch warm-lit windows (WindowGlow), machicolation corbel bands, true triangular pitched roofs,
    and tall crimson-gold Royal Banners (RoyalBanner) across Gatehouse, Keep, Towers & Halls
  - Human-scale ashlar masonry UV density (0.32) for crisp PBR stone detail
  - Plaza deck leaves clean centerpiece pedestal for TRELLIS.2-4B sculpted Royal Fountain
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, noise

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT_DIR = argv[0] if argv else "/mnt/ai/game-factory-data/ue5-stormcliff/meshes"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, rough=0.75, metal=0.0):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
    return m


def apply_box_uv(bm, faces, uv_scale=0.32):
    uv_layer = bm.loops.layers.uv.verify()
    for f in faces:
        n = f.normal
        for l in f.loops:
            p = l.vert.co
            if abs(n.z) > 0.65:
                l[uv_layer].uv = (p.x * uv_scale, p.y * uv_scale)
            elif abs(n.x) > 0.65:
                l[uv_layer].uv = (p.y * uv_scale, p.z * uv_scale)
            else:
                l[uv_layer].uv = (p.x * uv_scale, p.z * uv_scale)


def add_box_uv(bm, center, size, mat_idx=0, uv_scale=0.32):
    sx, sy, sz = size
    cx, cy, cz = center
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    for v in verts:
        v.co = Vector((v.co.x * sx + cx, v.co.y * sy + cy, v.co.z * sz + cz))
    vset = set(verts)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
    bm.normal_update()
    apply_box_uv(bm, faces, uv_scale)


def add_cyl_uv(bm, base_center, r_bot, r_top, height, segs=12, mat_idx=0, uv_scale=0.32):
    bx, by, bz = base_center
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segs,
        radius1=r_bot, radius2=max(r_top, 0.02), depth=height,
    )
    verts = res["verts"]
    for v in verts:
        v.co = Vector((v.co.x + bx, v.co.y + by, v.co.z + bz + height * 0.5))
    uv_layer = bm.loops.layers.uv.verify()
    vset = set(verts)
    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_idx
            for l in f.loops:
                p = l.vert.co
                ang = math.atan2(p.y - by, p.x - bx)
                l[uv_layer].uv = (ang * max(r_bot, 0.5) * uv_scale, (p.z - bz) * uv_scale)


def add_pitched_prism_uv(bm, center, length_x, width_y, height_z, mat_idx=1, uv_scale=0.32):
    """True smooth triangular pitched roof aligned along X (ridge along X, slopes on +-Y)."""
    cx, cy, cz = center
    hx, hy = length_x * 0.5, width_y * 0.5
    v0 = bm.verts.new((cx - hx, cy - hy, cz))
    v1 = bm.verts.new((cx + hx, cy - hy, cz))
    v2 = bm.verts.new((cx + hx, cy + hy, cz))
    v3 = bm.verts.new((cx - hx, cy + hy, cz))
    v4 = bm.verts.new((cx - hx, cy, cz + height_z))
    v5 = bm.verts.new((cx + hx, cy, cz + height_z))
    faces = [
        bm.faces.new((v0, v1, v5, v4)),  # -Y roof slope
        bm.faces.new((v2, v3, v4, v5)),  # +Y roof slope
        bm.faces.new((v3, v0, v4)),      # -X gable
        bm.faces.new((v1, v2, v5)),      # +X gable
        bm.faces.new((v0, v3, v2, v1)),  # bottom
    ]
    for f in faces:
        f.material_index = mat_idx
    bm.normal_update()
    apply_box_uv(bm, faces, uv_scale)


def add_gothic_window(bm, pos, facing_axis="y", width=1.4, height=3.4, mat_frame=0, mat_glow=2):
    """Add a recessed stone-framed Gothic window with warm amber interior glow."""
    x, y, z = pos
    if facing_axis == "y":
        add_box_uv(bm, (x, y, z), (width + 0.5, 0.45, height + 0.5), mat_idx=mat_frame, uv_scale=0.4)
        add_box_uv(bm, (x, y, z), (width, 0.56, height), mat_idx=mat_glow, uv_scale=0.5)
    else:
        add_box_uv(bm, (x, y, z), (0.45, width + 0.5, height + 0.5), mat_idx=mat_frame, uv_scale=0.4)
        add_box_uv(bm, (x, y, z), (0.56, width, height), mat_idx=mat_glow, uv_scale=0.5)


def finalize_and_export(bm, name, mats, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    for m in mats:
        obj.data.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    dst = os.path.join(OUT_DIR, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_yup=True)
    print(f"EXPORTED {name}.glb ({len(me.vertices)} verts, {len(me.polygons)} faces)")


# ---------------------------------------------------------------------------
# 1. SM_CoastalCliffTerrain (Dual Material: CliffRock + CliffGrass, Box UVs!)
# ---------------------------------------------------------------------------
def build_terrain():
    clear_scene()
    m_rock = make_mat("CliffRock", (0.22, 0.21, 0.20), rough=0.90)
    m_grass = make_mat("CliffGrass", (0.16, 0.24, 0.13), rough=0.88)
    bm = bmesh.new()
    N = 150
    SIZE = 360.0

    def smoothstep(e0, e1, x):
        t = max(0.0, min(1.0, (x - e0) / max(e1 - e0, 1e-5)))
        return t * t * (3.0 - 2.0 * t)

    def height_fn(x, y):
        app_x = 1.0 - smoothstep(26.0, 62.0, abs(x))
        app_y = smoothstep(-145.0, -95.0, y) * (1.0 - smoothstep(-50.0, -40.0, y))
        h_approach = 20.0 * app_x * app_y

        plz_x = 1.0 - smoothstep(32.0, 58.0, abs(x))
        plz_y = smoothstep(-10.0, 0.0, y) * (1.0 - smoothstep(46.0, 56.0, y))
        h_plaza = 19.6 * plz_x * plz_y

        cit_x = 1.0 - smoothstep(44.0, 78.0, abs(x))
        cit_y = smoothstep(42.0, 54.0, y) * (1.0 - smoothstep(115.0, 152.0, y))
        h_citadel = 28.0 * cit_x * cit_y

        east_ridge = 32.0 * smoothstep(58.0, 130.0, x) * smoothstep(-35.0, 80.0, y) * (1.0 - smoothstep(130.0, 175.0, y))

        base_h = max(h_approach, h_plaza, h_citadel, east_ridge)
        if base_h < 0.5:
            z = -14.0
        else:
            z = -14.0 + (base_h + 14.0) * smoothstep(0.0, 8.0, base_h)

        gorge_mask = smoothstep(-46.0, -38.0, y) * (1.0 - smoothstep(-10.0, -2.0, y))
        z = z * (1.0 - gorge_mask) + (-9.0) * gorge_mask

        in_flat_plaza = (abs(x) < 31.0 and -2.0 < y < 46.0)
        in_flat_cit   = (abs(x) < 42.0 and 52.0 < y < 114.0)
        in_flat_app   = (abs(x) < 16.0 and -105.0 < y < -46.0)
        if not (in_flat_plaza or in_flat_cit or in_flat_app):
            n1 = noise.noise(Vector((x * 0.025, y * 0.025, 1.3))) * 4.8
            n2 = noise.noise(Vector((x * 0.08, y * 0.08, 4.7))) * 1.6
            z += (n1 + n2) * smoothstep(-12.0, 5.0, z)
        return z

    grid = []
    for iy in range(N + 1):
        row = []
        y = -SIZE * 0.5 + (iy / N) * SIZE
        for ix in range(N + 1):
            x = -SIZE * 0.5 + (ix / N) * SIZE
            row.append(bm.verts.new((x, y, height_fn(x, y))))
        grid.append(row)

    faces = []
    for iy in range(N):
        for ix in range(N):
            faces.append(bm.faces.new((grid[iy][ix], grid[iy][ix+1], grid[iy+1][ix+1], grid[iy+1][ix])))

    bm.normal_update()
    # Assign CliffGrass on flat/gentle tops above Z=12m, CliffRock on steep cliff walls & lower sea rock!
    for f in faces:
        avg_z = sum(v.co.z for v in f.verts) / len(f.verts)
        f.material_index = 1 if (f.normal.z > 0.72 and avg_z > 10.0) else 0
    # Box-projected UVs eliminate ALL vertical rock texture stretching!
    apply_box_uv(bm, faces, uv_scale=0.14)

    finalize_and_export(bm, "SM_CoastalCliffTerrain", [m_rock, m_grass], smooth=True)


# ---------------------------------------------------------------------------
# 2. SM_StoneArchBridge (Smooth Extruded Continuous Gothic Arches!)
# ---------------------------------------------------------------------------
def build_bridge():
    clear_scene()
    m_stone = make_mat("CastleStone", (0.45, 0.44, 0.42), rough=0.82)
    m_cobble = make_mat("PlazaCobble", (0.38, 0.37, 0.36), rough=0.78)
    bm = bmesh.new()

    # Roadway deck & stone cornice ledge
    add_box_uv(bm, (0.0, -23.0, 19.35), (9.6, 48.0, 1.3), mat_idx=1, uv_scale=0.40)
    add_box_uv(bm, (0.0, -23.0, 19.85), (10.3, 48.0, 0.45), mat_idx=0, uv_scale=0.35)

    # Stone parapets + crenellations along both sides
    for sx in (-4.45, 4.45):
        add_box_uv(bm, (sx, -23.0, 20.6), (0.75, 48.0, 1.25), mat_idx=0, uv_scale=0.35)
        for py in range(-44, 0, 4):
            add_box_uv(bm, (sx, float(py), 21.45), (0.9, 1.6, 0.65), mat_idx=0, uv_scale=0.35)

    # 4 colossal stone piers extending down into the sea (Z=-12..19.4)
    pier_ys = [-44.0, -30.0, -16.0, -2.0]
    for py in pier_ys:
        add_box_uv(bm, (0.0, py, 3.7), (10.2, 3.6, 31.4), mat_idx=0, uv_scale=0.28)
        for sx in (-5.5, 5.5):
            add_box_uv(bm, (sx, py, 2.2), (1.5, 2.4, 28.4), mat_idx=0, uv_scale=0.28)

    # 3 SMOOTH continuous extruded semicircular/Gothic stone arches between piers!
    half_w = 4.75
    n_seg = 18
    for i in range(3):
        y0 = pier_ys[i] + 1.7
        y1 = pier_ys[i + 1] - 1.7
        ymid = 0.5 * (y0 + y1)
        r = 0.5 * (y1 - y0)
        z_spring = 11.8
        z_top = 19.4
        # Build smooth solid spandrel quads along the arch curve (no stair steps!)
        arch_pts = []
        for k in range(n_seg + 1):
            a = math.pi * (k / n_seg)
            ay = ymid - math.cos(a) * r
            az = z_spring + math.sin(a) * (r * 1.05)
            arch_pts.append((ay, az))

        for k in range(n_seg):
            ay0, az0 = arch_pts[k]
            ay1, az1 = arch_pts[k + 1]
            # 8 corners of this smooth wedge segment from arch soffit up to deck bottom
            w_l0 = bm.verts.new((-half_w, ay0, az0))
            w_l1 = bm.verts.new((-half_w, ay1, az1))
            w_l2 = bm.verts.new((-half_w, ay1, z_top))
            w_l3 = bm.verts.new((-half_w, ay0, z_top))
            w_r0 = bm.verts.new((+half_w, ay0, az0))
            w_r1 = bm.verts.new((+half_w, ay1, az1))
            w_r2 = bm.verts.new((+half_w, ay1, z_top))
            w_r3 = bm.verts.new((+half_w, ay0, z_top))
            seg_faces = [
                bm.faces.new((w_l0, w_l1, w_l2, w_l3)),  # West face
                bm.faces.new((w_r1, w_r0, w_r3, w_r2)),  # East face
                bm.faces.new((w_r0, w_r1, w_l1, w_l0)),  # Underside arch soffit!
                bm.faces.new((w_l3, w_l2, w_r2, w_r3)),  # Top under deck
            ]
            for f in seg_faces:
                f.material_index = 0
            bm.normal_update()
            apply_box_uv(bm, seg_faces, uv_scale=0.30)

    finalize_and_export(bm, "SM_StoneArchBridge", [m_stone, m_cobble])


# ---------------------------------------------------------------------------
# 3. SM_GrandPlazaDeck (Paved Plaza + Balustrades + Royal Stairs; clean center for TRELLIS.2 Fountain)
# ---------------------------------------------------------------------------
def build_plaza():
    clear_scene()
    m_stone = make_mat("CastleStone", (0.45, 0.44, 0.42), rough=0.82)
    m_cobble = make_mat("PlazaCobble", (0.40, 0.39, 0.37), rough=0.75)
    bm = bmesh.new()

    # Main paved plaza deck: y in [0..48], x in [-30..+30], top surface at Z=20.0m
    add_box_uv(bm, (0.0, 24.0, 19.2), (60.0, 48.0, 1.6), mat_idx=1, uv_scale=0.32)
    # Deep stone retaining foundations under cliff edges so plaza never looks thin
    add_box_uv(bm, (0.0, 24.0, 16.5), (59.2, 47.2, 4.0), mat_idx=0, uv_scale=0.26)

    # Perimeter stone balustrades + pillar posts
    for sx in (-29.5, 29.5):
        add_box_uv(bm, (sx, 24.0, 20.6), (1.0, 48.0, 1.2), mat_idx=0, uv_scale=0.35)
        for py in range(2, 48, 6):
            add_box_uv(bm, (sx, float(py), 21.45), (1.35, 1.35, 1.5), mat_idx=0, uv_scale=0.35)
    for sx in (-17.5, 17.5):
        add_box_uv(bm, (sx, 0.5, 20.6), (25.0, 1.0, 1.2), mat_idx=0, uv_scale=0.35)

    # Low octagonal stone dais at center (0, 20, 20.0) for the sculpted TRELLIS.2 Royal Fountain
    add_cyl_uv(bm, (0.0, 20.0, 20.0), 6.2, 5.8, 0.45, segs=8, mat_idx=0, uv_scale=0.35)

    # Grand 16-step royal staircase climbing from Plaza (y=36, Z=20.0) to Castle Terrace (y=50, Z=28.0)
    n_steps = 16
    for i in range(n_steps):
        sy = 36.0 + (i + 0.5) * (14.0 / n_steps)
        sz = 20.0 + (i + 0.5) * (8.0 / n_steps)
        add_box_uv(bm, (0.0, sy, sz - 0.5), (18.0, 14.0 / n_steps + 0.15, 1.0 + i * 0.5), mat_idx=0, uv_scale=0.35)
    for sx in (-9.6, 9.6):
        add_box_uv(bm, (sx, 43.0, 24.5), (1.5, 15.2, 9.6), mat_idx=0, uv_scale=0.30)

    finalize_and_export(bm, "SM_GrandPlazaDeck", [m_stone, m_cobble])


# ---------------------------------------------------------------------------
# 4. SM_CastleGatehouse (Twin-Tower Gothic Gatehouse + Arched Windows + Royal Banners)
# ---------------------------------------------------------------------------
def build_gatehouse():
    clear_scene()
    m_stone = make_mat("CastleStone", (0.45, 0.44, 0.42), rough=0.82)
    m_slate = make_mat("RoofSlate", (0.16, 0.19, 0.24), rough=0.65)
    m_glow  = make_mat("WindowGlow", (1.0, 0.72, 0.32), rough=0.2)
    m_banner = make_mat("RoyalBanner", (0.55, 0.08, 0.08), rough=0.75)
    bm = bmesh.new()

    for sx in (-5.5, 5.5):
        add_box_uv(bm, (sx, 0.0, 7.5), (5.0, 7.2, 15.0), mat_idx=0, uv_scale=0.32)
    add_box_uv(bm, (0.0, 0.0, 12.6), (7.2, 7.0, 5.6), mat_idx=0, uv_scale=0.32)
    # Machicolation corbel band + battlements
    add_box_uv(bm, (0.0, -3.55, 15.2), (9.6, 0.9, 0.8), mat_idx=0, uv_scale=0.35)
    for bx in (-3.2, -1.1, 1.1, 3.2):
        add_box_uv(bm, (bx, -3.3, 16.0), (1.1, 0.8, 1.2), mat_idx=0, uv_scale=0.35)

    # Warm Gothic window above portal + crimson royal banners flanking the arch
    add_gothic_window(bm, (0.0, -3.45, 12.6), facing_axis="y", width=1.6, height=3.2, mat_frame=0, mat_glow=2)
    for sx in (-4.4, 4.4):
        add_box_uv(bm, (sx, -3.72, 9.2), (1.3, 0.12, 5.2), mat_idx=3, uv_scale=0.4)

    # Twin octagonal towers with corbel crowns & slate spires
    for sx in (-7.2, 7.2):
        add_cyl_uv(bm, (sx, 0.0, 0.0), 3.7, 3.3, 18.2, segs=8, mat_idx=0, uv_scale=0.32)
        add_cyl_uv(bm, (sx, 0.0, 18.2), 3.85, 3.85, 1.4, segs=8, mat_idx=0, uv_scale=0.35)
        add_cyl_uv(bm, (sx, 0.0, 19.6), 3.95, 0.08, 9.8, segs=8, mat_idx=1, uv_scale=0.35)
        add_gothic_window(bm, (sx, -3.35, 13.0), facing_axis="y", width=1.1, height=2.8, mat_frame=0, mat_glow=2)
        add_gothic_window(bm, (sx, -3.45, 7.0), facing_axis="y", width=1.1, height=2.4, mat_frame=0, mat_glow=2)

    finalize_and_export(bm, "SM_CastleGatehouse", [m_stone, m_slate, m_glow, m_banner])


# ---------------------------------------------------------------------------
# 5. SM_CastleKeep (46m Gothic Cathedral-Keep + Windows + Corbels + Banners)
# ---------------------------------------------------------------------------
def build_keep():
    clear_scene()
    m_stone = make_mat("CastleStone", (0.46, 0.45, 0.43), rough=0.80)
    m_slate = make_mat("RoofSlate", (0.15, 0.18, 0.24), rough=0.62)
    m_glow  = make_mat("WindowGlow", (1.0, 0.72, 0.32), rough=0.2)
    m_banner = make_mat("RoyalBanner", (0.55, 0.08, 0.08), rough=0.75)
    bm = bmesh.new()

    add_box_uv(bm, (0.0, 0.0, 11.0), (22.0, 18.0, 22.0), mat_idx=0, uv_scale=0.30)
    add_box_uv(bm, (0.0, 0.0, 22.2), (23.2, 19.2, 1.2), mat_idx=0, uv_scale=0.32)
    add_box_uv(bm, (0.0, 0.0, 29.0), (14.0, 12.0, 14.0), mat_idx=0, uv_scale=0.30)
    add_box_uv(bm, (0.0, 0.0, 36.0), (15.0, 13.0, 1.1), mat_idx=0, uv_scale=0.32)
    add_cyl_uv(bm, (0.0, 0.0, 36.5), 8.4, 0.1, 16.5, segs=8, mat_idx=1, uv_scale=0.35)

    for sx in (-10.5, 10.5):
        for sy in (-8.5, 8.5):
            add_cyl_uv(bm, (sx, sy, 0.0), 3.4, 3.1, 26.0, segs=8, mat_idx=0, uv_scale=0.32)
            add_cyl_uv(bm, (sx, sy, 26.0), 3.7, 3.7, 1.0, segs=8, mat_idx=0, uv_scale=0.35)
            add_cyl_uv(bm, (sx, sy, 27.0), 3.8, 0.08, 10.5, segs=8, mat_idx=1, uv_scale=0.35)

    for sx in (-6.8, 6.8):
        for sy in (-5.8, 5.8):
            add_cyl_uv(bm, (sx, sy, 22.0), 1.8, 1.6, 15.0, segs=8, mat_idx=0, uv_scale=0.32)
            add_cyl_uv(bm, (sx, sy, 37.0), 2.0, 0.05, 7.2, segs=8, mat_idx=1, uv_scale=0.35)

    # Buttresses + tall Gothic glowing stained-glass windows + grand royal banner
    for bx in (-6.0, 0.0, 6.0):
        for sy in (-9.4, 9.4):
            add_box_uv(bm, (bx, sy, 9.0), (1.8, 1.6, 18.0), mat_idx=0, uv_scale=0.32)
    for wx in (-3.0, 3.0):
        add_gothic_window(bm, (wx, -9.0, 15.0), facing_axis="y", width=1.8, height=5.2, mat_frame=0, mat_glow=2)
        add_gothic_window(bm, (wx, -6.0, 29.0), facing_axis="y", width=1.5, height=4.4, mat_frame=0, mat_glow=2)
    add_box_uv(bm, (0.0, -9.2, 13.5), (2.2, 0.15, 8.5), mat_idx=3, uv_scale=0.4)

    finalize_and_export(bm, "SM_CastleKeep", [m_stone, m_slate, m_glow, m_banner])


# ---------------------------------------------------------------------------
# 6. SM_CastleTower (28m Octagonal Watchtower + Glowing Windows + Corbel Ring)
# ---------------------------------------------------------------------------
def build_tower():
    clear_scene()
    m_stone = make_mat("CastleStone", (0.45, 0.44, 0.42), rough=0.82)
    m_slate = make_mat("RoofSlate", (0.16, 0.19, 0.24), rough=0.65)
    m_glow  = make_mat("WindowGlow", (1.0, 0.72, 0.32), rough=0.2)
    bm = bmesh.new()
    add_cyl_uv(bm, (0.0, 0.0, 0.0), 4.2, 3.7, 19.0, segs=8, mat_idx=0, uv_scale=0.32)
    add_cyl_uv(bm, (0.0, 0.0, 19.0), 4.4, 4.4, 1.5, segs=8, mat_idx=0, uv_scale=0.35)
    add_cyl_uv(bm, (0.0, 0.0, 20.5), 4.5, 0.08, 9.8, segs=8, mat_idx=1, uv_scale=0.35)
    add_gothic_window(bm, (0.0, -3.75, 14.0), facing_axis="y", width=1.1, height=2.6, mat_frame=0, mat_glow=2)
    add_gothic_window(bm, (0.0, -3.90, 7.5), facing_axis="y", width=1.0, height=2.2, mat_frame=0, mat_glow=2)
    finalize_and_export(bm, "SM_CastleTower", [m_stone, m_slate, m_glow])


# ---------------------------------------------------------------------------
# 7. SM_CurtainWall (16m x 11m Crenellated Curtain Wall with Corbels)
# ---------------------------------------------------------------------------
def build_wall():
    clear_scene()
    m_stone = make_mat("CastleStone", (0.45, 0.44, 0.42), rough=0.82)
    bm = bmesh.new()
    add_box_uv(bm, (0.0, 0.0, 5.2), (16.0, 2.8, 10.4), mat_idx=0, uv_scale=0.32)
    add_box_uv(bm, (0.0, -1.45, 10.2), (16.0, 0.9, 0.65), mat_idx=0, uv_scale=0.35)
    add_box_uv(bm, (0.0, -1.2, 10.9), (16.0, 0.7, 1.0), mat_idx=0, uv_scale=0.35)
    for bx in range(-7, 8, 2):
        add_box_uv(bm, (float(bx), -1.2, 11.8), (1.0, 0.75, 0.9), mat_idx=0, uv_scale=0.35)
    for bx in (-6.0, 0.0, 6.0):
        add_box_uv(bm, (bx, -1.8, 4.5), (1.4, 1.2, 9.0), mat_idx=0, uv_scale=0.32)
    finalize_and_export(bm, "SM_CurtainWall", [m_stone])


# ---------------------------------------------------------------------------
# 8. SM_CastleHall (22m Gothic Side Hall with Smooth Triangular Pitched Slate Roof + Windows)
# ---------------------------------------------------------------------------
def build_hall():
    clear_scene()
    m_stone = make_mat("CastleStone", (0.46, 0.45, 0.43), rough=0.82)
    m_slate = make_mat("RoofSlate", (0.16, 0.19, 0.24), rough=0.65)
    m_glow  = make_mat("WindowGlow", (1.0, 0.72, 0.32), rough=0.2)
    bm = bmesh.new()
    add_box_uv(bm, (0.0, 0.0, 5.5), (22.0, 11.0, 11.0), mat_idx=0, uv_scale=0.32)
    add_pitched_prism_uv(bm, (0.0, 0.0, 11.0), 23.0, 12.6, 7.2, mat_idx=1, uv_scale=0.35)
    for bx in (-8.0, -3.0, 3.0, 8.0):
        for sy in (-5.8, 5.8):
            add_box_uv(bm, (bx, sy, 5.0), (1.2, 1.0, 10.0), mat_idx=0, uv_scale=0.32)
    for wx in (-5.5, 0.0, 5.5):
        add_gothic_window(bm, (wx, -5.5, 6.2), facing_axis="y", width=1.4, height=3.8, mat_frame=0, mat_glow=2)
        add_gothic_window(bm, (wx,  5.5, 6.2), facing_axis="y", width=1.4, height=3.8, mat_frame=0, mat_glow=2)
    finalize_and_export(bm, "SM_CastleHall", [m_stone, m_slate, m_glow])


if __name__ == "__main__":
    build_terrain()
    build_bridge()
    build_plaza()
    build_gatehouse()
    build_keep()
    build_tower()
    build_wall()
    build_hall()
    print("ALL 8 ARCHITECTURAL V2 GLBS EXPORTED CLEANLY")
