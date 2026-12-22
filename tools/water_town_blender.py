"""Inside Blender: the pieces of a Huizhou water town (徽州), made from boxes, prisms and scanned CC0 surfaces.

blender -b -P water_town_blender.py -- OUT_DIR TEXTURES.json      TEXTURES: {name: {"diff", "nor", "arm", "size_m"}}
Every piece faces -y (toward a low camera in the south), its foot at z 0, metres. Houses: white plaster darkened by
rain toward foot and copings, black tiled roof between stepped "horse-head" gables, carved wood below.
"""
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

OUT, TEX = Path(sys.argv[-2]), json.loads(Path(sys.argv[-1]).read_text())
OUT.mkdir(parents=True, exist_ok=True)


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


MATS: dict = {}


def material(name):
    """A scanned surface tiled by its real size, its colour multiplied by the vertex colour (stains)."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = False
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    t = TEX.get(name)
    if t is None:
        flat = {"dark": (0.012, 0.011, 0.010), "ink": (0.02, 0.02, 0.022), "rope": (0.25, 0.18, 0.1), "paper": (0.95, 0.62, 0.3), "red": (0.45, 0.03, 0.02)}
        b.inputs["Base Color"].default_value = (*flat[name], 1)
        b.inputs["Roughness"].default_value = 0.85
        if name == "paper":
            b.inputs["Emission Color"].default_value = (1.0, 0.5, 0.18, 1)
            b.inputs["Emission Strength"].default_value = 1.6
    else:
        img = nt.nodes.new("ShaderNodeTexImage")
        img.image = bpy.data.images.load(t["diff"])
        nt.links.new(img.outputs["Color"], b.inputs["Base Color"])
        if t.get("alpha"):
            cut = nt.nodes.new("ShaderNodeMath")
            cut.operation = "GREATER_THAN"
            cut.inputs[1].default_value = 0.45
            nt.links.new(img.outputs["Alpha"], cut.inputs[0])
            nt.links.new(cut.outputs[0], b.inputs["Alpha"])
        if t.get("nor"):
            n = nt.nodes.new("ShaderNodeTexImage")
            n.image = bpy.data.images.load(t["nor"])
            n.image.colorspace_settings.name = "Non-Color"
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nt.links.new(n.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
        b.inputs["Roughness"].default_value = t.get("rough", 0.88)
        b.inputs["Metallic"].default_value = 0
    MATS[name] = m
    return m


class Piece:
    """Faces gathered under one mesh: add(points, material, shade) with box-mapped uv in metres."""

    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.col = self.bm.loops.layers.float_color.new("Color")
        self.mats = []

    def slot(self, name):
        if name not in self.mats:
            self.mats.append(name)
        return self.mats.index(name)

    def face(self, pts, mat, shade=1.0, uvs=None):
        vs = [self.bm.verts.new(p) for p in pts]
        f = self.bm.faces.new(vs)
        f.normal_update()
        f.material_index = self.slot(mat)
        size = (TEX.get(mat) or {}).get("size_m", 1.0)
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for k, loop in enumerate(f.loops):
            p = loop.vert.co
            u, v = [(p.y, p.z), (p.x, p.z), (p.x, p.y)][ax]
            loop[self.uv].uv = uvs[k] if uvs else (u / size, v / size)
            s = shade(p) if callable(shade) else shade
            s = s if isinstance(s, tuple) else (s, s, s)
            loop[self.col] = (*s, 1)
        return f

    def box(self, lo, hi, mat, shade=1.0, skip=""):
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        faces = {"-y": [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], "+y": [(x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)],
                 "-x": [(x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)], "+x": [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)],
                 "+z": [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], "-z": [(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)]}
        for k, pts in faces.items():
            if k not in skip.split():
                self.face(pts, mat, shade)

    def wall(self, x0, x1, y, z0, z1, mat, shade, step=0.7):
        """A front wall in tiles small enough for its stains to show."""
        nx, nz = max(1, round((x1 - x0) / step)), max(1, round((z1 - z0) / step))
        for i in range(nx):
            for j in range(nz):
                a, b = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx
                c, d = z0 + (z1 - z0) * j / nz, z0 + (z1 - z0) * (j + 1) / nz
                self.face([(a, y, c), (b, y, c), (b, y, d), (a, y, d)], mat, shade)

    def save(self, name):
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(material(m))
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        bpy.ops.export_scene.gltf(filepath=str(OUT / f"{name}.glb"), export_format="GLB", export_vertex_color="ACTIVE", export_all_vertex_colors=False,
                                  export_image_format="AUTO")
        print("PIECE", name, len(me.polygons), [m for m in self.mats])


def stains(seed, top):
    """Rain on lime plaster: green-black rising from the foot, streaks running down from the coping."""
    r = random.Random(seed)
    waves = [(r.uniform(0.7, 5.5), r.uniform(0, 6.3), r.uniform(0.3, 1)) for _ in range(6)]

    def shade(p):
        n = sum(a * math.sin(f * p.x + k + 0.6 * p.y) for f, k, a in waves) / 3
        foot = max(0.0, 1 - p.z / (0.8 + 0.5 * n)) if p.z < 1.6 else 0.0
        drip = max(0.0, n) * max(0.0, 1 - (top - p.z) / 1.9)
        d = min(0.62, 0.42 * foot + 0.36 * drip + 0.05 * abs(n))
        return (1.0 - d, 1.0 - d * 0.93, 1.0 - d * 1.0)

    return shade


def coping(p, x0, x1, y0, y1, z, tips=True):
    """A tiled cap over a wall top: a flat black course, a ridge, and ends that turn up like a horse's head."""
    p.box((x0 - 0.16, y0 - 0.1, z), (x1 + 0.16, y1 + 0.1, z + 0.09), "roof", 0.62)
    cx = (x0 + x1) / 2
    p.box((cx - 0.1, y0 - 0.12, z + 0.09), (cx + 0.1, y1 + 0.12, z + 0.24), "roof", 0.5)
    if tips:
        for y, d in ((y0 - 0.1, -1), (y1 + 0.1, 1)):
            pts = [(y, z + 0.05), (y + d * 0.34, z + 0.34), (y + d * 0.30, z + 0.46), (y - d * 0.08, z + 0.26)]
            for x in (cx - 0.09, cx + 0.09):
                p.face([(x, a, b) for a, b in pts], "ink", 1.0)
            for (a, b), (c, e) in zip(pts, pts[1:] + pts[:1]):
                p.face([(cx - 0.09, a, b), (cx + 0.09, a, b), (cx + 0.09, c, e), (cx - 0.09, c, e)], "ink", 1.0)


