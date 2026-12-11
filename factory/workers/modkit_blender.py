"""Runs inside Blender (see modkit_worker.py). Pieces: origin at base centre, front faces -Y, 4 m wide."""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix

OUT = sys.argv[sys.argv.index("--") + 1]
G = 4.0  # grid, metres
H = 5.0  # storey height
T = 1.0  # wall thickness
BEVEL = 0.025
WALL, TRIM, ROOF = 0, 1, 2
SLOTS = ("wall", "trim", "roof")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return [bpy.data.materials.new(n) for n in SLOTS]


def add_mesh(name, verts, faces, slot):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob["slot"] = slot
    return ob


def box(x, y, z, sx, sy, sz, slot=WALL):
    """Centre x,y; base z; full sizes."""
    v = [(x + dx * sx / 2, y + dy * sy / 2, z + dz * sz) for dz in (0, 1) for dy in (-1, 1) for dx in (-1, 1)]
    return add_mesh("box", v, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], slot)


def lathe(profile, seg=48, slot=WALL):
    """profile = [(radius, z)...] bottom to top."""
    v, f = [], []
    for r, z in profile:
        v += [(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z) for i in range(seg)]
    for k in range(len(profile) - 1):
        for i in range(seg):
            j = (i + 1) % seg
            f.append((k * seg + i, k * seg + j, (k + 1) * seg + j, (k + 1) * seg + i))
    f.append(tuple(range(seg - 1, -1, -1)))
    top = (len(profile) - 1) * seg
    f.append(tuple(top + i for i in range(seg)))
    return add_mesh("lathe", v, f, slot)


def arch_points(w, spring, n=14, base=0.0):
    """Equilateral gothic arch outline, left foot to right foot. Apex = spring + w*0.866."""
    r = w
    pts = [(-w / 2, base)]
    pts += [(w / 2 - r * math.cos(a), spring + r * math.sin(a)) for a in [math.radians(60) * i / n for i in range(n + 1)]]
    pts += [(-x, z) for x, z in pts[-2:0:-1]]
    pts.append((w / 2, base))
    return pts


