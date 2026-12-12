# Blender script: bombed-out town houses for a tower defence city, from scanned materials.
# blender -b -P td_ruins_blender.py -- job.json
# job: {"out": "x.glb", "info": "x.json", "seed": 1, "houses": [{"w": 8, "d": 6, "floors": 3, "facade": "plaster"}...],
#       "materials": {"plaster": {"diff": ..., "nor": ..., "arm": ..., "metres": 3}, "brick": ..., "inner": ..., "floor": ..., "rubble": ...}}
# Every house is its own object (house_0, house_1 ...) standing on z = 0, centred on its footprint, facing -y.
import json
import math
import random
import sys

import bmesh
import bpy

with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
    job = json.load(f)
bpy.ops.wm.read_factory_settings(use_empty=True)

CELL = 0.5  # walls are built from cells this big, so the broken edges look like brickwork
STOREY = 3.0
WALL = 0.3
SLAB = 0.25
SLOTS = ("facade", "brick", "inner", "floor", "rubble")  # material slots of every house; facade is swapped per house


def material(name, maps):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(maps["diff"])
    tint = nodes.new("ShaderNodeVertexColor")  # soot, baked into the vertex colours
    mix = nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs[0].default_value = 1.0
    links.new(tex.outputs["Color"], mix.inputs[6])
    links.new(tint.outputs["Color"], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    nor = nodes.new("ShaderNodeTexImage")
    nor.image = bpy.data.images.load(maps["nor"])
    nor.image.colorspace_settings.name = "Non-Color"
    nmap = nodes.new("ShaderNodeNormalMap")
    links.new(nor.outputs["Color"], nmap.inputs["Color"])
    links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    arm = nodes.new("ShaderNodeTexImage")
    arm.image = bpy.data.images.load(maps["arm"])
    arm.image.colorspace_settings.name = "Non-Color"
    sep = nodes.new("ShaderNodeSeparateColor")
    links.new(arm.outputs["Color"], sep.inputs["Color"])
    links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = 0.0
    return mat


MATS = {name: material(name, maps) for name, maps in job["materials"].items()}
METRES = {name: maps["metres"] for name, maps in job["materials"].items()}


class Builder:
    """Quads into one bmesh, each with a material slot, UVs in metres of its scan and a soot shade."""

    def __init__(self, facade):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.col = self.bm.loops.layers.color.new("Col")
        self.slots = [facade, "brick", "inner", "floor", "rubble"]

    def quad(self, pts, slot, uvs, shade=1.0):
        verts = [self.bm.verts.new(p) for p in pts]
        face = self.bm.faces.new(verts)
        face.material_index = SLOTS.index(slot)
        m = METRES[self.slots[face.material_index]]
        for loop, (u, v) in zip(face.loops, uvs):
            loop[self.uv].uv = (u / m, v / m)
            loop[self.col] = (shade, shade * 0.97, shade * 0.94, 1.0)
        return face


def wall_mask(cols, rows, top, windows, holes, rnd):
    """solid[i][j]: is cell (column i, row j) of this wall still standing."""
    solid = [[j < top[i] for j in range(rows)] for i in range(cols)]
    for i in range(cols):
        for j in range(rows):
            f, r = divmod(j, int(STOREY / CELL))
            if windows(i, f, r):
                solid[i][j] = False
    for hx, hz, hr in holes:  # shell holes
        for i in range(cols):
            for j in range(rows):
                if math.hypot((i + 0.5) * CELL - hx, (j + 0.5) * CELL - hz) < hr * (0.8 + 0.4 * rnd.random()):
                    solid[i][j] = False
    return solid


def build_wall(b, origin, along, inward, length, height_at, rnd, shop, skip_ends):
    """One outer wall: a grid of cells, with windows, a broken top and shell holes. Faces only where they show."""
    cols, rows = max(2, round(length / CELL)), round(job_height / CELL)
    step = length / cols
    top = [min(rows, max(1, round(height_at(i * step + step / 2) / CELL))) for i in range(cols)]
    per = int(STOREY / CELL)
    span = 6 if shop else 4

    def windows(i, f, r):
        if i < 1 or i >= cols - 1:
            return False
        if f == 0 and shop:
            return i % span in (1, 2, 3, 4) and r < 5  # shop fronts
        return i % 4 in (1, 2) and 2 <= r <= 4

    holes = [(rnd.uniform(1, length - 1), rnd.uniform(1.5, job_height - 1), rnd.uniform(0.5, 1.1)) for _ in range(rnd.randint(0, 2))]
    solid = wall_mask(cols, rows, top, windows, holes, rnd)

    def at(u, v, z):
        return (origin[0] + along[0] * u + inward[0] * v, origin[1] + along[1] * u + inward[1] * v, z)

    def open_(i, j):
        return not (0 <= i < cols and 0 <= j < rows and solid[i][j])

    def soot(i, j):
        # black above windows, where the fire came out, and along the broken top
        if any(j - k >= 0 and windows(i, (j - k) // per, (j - k) % per) for k in (1, 2)):
            return 0.45
        if top[i] - j <= 2:
            return 0.6
        return 0.85 + 0.15 * rnd.random()

    for i in range(cols):
        for j in range(rows):
            if not solid[i][j]:
                continue
            u0, u1, z0, z1 = i * step, (i + 1) * step, j * CELL, (j + 1) * CELL
            s = soot(i, j)
            b.quad([at(u0, 0, z0), at(u1, 0, z0), at(u1, 0, z1), at(u0, 0, z1)], "facade", [(u0, z0), (u1, z0), (u1, z1), (u0, z1)], s)
            b.quad([at(u1, WALL, z0), at(u0, WALL, z0), at(u0, WALL, z1), at(u1, WALL, z1)], "inner", [(u1, z0), (u0, z0), (u0, z1), (u1, z1)], s * 0.8)
            # broken edges show the bricks inside
            if open_(i, j + 1):
                b.quad([at(u0, 0, z1), at(u1, 0, z1), at(u1, WALL, z1), at(u0, WALL, z1)], "brick", [(u0, 0), (u1, 0), (u1, WALL), (u0, WALL)], s)
            if j > 0 and open_(i, j - 1):
                b.quad([at(u0, WALL, z0), at(u1, WALL, z0), at(u1, 0, z0), at(u0, 0, z0)], "brick", [(u0, WALL), (u1, WALL), (u1, 0), (u0, 0)], s)
            if open_(i - 1, j) and not (i == 0 and skip_ends):
                b.quad([at(u0, WALL, z0), at(u0, 0, z0), at(u0, 0, z1), at(u0, WALL, z1)], "brick", [(WALL, z0), (0, z0), (0, z1), (WALL, z1)], s)
            if open_(i + 1, j) and not (i == cols - 1 and skip_ends):
                b.quad([at(u1, 0, z0), at(u1, WALL, z0), at(u1, WALL, z1), at(u1, 0, z1)], "brick", [(0, z0), (WALL, z0), (WALL, z1), (0, z1)], s)


def build_slab(b, w, d, z, keep, rnd):
    """A floor, with the parts that fell through left out."""
    n, m = max(1, round((w - 2 * WALL) / 1.0)), max(1, round((d - 2 * WALL) / 1.0))
    sx, sy = (w - 2 * WALL) / n, (d - 2 * WALL) / m
    x0, y0 = -w / 2 + WALL, -d / 2 + WALL
    cells = [[keep(x0 + (i + 0.5) * sx, y0 + (j + 0.5) * sy) and rnd.random() > 0.12 for j in range(m)] for i in range(n)]

    def gone(i, j):
        return not (0 <= i < n and 0 <= j < m and cells[i][j])

    for i in range(n):
        for j in range(m):
            if not cells[i][j]:
                continue
            xa, xb, ya, yb = x0 + i * sx, x0 + (i + 1) * sx, y0 + j * sy, y0 + (j + 1) * sy
            za, zb = z - SLAB, z
            b.quad([(xa, ya, zb), (xb, ya, zb), (xb, yb, zb), (xa, yb, zb)], "floor", [(xa, ya), (xb, ya), (xb, yb), (xa, yb)], 0.75 + 0.2 * rnd.random())
            b.quad([(xa, yb, za), (xb, yb, za), (xb, ya, za), (xa, ya, za)], "inner", [(xa, yb), (xb, yb), (xb, ya), (xa, ya)], 0.6)
            for (di, dj), pts in (((-1, 0), [(xa, yb, za), (xa, ya, za), (xa, ya, zb), (xa, yb, zb)]), ((1, 0), [(xb, ya, za), (xb, yb, za), (xb, yb, zb), (xb, ya, zb)]),
                                  ((0, -1), [(xa, ya, za), (xb, ya, za), (xb, ya, zb), (xa, ya, zb)]), ((0, 1), [(xb, yb, za), (xa, yb, za), (xa, yb, zb), (xb, yb, zb)])):
                if gone(i + di, j + dj):
                    b.quad(pts, "floor", [(0, 0), (1, 0), (1, SLAB), (0, SLAB)], 0.7)


def build_rubble(b, cx, cy, radius, rnd, inside):
    """A heap of broken masonry: a bumpy mound and loose blocks."""
    cells = int(radius * 2 / CELL)
    hgt = {}
    for i in range(cells + 1):
        for j in range(cells + 1):
            x, y = cx - radius + i * CELL, cy - radius + j * CELL
            r = math.hypot(x - cx, y - cy) / radius
            hgt[i, j] = max(0.0, max(0.0, 1 - r) ** 1.4 * radius * 0.42 * (0.7 + 0.6 * rnd.random())) if inside(x, y) else 0.0
    for i in range(cells):
        for j in range(cells):
            hs = [hgt[i, j], hgt[i + 1, j], hgt[i + 1, j + 1], hgt[i, j + 1]]
            if max(hs) < 0.02:
                continue
            x, y = cx - radius + i * CELL, cy - radius + j * CELL
            pts = [(x, y, hs[0]), (x + CELL, y, hs[1]), (x + CELL, y + CELL, hs[2]), (x, y + CELL, hs[3])]
            b.quad(pts, "rubble", [(p[0], p[1]) for p in pts], 0.8 + 0.2 * rnd.random())
    for _ in range(int(radius * 7)):
        a, r = rnd.uniform(0, math.tau), radius * math.sqrt(rnd.random()) * 1.1
        x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
        if not inside(x, y):
            continue
        block(b, x, y, rnd.uniform(0.25, 0.7), rnd.choice(("brick", "facade", "floor")), rnd)


def block(b, x, y, size, slot, rnd):
    """One loose chunk, tipped over."""
    sx, sy, sz = size, size * rnd.uniform(0.5, 1.2), size * rnd.uniform(0.3, 0.8)
    yaw, tilt = rnd.uniform(0, math.tau), rnd.uniform(-0.5, 0.5)
    c, s = math.cos(yaw), math.sin(yaw)

    def p(u, v, w):
        w2 = w + u * math.sin(tilt)
        return (x + c * u - s * v, y + s * u + c * v, max(0.0, w2) + sz * 0.3)

    hx, hy, hz = sx / 2, sy / 2, sz / 2
    shade = 0.7 + 0.25 * rnd.random()
    for pts in ([(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)], [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)],
                [(hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz), (hx, -hy, hz)], [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)],
                [(hx, hy, -hz), (-hx, hy, -hz), (-hx, hy, hz), (hx, hy, hz)]):
        b.quad([p(*q) for q in pts], slot, [(q[0] + q[1], q[2]) for q in pts], shade)


def house(k, spec, rnd):
    global job_height
    w, d, floors = spec["w"], spec["d"], spec["floors"]
    job_height = floors * STOREY + 0.6  # a parapet
    b = Builder(spec["facade"])
    # one corner caved in: the walls sink towards it
    corner = (rnd.choice((-1, 1)) * w / 2, rnd.choice((-1, 1)) * d / 2)
    reach = rnd.uniform(0.45, 0.75) * math.hypot(w, d)
    walk = [0.0]
    for _ in range(200):
        walk.append(max(-1.2, min(0.6, walk[-1] + rnd.uniform(-0.35, 0.35))))

    def height(x, y, salt=0):
        sink = max(0.0, 1 - math.hypot(x - corner[0], y - corner[1]) / reach)
        jag = walk[int((x * 3.1 + y * 1.7 + salt) * 2) % 200]
        return max(0.8, job_height * (1 - sink * 0.85) + jag)

    shop = spec.get("shop", False)
    # long walls run the full width; the short ones fit between them
    sides = [((-w / 2, -d / 2), (1, 0), (0, 1), w, False), ((w / 2, d / 2), (-1, 0), (0, -1), w, False),
             ((w / 2, -d / 2 + WALL), (0, 1), (-1, 0), d - 2 * WALL, True), ((-w / 2, d / 2 - WALL), (0, -1), (1, 0), d - 2 * WALL, True)]
    for n, (o, a, inw, length, ends) in enumerate(sides):
        build_wall(b, o, a, inw, length, lambda u, o=o, a=a, n=n: height(o[0] + a[0] * u, o[1] + a[1] * u, n * 17), rnd, shop and n == 0, ends)
    for f in range(1, floors):
        z = f * STOREY
        build_slab(b, w, d, z, lambda x, y, z=z: height(x, y) > z + 0.8 and math.hypot(x - corner[0], y - corner[1]) > reach * 0.35, rnd)
    # what fell down: a heap in the caved-in corner, spilling outside, and loose bits inside
    build_rubble(b, corner[0] * 0.8, corner[1] * 0.8, min(w, d) * 0.55, rnd, lambda x, y: True)
    build_rubble(b, rnd.uniform(-w / 4, w / 4), rnd.uniform(-d / 4, d / 4), min(w, d) * 0.3, rnd, lambda x, y: abs(x) < w / 2 - WALL and abs(y) < d / 2 - WALL)

    mesh = bpy.data.meshes.new(f"house_{k}")
    b.bm.to_mesh(mesh)
    b.bm.free()
    for slot in b.slots:
        mesh.materials.append(MATS[slot])
    obj = bpy.data.objects.new(f"house_{k}", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return {"name": obj.name, "w": w, "d": d, "height": job_height, "tris": sum(len(p.vertices) - 2 for p in mesh.polygons)}


job_height = 0.0
rnd = random.Random(job["seed"])
info = [house(k, spec, rnd) for k, spec in enumerate(job["houses"])]
kw = {"filepath": job["out"], "export_format": "GLB", "export_apply": True, "export_yup": True}
for extra in ({"export_vertex_color": "ACTIVE"}, {"export_colors": True}, {}):
    try:
        bpy.ops.export_scene.gltf(**kw, **extra)
        break
    except TypeError:
        continue
with open(job["info"], "w", encoding="utf-8") as f:
    json.dump(info, f)