def roof(p, x0, x1, y0, y1, z, rise, over=0.55):
    """Two slopes of black tile, real rows of cover tiles on them, eaves over the front."""
    mid = (y0 + y1) / 2
    for ya, yb, d in ((y0 - over, mid, 1), (y1 + over, mid, -1)):
        za = z - over * rise / (mid - y0)
        n = 6
        for i in range(n):
            a, b = i / n, (i + 1) / n
            pt = lambda t: (ya + (yb - ya) * t, za + (z + rise - za) * t)
            (yy, zz), (yy2, zz2) = pt(a), pt(b)
            quad = [(x0, yy, zz), (x1, yy, zz), (x1, yy2, zz2), (x0, yy2, zz2)]
            p.face(quad if d > 0 else quad[::-1], "roof", 0.7 + 0.12 * ((i * 7) % 3) / 2)
        if d < 0:
            continue  # nobody sees the back slope's rows
        rows = int((x1 - x0) / 0.27)
        for k in range(rows + 1):
            x = x0 + (x1 - x0) * k / rows
            w, h = 0.06, 0.075
            p.face([(x - w, ya - 0.03, za + 0.01), (x, ya - 0.03, za + h), (x, yb, z + rise + h), (x - w, yb, z + rise + 0.01)], "roof", 0.95)
            p.face([(x, ya - 0.03, za + h), (x + w, ya - 0.03, za + 0.01), (x + w, yb, z + rise + 0.01), (x, yb, z + rise + h)], "roof", 0.55)
            p.face([(x - w, ya - 0.03, za - 0.05), (x + w, ya - 0.03, za - 0.05), (x + w, ya - 0.03, za + 0.02), (x, ya - 0.03, za + h), (x - w, ya - 0.03, za + 0.02)], "ink", 1.0)
        p.box((x0, ya + 0.02, za - 0.12), (x1, ya + 0.1, za - 0.02), "wood", 0.5)
    p.box((x0, mid - 0.12, z + rise - 0.02), (x1, mid + 0.12, z + rise + 0.26), "roof", 0.45)