def panel(outline, holes, thick, slot=WALL):
    """Flat wall (XZ outline) with holes, extruded along Y."""
    cu = bpy.data.curves.new("panel", "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = thick / 2
    for pts in [outline] + holes:
        sp = cu.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for p, (x, z) in zip(sp.points, pts):
            p.co = (x, z, 0, 1)
        sp.use_cyclic_u = True
    tmp = bpy.data.objects.new("panel", cu)
    bpy.context.collection.objects.link(tmp)
    tmp.rotation_euler = (math.pi / 2, 0, 0)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    me.transform(tmp.matrix_world)
    bpy.data.objects.remove(tmp)
    ob = bpy.data.objects.new("panel", me)
    bpy.context.collection.objects.link(ob)
    ob["slot"] = slot
    return ob


def moulding(pts, y, radius, slot=TRIM):
    """Round rib swept along an open XZ path at depth y."""
    cu = bpy.data.curves.new("rib", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for p, (x, z) in zip(sp.points, pts):
        p.co = (x, y, z, 1)
    tmp = bpy.data.objects.new("rib", cu)
    bpy.context.collection.objects.link(tmp)
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    ob = bpy.data.objects.new("rib", me)
    bpy.context.collection.objects.link(ob)
    ob["slot"] = slot
    ob["no_bevel"] = True


RECT = [(-G / 2, 0), (G / 2, 0), (G / 2, H), (-G / 2, H)]


def plinth_and_cornice(gap=0.0):
    if gap:
        side = (G - gap) / 2
        for s in (-1, 1):
            box(s * (gap + side) / 2, 0, 0, side, T + 0.3, 0.6, TRIM)
    else:
        box(0, 0, 0, G, T + 0.3, 0.6, TRIM)
    box(0, 0, H - 0.35, G, T + 0.25, 0.35, TRIM)


def wall():
    panel(RECT, [], T)
    plinth_and_cornice()


def wall_buttress():
    wall()
    box(0, -T / 2 - 0.35, 0, 0.9, 0.9, 3.4)
    box(0, -T / 2 - 0.25, 3.4, 0.8, 0.6, 0.9)
    v = [(-0.45, -1.3, 3.4), (0.45, -1.3, 3.4), (0.45, -0.75, 3.75), (-0.45, -0.75, 3.75), (-0.45, -0.75, 3.4), (0.45, -0.75, 3.4)]
    add_mesh("wedge", v, [(0, 1, 2, 3), (4, 5, 1, 0), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2)], TRIM)


def wall_window():
    hole = arch_points(1.2, 2.6, base=1.5)
    panel(RECT, [hole], T)
    plinth_and_cornice()
    for y in (-T / 2 - 0.02, T / 2 + 0.02):
        moulding(arch_points(1.36, 2.6, base=1.5), y, 0.09)
    box(0, -T / 2 - 0.08, 1.38, 1.7, 0.36, 0.14, TRIM)
    moulding([(0, 1.5), (0, 3.6)], 0, 0.06)
    moulding([(-0.6, 2.6), (0.6, 2.6)], 0, 0.05)


def wall_gate():
    w = 2.6
    outline = [(-G / 2, 0)] + arch_points(w, 2.0) + [(G / 2, 0), (G / 2, H), (-G / 2, H)]
    panel(outline, [], T)
    plinth_and_cornice(gap=w + 0.1)
    for y in (-T / 2, T / 2):
        moulding(arch_points(w + 0.1, 2.0), y, 0.13)
        moulding(arch_points(w + 0.6, 2.0), y, 0.09)


def battlement():
    box(0, 0, 0, G, T + 0.4, 0.3, TRIM)
    for x in (-1.0, 1.0):
        box(x, -0.5, 0.3, 1.2, 0.45, 1.0)
        box(x, -0.5, 1.3, 1.36, 0.6, 0.16, TRIM)
    box(0, -0.5, 0.3, G, 0.4, 0.35)
    for x in (-1.5, -0.5, 0.5, 1.5):
        box(x, -T / 2 - 0.3, -0.35, 0.3, 0.45, 0.35, TRIM)


def pillar():
    lathe([(0.62, 0), (0.62, 0.35), (0.5, 0.5), (0.4, 0.6), (0.38, 4.1), (0.5, 4.25), (0.62, 4.5), (0.62, H - 0.3)], 32, TRIM)
    box(0, 0, H - 0.3, 1.3, 1.3, 0.3, TRIM)


def floor_piece():
    box(0, 0, -0.3, G, G, 0.3)


def stairs():
    n = 10
    for i in range(n):
        box(0, -G / 2 + (i + 0.5) * G / n, 0, G, G / n, (i + 1) * H / 2 / n, TRIM)


def tower():
    lathe([(3.3, 0), (3.3, 0.9), (3.0, 1.1), (2.9, 9.4), (3.25, 9.9), (3.25, 10.3), (3.15, 10.3), (3.15, 10.4)], 64)
    lathe([(3.06, 4.9), (3.12, 5.0), (3.12, 5.2), (3.06, 5.3)], 64, TRIM)
    for i in range(20):
        a = 2 * math.pi * i / 20
        b = box(0, 0, 9.3, 0.35, 0.5, 0.6, TRIM)
        b.data.transform(Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0, -3.05, 0)))
    for i in range(12):
        a = 2 * math.pi * i / 12
        b = box(0, 0, 10.3, 0.95, 0.45, 1.1)
        b.data.transform(Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0, -2.95, 0)))


def tower_roof():
    lathe([(3.2, 0), (3.3, 0.12), (2.6, 1.5), (1.2, 4.8), (0.14, 8.0)], 64, ROOF)
    lathe([(0.15, 7.9), (0.22, 8.05), (0.1, 8.2), (0.05, 9.4), (0.01, 9.6)], 16, TRIM)