def horse_gable(p, x, depth, z, rise, thick, seed, steps=3):
    """The stepped fire wall at a house's end: higher toward the ridge, each step with its own coping."""
    shade = stains(seed, z + rise)
    mid = depth / 2
    p.box((x - thick / 2, 0, 0), (x + thick / 2, depth, z), "plaster", shade, skip="+z -z")
    for i in range(steps):
        half = mid * (1 - i / steps) if i else mid + 0.12
        top = z + 0.55 + (rise + 0.35) * i / (steps - 1)
        low = z if i == 0 else z + 0.55 + (rise + 0.35) * (i - 1) / (steps - 1)
        p.box((x - thick / 2, mid - half, low), (x + thick / 2, mid + half, top), "plaster", shade, skip="-z")
        inner = mid * (1 - (i + 1) / steps) if i + 1 < steps else 0
        if inner:
            coping(p, x - thick / 2, x + thick / 2, mid - half, mid - inner, top)
            coping(p, x - thick / 2, x + thick / 2, mid + inner, mid + half, top)
        else:
            coping(p, x - thick / 2, x + thick / 2, mid - half, mid + half, top)


def lattice(p, x0, x1, y, z0, z1, nx, nz, mat="wood", deep=0.05):
    """A carved window: dark behind, a frame, thin bars."""
    back = y + 0.012  # in front of the plaster it is set in
    p.face([(x0, back, z0), (x1, back, z0), (x1, back, z1), (x0, back, z1)], "dark")
    f = 0.06
    for a, b, c, d in ((x0 - f, x1 + f, z0 - f, z0), (x0 - f, x1 + f, z1, z1 + f), (x0 - f, x0, z0, z1), (x1, x1 + f, z0, z1)):
        p.box((a, y - deep, c), (b, y + 0.04, d), mat, 0.6, skip="+y")
    t = 0.013
    for i in range(1, nx):
        x = x0 + (x1 - x0) * i / nx
        p.face([(x - t, y, z0), (x + t, y, z0), (x + t, y, z1), (x - t, y, z1)], mat, 0.75)
    for j in range(1, nz):
        z = z0 + (z1 - z0) * j / nz
        p.face([(x0, y - 0.004, z - t), (x1, y - 0.004, z - t), (x1, y - 0.004, z + t), (x0, y - 0.004, z + t)], mat, 0.75)


def shopfront(p, x0, x1, y, h, seed):
    """The ground floor in wood: posts, a lintel, plank doors, some of them open to a dark shop, lattice above."""
    r = random.Random(seed)
    bays = max(2, round((x1 - x0) / 1.7))
    p.box((x0, y - 0.04, 0), (x1, y + 0.1, 0.16), "stone", 0.8)
    p.box((x0, y - 0.1, h - 0.24), (x1, y + 0.08, h), "wood", 0.55)
    p.box((x0, y - 0.06, h - 0.82), (x1, y + 0.05, h - 0.72), "wood", 0.55)
    open_bay = r.randrange(bays)
    for i in range(bays + 1):
        x = x0 + (x1 - x0) * i / bays
        p.box((x - 0.09, y - 0.1, 0.1), (x + 0.09, y + 0.08, h), "wood", 0.5)
        p.box((x - 0.14, y - 0.15, 0), (x + 0.14, y + 0.1, 0.14), "stone", 0.75)
    for i in range(bays):
        a, b = x0 + (x1 - x0) * i / bays + 0.09, x0 + (x1 - x0) * (i + 1) / bays - 0.09
        lattice(p, a, b, y, h - 0.7, h - 0.26, 9, 3)
        if i == open_bay:
            p.box((a, y + 0.02, 0.1), (b, y + 1.4, h - 0.82), "wood", 0.18, skip="-y")
            continue
        p.face([(a, y - 0.005, 0.12), (b, y - 0.005, 0.12), (b, y - 0.005, h - 0.84), (a, y - 0.005, h - 0.84)], "dark")  # between the planks
        n = 4
        for k in range(n):
            c, d = a + (b - a) * k / n, a + (b - a) * (k + 1) / n
            p.box((c + 0.008, y - 0.02 - 0.012 * (k % 2), 0.12), (d - 0.008, y + 0.03, h - 0.84), "wood", 0.72 + 0.16 * r.random(), skip="+y")
            lattice(p, c + 0.07, d - 0.07, y - 0.035, 1.35, h - 1.02, 4, 6, deep=0.02)