def roof_gable():
    e, r, t = 2.5, 3.2, 0.18  # eave half-width, ridge height, thickness
    for s in (-1, 1):
        v = [(-G / 2, s * e, 0), (G / 2, s * e, 0), (G / 2, 0, r), (-G / 2, 0, r)]
        v += [(x, y, z + t) for x, y, z in v]
        f = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        add_mesh("slab", v, f if s < 0 else [tuple(reversed(q)) for q in f], ROOF)
    box(0, 0, r + 0.05, G, 0.3, 0.22, TRIM)


def ground():
    """120 m of ground: flat where you build (|x|,|y| < 26 m), rolling hills outside. Top at z = 0."""
    from mathutils import Vector, noise

    n, size = 240, 120.0
    v = []
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = (i / n - 0.5) * size, (j / n - 0.5) * size
            out = max(0.0, max(abs(x), abs(y)) - 26.0) / 34.0
            p = Vector((x, y, 0.0))
            z = noise.noise(p * 0.35) * 0.04 + noise.noise(p * 0.03 + Vector((7, 3, 0))) * 5.0 * out + 5.0 * out * out
            v.append((x, y, z))
    f = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
    ob = add_mesh("ground", v, f, WALL)
    ob["no_bevel"] = True


PIECES = {
    "ground": ground,
    "wall": wall,
    "wall_buttress": wall_buttress,
    "wall_window": wall_window,
    "wall_gate": wall_gate,
    "battlement": battlement,
    "pillar": pillar,
    "floor": floor_piece,
    "stairs": stairs,
    "tower": tower,
    "tower_roof": tower_roof,
    "roof_gable": roof_gable,
}


def box_uv(me):
    """1 UV unit = 1 metre, projected along the dominant axis: every piece tiles with its neighbour."""
    while me.uv_layers:  # curve conversion leaves its own layer, which would win as UV0
        me.uv_layers.remove(me.uv_layers[0])
    uv = me.uv_layers.new(name="UVMap").data
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            x, y, z = me.vertices[me.loops[li].vertex_index].co
            uv[li].uv = ((y, z), (x, z), (x, y))[ax]


def cylinder_uv(me, radius):
    """Curved walls: unroll instead of box projection, or the bricks smear at 45 degrees."""
    uv = me.uv_layers[0].data
    turn = 2 * math.pi * radius
    for poly in me.polygons:
        if abs(poly.normal.z) > 0.8:
            continue
        us = []
        for li in poly.loop_indices:
            x, y, z = me.vertices[me.loops[li].vertex_index].co
            us.append([math.atan2(y, x) / (2 * math.pi) * turn, math.hypot(x, y) if abs(poly.normal.z) > 0.5 else z])
        if max(u[0] for u in us) - min(u[0] for u in us) > turn / 2:
            us = [[u + turn if u < 0 else u, v] for u, v in us]
        for li, u in zip(poly.loop_indices, us):
            uv[li].uv = u


def finish(name, mats):
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        bm.free()
        for m in mats:
            o.data.materials.append(m)
        for p in o.data.polygons:
            p.material_index = o["slot"]
        bpy.context.view_layer.objects.active = o
        if not o.get("no_bevel"):
            m = o.modifiers.new("bevel", "BEVEL")
            m.width, m.segments, m.limit_method, m.angle_limit = BEVEL, 2, "ANGLE", math.radians(40)
            bpy.ops.object.modifier_apply(modifier="bevel")
        box_uv(o.data)
        if o.name.startswith("lathe"):
            cylinder_uv(o.data, max(math.hypot(v.co.x, v.co.y) for v in o.data.vertices))
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = "SM_" + name
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    path = os.path.join(OUT, "SM_" + name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True)
    ob.data.calc_loop_triangles()
    return {"file": path, "size_m": [round(d, 2) for d in ob.dimensions], "tris": len(ob.data.loop_triangles)}


report = {}
for piece, build in PIECES.items():
    materials = reset()
    build()
    report[piece] = finish(piece, materials)
with open(os.path.join(OUT, "modkit.json"), "w", encoding="utf-8") as fp:
    json.dump(report, fp, indent=1)