def doorway(p, x, y, seed):
    """A family's gate: stone frame, two black leaves with rings, a carved brick hood of small eaves over it."""
    w, h = 0.72, 2.35
    p.box((x - w, y - 0.03, 0), (x + w, y + 0.05, h), "ink", 1.0, skip="+y")
    for s in (-1, 1):
        p.box((x + s * w - (0.2 if s < 0 else 0), y - 0.12, 0), (x + s * w + (0.2 if s > 0 else 0), y + 0.05, h + 0.2), "stone", 0.95)
        p.box((x + s * 0.12 - 0.035, y - 0.07, 1.05), (x + s * 0.12 + 0.035, y - 0.03, 1.15), "rope", 1.0)
        p.box((x + s * 1.05 - 0.17, y - 0.5, 0), (x + s * 1.05 + 0.17, y - 0.12, 0.62), "stone", 0.85)
        p.box((x + s * 0.36 - 0.13, y - 0.045, 0.95), (x + s * 0.36 + 0.13, y - 0.03, 1.95), "red", 1.0, skip="+y")  # couplets on red paper
    p.box((x - w - 0.2, y - 0.12, h), (x + w + 0.2, y + 0.05, h + 0.24), "stone", 0.95)
    p.box((x - 1.25, y - 0.24, h + 0.42), (x + 1.25, y + 0.03, h + 0.56), "stone", 0.75)
    for i in range(9):
        a = x - 1.45 + i * 0.3225
        p.face([(a, y - 0.55, h + 0.62), (a + 0.3225, y - 0.55, h + 0.62), (a + 0.3225, y, h + 1.0), (a, y, h + 1.0)], "roof", 0.7 + 0.25 * (i % 2))
    p.box((x - 1.5, y - 0.57, h + 0.56), (x + 1.5, y - 0.45, h + 0.64), "ink", 1.0)
    p.box((x - 0.6, y - 0.05, 0), (x + 0.6, y + 0.0, 0.0001), "stone")
    p.box((x - 1.0, y - 0.62, 0), (x + 1.0, y - 0.03, 0.13), "stone", 0.9)


def house(name, w, depth, z, rise, kind, seed):
    fresh()
    p = Piece()
    r = random.Random(seed)
    shade = stains(seed + 9, z)
    t = 0.34
    x0, x1 = -w / 2 + t, w / 2 - t
    ground = 3.0
    if kind == "home":
        p.wall(x0, x1, 0.0, 0, z, "plaster", shade)
        doorway(p, r.uniform(-0.9, 0.9), 0.0, seed)
    else:
        p.wall(x0, x1, 0.0, ground, z, "plaster", shade)
        shopfront(p, x0, x1, 0.12, ground, seed)
        if kind in ("shop", "balcony"):  # a tiled canopy over the shop
            p.face([(x0 - 0.1, -1.05, ground - 0.02), (x1 + 0.1, -1.05, ground - 0.02), (x1 + 0.1, 0.02, ground + 0.5), (x0 - 0.1, 0.02, ground + 0.5)], "roof", 0.75)
            p.face([(x0 - 0.1, 0.02, ground + 0.44), (x1 + 0.1, 0.02, ground + 0.44), (x1 + 0.1, -1.05, ground - 0.08), (x0 - 0.1, -1.05, ground - 0.08)], "wood", 0.4)
            for k in range(int((x1 - x0) / 0.27) + 1):
                x = x0 + k * 0.27
                p.face([(x - 0.055, -1.08, ground), (x, -1.08, ground + 0.07), (x, 0.02, ground + 0.59), (x - 0.055, 0.02, ground + 0.52)], "roof", 0.95)
                p.face([(x, -1.08, ground + 0.07), (x + 0.055, -1.08, ground), (x + 0.055, 0.02, ground + 0.52), (x, 0.02, ground + 0.59)], "roof", 0.55)
            for i in range(4):
                x = x0 + (x1 - x0) * i / 3
                p.box((x - 0.05, -0.95, ground - 0.62), (x + 0.05, 0.1, ground - 0.52), "wood", 0.5)
    if kind == "balcony":  # the upper floor in wood, a railed gallery over the water
        p.box((x0 + 0.3, -0.75, ground + 0.62), (x1 - 0.3, 0.02, ground + 0.72), "wood", 0.6)
        for i in range(19):
            x = x0 + 0.35 + (x1 - x0 - 0.7) * i / 18
            p.box((x - 0.022, -0.74, ground + 0.72), (x + 0.022, -0.70, ground + 1.4), "wood", 0.55)
        p.box((x0 + 0.3, -0.77, ground + 1.4), (x1 - 0.3, -0.67, ground + 1.47), "wood", 0.6)
        n = 5
        for i in range(n):
            a = x0 + 0.4 + (x1 - x0 - 0.8) * i / n
            lattice(p, a + 0.06, a + (x1 - x0 - 0.8) / n - 0.06, -0.03, ground + 0.8, z - 0.35, 7, 8)
    else:
        n = r.choice([2, 3]) if w > 7.5 else 2
        for i in range(n):
            x = x0 + (x1 - x0) * (i + 0.5) / n + r.uniform(-0.25, 0.25)
            ww, hh = r.choice([(0.42, 0.55), (0.34, 0.7), (0.5, 0.5)])
            zz = z - 1.35
            lattice(p, x - ww, x + ww, -0.03, zz - hh, zz + hh, 6, 7)
            p.box((x - ww - 0.16, -0.24, zz + hh + 0.12), (x + ww + 0.16, 0.02, zz + hh + 0.19), "roof", 0.6)
    p.wall(x0, x1, depth, 0, z, "plaster", 0.8, step=3)
    roof(p, x0, x1, 0.0, depth, z, rise)
    for i, s in enumerate((-1, 1)):
        horse_gable(p, s * (w / 2 - t / 2), depth, z, rise, t, seed + i)
    p.save(name)


def garden_wall(name, w, seed):
    """A lane wall with a moon gate and bamboo-shaped window, a cap of tiles."""
    fresh()
    p = Piece()
    h, shade = 2.9, stains(seed, 2.9)
    R, cz, n = 1.05, 1.12, 24
    ring = [(R * math.cos(2 * math.pi * i / n), cz + R * math.sin(2 * math.pi * i / n)) for i in range(n)]
    for i in range(n):  # from the ring out to a square around it
        (a, b), (c, d) = ring[i], ring[(i + 1) % n]
        out = lambda x, z: (max(-1.4, min(1.4, x * 2)), max(0.0, min(h, cz + (z - cz) * 2.2)))
        (e, f), (g, k) = out(a, b), out(c, d)
        p.face([(a, 0, b), (c, 0, d), (g, 0, k), (e, 0, f)][::-1], "plaster", shade)
        if e != g and f != k:  # the corner of the square the ring steps over
            cx, cy = (1.4 if e + g > 0 else -1.4), (h if f + k > h else 0.0)
            p.face([(e, 0, f), (cx, 0, cy), (g, 0, k)][::-1], "plaster", shade)
        p.face([(a, 0, b), (a, 0.3, b), (c, 0.3, d), (c, 0, d)], "stone", 0.9)
    p.wall(-w / 2, -1.4, 0, 0, h, "plaster", shade)
    p.wall(1.4, w / 2, 0, 0, h, "plaster", shade)
    p.wall(-1.4, 1.4, 0, h - 0.02, h, "plaster", shade)
    for s in (-1, 1):
        lattice(p, s * w * 0.33 - 0.5, s * w * 0.33 + 0.5, -0.03, 1.25, 2.05, 8, 6, "stone")
    p.box((-w / 2, -0.2, h), (w / 2, 0.45, h + 0.1), "roof", 0.6)
    for k in range(int(w / 0.27)):
        x = -w / 2 + 0.13 + k * 0.27
        p.box((x - 0.05, -0.26, h + 0.1), (x + 0.05, 0.45, h + 0.17), "roof", 0.9)
    p.box((-w / 2, 0.04, h + 0.17), (w / 2, 0.22, h + 0.34), "roof", 0.45)
    p.save(name)


def hump(x, half, rise):
    return rise * (0.5 + 0.5 * math.cos(math.pi * max(-1.0, min(1.0, x / half))))


def bridge(name, half=6.5, width=6.2, rise=1.8):
    """An arched stone bridge along x; its walking face follows hump(), which the game's ground follows too."""
    fresh()
    p = Piece()
    n, y0, y1 = 52, -width / 2, width / 2
    arch = 2.7
    base = -1.9
    for i in range(n):
        a, b = -half + 2 * half * i / n, -half + 2 * half * (i + 1) / n
        ha, hb = hump(a, half, rise), hump(b, half, rise)
        tone = 0.82 + 0.16 * ((i * 5) % 7) / 6
        rows = 5
        for j in range(rows):  # long treads across the way, their joints dark
            c, d = y0 + width * j / rows, y0 + width * (j + 1) / rows
            p.face([(a, c, ha), (b, c, hb), (b, d, hb), (a, d, ha)], "stone", tone * (0.92 + 0.1 * ((i + j) % 3) / 2))
        under = lambda x: base if abs(x) >= arch else -1.5 + math.sqrt(max(0.0, arch * arch - x * x)) * 0.92
        ua, ub = under(a), under(b)
        for y, s in ((y0, 1), (y1, -1)):
            quad = [(a, y, min(ua, ha - 0.3)), (b, y, min(ub, hb - 0.3)), (b, y, hb), (a, y, ha)]
            p.face(quad if s > 0 else quad[::-1], "quay", lambda q: 0.55 + 0.4 * min(1, (q.z + 1.9) / 2.2))
        if abs((a + b) / 2) < arch:
            p.face([(a, y1, ua), (b, y1, ub), (b, y0, ub), (a, y0, ua)], "quay", 0.35)
    # the far side railed; the near side only a low kerb, so the camera sees feet
    for k in range(9):
        x = -half + 0.4 + (2 * half - 0.8) * k / 8
        z = hump(x, half, rise)
        p.box((x - 0.11, y1 - 0.24, z - 0.05), (x + 0.11, y1 - 0.02, z + 0.92), "stone", 0.95)
        p.box((x - 0.14, y1 - 0.27, z + 0.92), (x + 0.14, y1 + 0.01, z + 1.08), "stone", 1.0)
        if k < 8:
            x2 = -half + 0.4 + (2 * half - 0.8) * (k + 1) / 8
            z2 = hump(x2, half, rise)
            for lo, hi in ((0.12, 0.62), (0.7, 0.82)):
                a, b = x + 0.11, x2 - 0.11
                for y, s in ((y1 - 0.19, 1), (y1 - 0.07, -1)):
                    quad = [(a, y, z + lo), (b, y, z2 + lo), (b, y, z2 + hi), (a, y, z + hi)]
                    p.face(quad if s > 0 else quad[::-1], "stone", 0.88)
                p.face([(a, y1 - 0.19, z + hi), (b, y1 - 0.19, z2 + hi), (b, y1 - 0.07, z2 + hi), (a, y1 - 0.07, z + hi)], "stone", 1.0)
    for i in range(n):
        a, b = -half + 2 * half * i / n, -half + 2 * half * (i + 1) / n
        ha, hb = hump(a, half, rise), hump(b, half, rise)
        p.face([(a, y0, ha + 0.16), (b, y0, hb + 0.16), (b, y0 + 0.26, hb + 0.16), (a, y0 + 0.26, ha + 0.16)], "stone", 1.0)
        p.face([(a, y0, ha), (b, y0, hb), (b, y0, hb + 0.16), (a, y0, ha + 0.16)], "stone", 0.85)
        p.face([(b, y0 + 0.26, hb), (a, y0 + 0.26, ha), (a, y0 + 0.26, ha + 0.16), (b, y0 + 0.26, hb + 0.16)], "stone", 0.6)
    p.save(name)


def quay(name, w=4.0, steps=False):
    """A bank's stone face down into the water, its kerb, and (steps) a landing where people wash."""
    fresh()
    p = Piece()
    wet = lambda q: 0.32 + 0.6 * min(1, max(0, (q.z + 1.25) / 0.9))
    rows = 5
    for j in range(rows):
        a, b = -1.9 + 1.9 * j / rows, -1.9 + 1.9 * (j + 1) / rows
        p.face([(-w / 2, -0.012 * (j % 2), a), (w / 2, -0.012 * (j % 2), a), (w / 2, -0.012 * (j % 2), b), (-w / 2, -0.012 * (j % 2), b)], "quay", wet)
    p.box((-w / 2, -0.08, 0), (w / 2, 0.5, 0.12), "stone", 0.95)
    if steps:
        for i in range(6):
            z = 0.0 - i * 0.24
            p.box((-1.1, -0.34 * (i + 1), z - 0.24), (1.1, -0.34 * i, z), "stone", 0.95 - 0.09 * i)
        p.box((-1.5, -2.4, -1.5), (1.5, -2.04, -1.02), "stone", 0.5)
    p.save(name)


def boat(name):
    """乌篷船: a long low hull with upturned ends, three black woven hoods, a pole along it. Bow to +x, waterline z 0."""
    fresh()
    p = Piece()
    L, n = 7.6, 22
    ring = []
    for i in range(n + 1):
        t = i / n * 2 - 1
        half = 0.78 * (1 - abs(t) ** 2.6) + 0.10
        z = 0.42 + 0.42 * abs(t) ** 3
        ring.append((t * L / 2, half, z))
    for (x, w, z), (x2, w2, z2) in zip(ring, ring[1:]):
        for s in (-1, 1):
            quad = [(x, s * w * 0.72, -0.22), (x2, s * w2 * 0.72, -0.22), (x2, s * w2, z2), (x, s * w, z)]
            p.face(quad if s < 0 else quad[::-1], "wood", lambda q: 0.35 + 0.35 * min(1, max(0, q.z + 0.1)))
            rim = [(x, s * w, z), (x2, s * w2, z2), (x2, s * w2 * 0.88, z2 + 0.03), (x, s * w * 0.88, z + 0.03)]
            p.face(rim if s < 0 else rim[::-1], "wood", 0.9)
        p.face([(x, -w * 0.86, 0.2), (x2, -w2 * 0.86, 0.2), (x2, w2 * 0.86, 0.2), (x, w * 0.86, 0.2)], "wood", 0.62)
    for cx, l in ((-1.35, 1.3), (0.05, 1.35), (1.42, 1.2)):
        m = 12
        for i in range(m):
            a, b = math.pi * i / m, math.pi * (i + 1) / m
            pa, pb = (-0.82 * math.cos(a), 0.42 + 0.92 * math.sin(a)), (-0.82 * math.cos(b), 0.42 + 0.92 * math.sin(b))
            for k in range(5):
                u, v = cx - l / 2 + l * k / 5, cx - l / 2 + l * (k + 1) / 5
                p.face([(u, *pa), (v, *pa), (v, *pb), (u, *pb)], "mat", 0.55 + 0.3 * (k % 2))
        for e in (cx - l / 2, cx + l / 2):
            for i in range(m):
                a, b = math.pi * i / m, math.pi * (i + 1) / m
                q = lambda t, r: (e, -r * math.cos(t), 0.42 + (r + 0.1) * math.sin(t))
                p.face([q(a, 0.84), q(b, 0.84), q(b, 0.77), q(a, 0.77)], "rope", 1.0)
    p.box((-2.9, 0.5, 0.52), (3.3, 0.55, 0.57), "rope", 1.0)
    p.save(name)


def willow(name, seed):
    """A weeping willow by the water: a leaning trunk, boughs that arch out, curtains of leaf strands."""
    fresh()
    p = Piece()
    r = random.Random(seed)

    def limb(pts, r0, r1, sides=7):
        rings = []
        for i, q in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            a = d.cross(Vector((0, 1, 0.2))).normalized()
            b = d.cross(a)
            rad = r0 + (r1 - r0) * i / (len(pts) - 1)
            rings.append([q + (a * math.cos(2 * math.pi * k / sides) + b * math.sin(2 * math.pi * k / sides)) * rad for k in range(sides)])
        for u, v in zip(rings, rings[1:]):
            for k in range(sides):
                p.face([u[k], u[(k + 1) % sides], v[(k + 1) % sides], v[k]], "bark", 0.8)

    trunk = [Vector((0.25 * math.sin(t * 2.2), 0.08 * t, t * 3.4)) for t in [i / 7 for i in range(8)]]
    limb(trunk, 0.27, 0.15)
    top = trunk[-1]
    for i in range(15):
        a = 2 * math.pi * i / 15 + r.uniform(-0.2, 0.2)
        out, up = r.uniform(1.5, 2.9), r.uniform(1.0, 2.1)
        pts = [top - Vector((0, 0, r.uniform(0, 0.8))) + Vector((math.cos(a) * out * t, math.sin(a) * out * t, up * math.sin(t * 2.35))) for t in [k / 6 for k in range(7)]]
        limb(pts, 0.07, 0.015, 5)
        for k in range(15):
            t = 0.28 + 0.72 * k / 14
            j = min(5, int(t * 6))
            q = pts[j].lerp(pts[j + 1], t * 6 - j) + Vector((r.uniform(-0.22, 0.22), r.uniform(-0.22, 0.22), 0))
            length, w, yaw = r.uniform(1.5, 3.1) * (0.6 + 0.5 * t), 0.2, r.uniform(0, math.pi)
            dx, dy = math.cos(yaw) * w / 2, math.sin(yaw) * w / 2
            sway = Vector((r.uniform(-0.15, 0.15), r.uniform(-0.15, 0.15), 0))
            low = q + sway - Vector((0, 0, length))
            green = r.uniform(0.75, 1.15)
            p.face([(low.x - dx, low.y - dy, low.z), (low.x + dx, low.y + dy, low.z), (q.x + dx, q.y + dy, q.z), (q.x - dx, q.y - dy, q.z)], "leaves",
                   (green, green, green * 0.85), uvs=[(0, 0), (1, 0), (1, length / 1.6), (0, length / 1.6)])
    p.save(name)


if __name__ == "__main__":
    house("hz_shop_a", 8.4, 6.0, 5.7, 1.8, "shop", 3)
    house("hz_shop_b", 7.2, 6.0, 5.2, 1.6, "shop", 14)
    house("hz_home_a", 7.0, 6.4, 6.3, 1.9, "home", 5)
    house("hz_home_b", 9.2, 6.4, 5.6, 1.8, "home", 26)
    house("hz_balcony", 9.0, 6.2, 6.4, 1.9, "balcony", 8)
    garden_wall("hz_moon_gate", 7.0, 11)
    bridge("hz_bridge")
    quay("hz_quay")
    quay("hz_quay_steps", steps=True)
    boat("hz_boat")
    willow("hz_willow_a", 4)
    willow("hz_willow_b", 19)
