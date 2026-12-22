"""Inside Blender: the second half of the water town: the lantern makers' yard, the boats' deck, the ancestral hall's
stage and the lantern square. Same surfaces and way of building as water_town_blender.py.

blender -b --python-exit-code 3 -P tools/lantern_town_blender.py -- OUT_DIR TEXTURES.json
"""
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from water_town_blender import Piece, fresh, lattice  # noqa: E402

LACQUER = (0.62, 0.16, 0.11)  # over the wood's own picture: old red paint


def pole(p, a, b, r, mat="rope", shade=1.0, sides=6):
    """A round bar from a to b."""
    ax = [b[i] - a[i] for i in range(3)]
    n = math.sqrt(sum(v * v for v in ax))
    d = [v / n for v in ax]
    u = (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0)
    e = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]
    m = math.sqrt(sum(v * v for v in e))
    e = [v / m for v in e]
    f = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]]
    ring = lambda c, k: tuple(c[i] + r * (e[i] * math.cos(2 * math.pi * k / sides) + f[i] * math.sin(2 * math.pi * k / sides)) for i in range(3))
    for k in range(sides):
        p.face([ring(a, k), ring(a, k + 1), ring(b, k + 1), ring(b, k)], mat, shade * (0.75 + 0.25 * math.cos(2 * math.pi * k / sides)))


def rack(name, seed):
    """Bamboo lashed into a drying rack, 6 m long: lanterns hang from its two rails (z 3.35 and 2.35)."""
    fresh()
    p, r = Piece(), random.Random(seed)
    for x in (-2.9, -0.05, 2.9):
        lean = r.uniform(-0.06, 0.06)
        pole(p, (x + lean, -0.55, 0), (x, 0.05, 3.62), 0.036)
        pole(p, (x - lean, 0.6, 0), (x, -0.02, 3.62), 0.036)
        pole(p, (x, -0.36, 1.2), (x, 0.4, 1.2), 0.026)
    for z, y in ((3.35, 0.0), (2.35, -0.16)):
        pole(p, (-3.25, y, z + r.uniform(-0.03, 0.03)), (3.25, y, z + r.uniform(-0.03, 0.03)), 0.032)
    pole(p, (-2.9, 0.3, 0.7), (-0.05, 0.12, 3.0), 0.026)
    p.save(name)


def bundle(name, seed):
    """Split bamboo in a heap on the ground, tied twice."""
    fresh()
    p, r = Piece(), random.Random(seed)
    for k in range(26):
        row = 0 if k < 11 else 1 if k < 20 else 2
        y = (k - (0, 11, 20)[row]) * 0.066 + row * 0.033 - 0.34
        z = 0.03 + row * 0.055
        a, b = r.uniform(-0.12, 0.12), r.uniform(-0.03, 0.03)
        pole(p, (-1.5 + a, y - b, z), (1.5 + a, y + b, z), 0.03, shade=r.uniform(0.7, 1.05), sides=5)
    for x in (-0.8, 0.8):
        p.box((x - 0.03, -0.4, 0.0), (x + 0.03, 0.36, 0.2), "red", 0.8, skip="-z")
    p.save(name)


def deck(name, seed):
    """Two sampans under a deck of planks, 6 m of the boat bridge: top at z 0, hulls down in the water."""
    fresh()
    p, r = Piece(), random.Random(seed)
    y = -3.1
    while y < 3.1:
        w = r.uniform(0.2, 0.3)
        a, b = r.uniform(-0.05, 0.03), r.uniform(-0.03, 0.05)
        p.box((-3.0 + a, y, -0.07), (3.0 + b, min(y + w, 3.1) - 0.014, r.uniform(-0.008, 0.004)), "wood", r.uniform(0.72, 1.15))
        y += w
    for x in (-2.6, 0.0, 2.6):
        p.box((x - 0.07, -3.2, -0.2), (x + 0.07, 3.2, -0.07), "wood", 0.5)
    for cx in (-1.5, 1.5):  # hulls lie across the walk, bows showing on both sides
        n = 14
        ring = []
        for i in range(n + 1):
            t = i / n * 2 - 1
            ring.append((t * 4.3, 0.85 * (1 - abs(t) ** 2.8) + 0.08, -0.32 + 0.42 * abs(t) ** 4))
        for (u, w, z), (u2, w2, z2) in zip(ring, ring[1:]):
            for s in (-1, 1):
                quad = [(cx + s * w * 0.75, u, -1.35), (cx + s * w2 * 0.75, u2, -1.35), (cx + s * w2, u2, z2), (cx + s * w, u, z)]
                p.face(quad if s > 0 else quad[::-1], "wood", lambda q: 0.3 + 0.4 * min(1, max(0, q.z + 1.2)))
                rim = [(cx + s * w, u, z), (cx + s * w2, u2, z2), (cx + s * w2 * 0.86, u2, z2 + 0.04), (cx + s * w * 0.86, u, z + 0.04)]
                p.face(rim if s > 0 else rim[::-1], "wood", 0.9)
            p.face([(cx - w * 0.86, u, z - 0.2), (cx + w * 0.86, u, z - 0.2), (cx + w2 * 0.86, u2, z2 - 0.2), (cx - w2 * 0.86, u2, z2 - 0.2)], "wood", 0.5)
    for x in (-2.95, 2.95):  # rope over a post at the joints
        for y in (-3.15, 3.15):
            pole(p, (x, y, -0.5), (x, y, 0.42), 0.06, "wood", 0.7, 8)
            pole(p, (x, y, 0.2), (x, y, 0.3), 0.085, "rope", 0.9, 8)
    p.save(name)


def mast(name):
    """A bamboo mast out of the water, bound at the deck's edge."""
    fresh()
    p = Piece()
    pole(p, (0, 0, -1.6), (0.03, 0, 3.55), 0.045, "rope", 0.9, 8)
    pole(p, (0, 0, -0.1), (0, 0, 0.12), 0.07, "red", 0.8, 8)
    p.save(name)


def column(name, h=5.4):
    """A red lacquered hall column on a drum of stone, a long banner hung from its bracket."""
    fresh()
    p = Piece()
    pole(p, (0, 0, 0), (0, 0, 0.34), 0.36, "stone", 1.0, 14)
    pole(p, (0, 0, 0.34), (0, 0, h), 0.215, "wood", 1.0, 14)
    for f in p.bm.faces:  # lacquer: the wood's vertex colours turned red
        if p.mats[f.material_index] == "wood":
            for loop in f.loops:
                c = loop[p.col]
                loop[p.col] = (c[0] * 1.5, c[1] * 0.42, c[2] * 0.34, 1)
    p.box((-0.42, -0.32, h - 0.42), (0.42, -0.24, h - 0.3), "wood", 0.5)
    n = 9
    for i in range(n):  # the banner, a little wavy
        z0, z1 = h - 0.42 - 3.0 * i / n, h - 0.42 - 3.0 * (i + 1) / n
        y = lambda z: -0.3 - 0.05 * math.sin(z * 2.6)
        p.face([(-0.36, y(z1), z1), (0.36, y(z1), z1), (0.36, y(z0), z0), (-0.36, y(z0), z0)], "red", 0.75 + 0.25 * math.cos(z0 * 2.6))
    p.save(name)


def upturned(p, x0, x1, y0, y1, z, rise, over, lift, tiles=0.3):
    """A hipped hall roof whose eaves curl up at the corners: tile rolls down each slope, a ridge with fish-tail ends."""
    nx, ny = 30, 6
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    hx, hy = (x1 - x0) / 2 + over, (y1 - y0) / 2 + over
    ridge = hx - hy * 0.8

    def at(s, t, side):  # s along the eave -1..1, t 0 eave..1 ridge, side -1 front / 1 back
        half = hx + (ridge - hx) * t
        curl = lift * max(0.0, abs(s) - 0.55) ** 2 / 0.2025 * (1 - t) ** 2
        return (cx + s * half, cy + side * hy * (1 - t), z + rise * (t ** 1.35) + curl)

    for side in (-1, 1):
        for i in range(nx):
            for j in range(ny):
                q = [at(-1 + 2 * i / nx, j / ny, side), at(-1 + 2 * (i + 1) / nx, j / ny, side), at(-1 + 2 * (i + 1) / nx, (j + 1) / ny, side), at(-1 + 2 * i / nx, (j + 1) / ny, side)]
                p.face(q if side < 0 else q[::-1], "roof", 0.8)
                p.face([(a, b, c - 0.1) for a, b, c in (q[::-1] if side < 0 else q)], "wood", 0.35)
        k = int(2 * hx / tiles)
        for i in range(k + 1):
            s = -1 + 2 * i / k
            for j in range(ny):
                a, b = at(s, j / ny, side), at(s, (j + 1) / ny, side)
                pole(p, (a[0], a[1], a[2] + 0.02), (b[0], b[1], b[2] + 0.02), 0.055, "roof", 1.05, 5)
    for sx in (-1, 1):  # the short slopes at the ends
        for j in range(ny):
            f0, f1 = at(sx, j / ny, -1), at(sx, (j + 1) / ny, -1)
            b0, b1 = at(sx, j / ny, 1), at(sx, (j + 1) / ny, 1)
            q = [f0, b0, b1, f1]
            p.face(q if sx > 0 else q[::-1], "roof", 0.6)
            pole(p, f0, f1, 0.09, "roof", 0.5, 6)
    top = z + rise
    p.box((cx - ridge, cy - 0.12, top - 0.06), (cx + ridge, cy + 0.12, top + 0.3), "roof", 0.45)
    for sx in (-1, 1):
        for i in range(5):
            u = i / 4
            p.box((cx + sx * (ridge + 0.1 - 0.5 * u) - 0.09, cy - 0.07, top + 0.25 + 0.6 * math.sin(u * 1.5) * (1 - 0.35 * u)), (cx + sx * (ridge + 0.1 - 0.5 * u) + 0.09, cy + 0.07, top + 0.5 + 0.6 * math.sin(u * 1.5)), "ink", 1.0)


def stage(name):
    """祠堂戏台: a stage on carved posts, open in front under a curled roof, a painted screen, two doors for the players."""
    fresh()
    p = Piece()
    W, D, H = 11.0, 5.6, 1.25
    x0, x1 = -W / 2, W / 2
    p.box((x0, 0, 0), (x1, D, 0.18), "stone", 0.9)
    p.box((x0 + 0.1, 0.1, 0.18), (x1 - 0.1, D, H - 0.16), "wood", 0.34)
    n = 11
    for i in range(n):  # carved panels under the boards
        a, b = x0 + 0.2 + (W - 0.4) * i / n, x0 + 0.2 + (W - 0.4) * (i + 1) / n
        lattice(p, a + 0.09, b - 0.09, 0.06, 0.34, H - 0.3, 5, 4, deep=0.04)
    p.box((x0 - 0.12, -0.16, H - 0.16), (x1 + 0.12, D, H), "wood", 0.8)
    top = 5.1
    for x in (x0 + 0.35, x0 + 3.1, x1 - 3.1, x1 - 0.35):
        for y in (0.25, D - 0.4):
            pole(p, (x, y, H), (x, y, H + 0.2), 0.24, "stone", 1.0, 12)
            pole(p, (x, y, H + 0.2), (x, y, top), 0.15, "wood", 0.8, 12)
    for z, h, y in ((top - 0.62, 0.4, 0.13), (top - 0.12, 0.3, 0.05)):  # two beams, the lower one carved
        p.box((x0, y, z), (x1, y + 0.26, z + h), "wood", 0.62)
    m = 24
    for i in range(m):
        x = x0 + W * (i + 0.5) / m
        p.box((x - 0.12, 0.05, top - 0.98 + 0.12 * abs(math.sin(i * 1.7))), (x + 0.12, 0.16, top - 0.62), "wood", 0.5 + 0.25 * (i % 2))
        p.box((x - 0.05, -0.55, top + 0.12), (x + 0.05, 0.3, top + 0.3), "wood", 0.45)  # brackets under the eave
    for i in range(27):  # a low rail with a gap in the middle
        x = x0 + 0.5 + (W - 1.0) * i / 26
        if abs(x) > 1.6:
            p.box((x - 0.03, -0.04, H), (x + 0.03, 0.02, H + 0.5), "wood", 0.55)
    for a, b in ((x0 + 0.35, -1.6), (1.6, x1 - 0.35)):
        p.box((a, -0.07, H + 0.5), (b, 0.05, H + 0.58), "wood", 0.75)
    back = D - 0.7
    p.box((x0 + 0.3, back, H), (x1 - 0.3, back + 0.12, top), "wood", 0.42)
    for a, b in ((-2.6, -1.35), (-1.25, 0), (0, 1.25), (1.35, 2.6)):
        lattice(p, a + 0.08, b - 0.08, back - 0.05, H + 0.5, top - 0.9, 6, 12)
    for s in (-1, 1):  # 出将 入相: the doors, red cloth in them
        c = s * 3.85
        p.box((c - 0.75, back - 0.08, H), (c + 0.75, back, H + 2.35), "wood", 0.7)
        p.box((c - 0.55, back - 0.12, H), (c + 0.55, back - 0.07, H + 2.1), "red", 0.9)
    p.box((-1.9, 0.0, top - 0.52), (1.9, 0.08, top + 0.02), "ink", 1.0)  # the board where its name is written (a sign)
    for i in range(5):  # steps up the middle
        p.box((-1.5, -0.32 * (5 - i), 0), (1.5, -0.32 * (4 - i), H * (i + 1) / 5.6), "stone", 1.0)
    upturned(p, x0, x1, 0.0, D, top + 0.25, 2.1, 1.15, 1.25)
    p.save(name)


def gate(name):
    """牌楼: a stone memorial arch of three bays across the lane's back line, tiers of small roofs."""
    fresh()
    p = Piece()
    for x, h in ((-3.6, 4.3), (-1.5, 5.6), (1.5, 5.6), (3.6, 4.3)):
        p.box((x - 0.24, -0.24, 0), (x + 0.24, 0.24, h), "stone", 1.0)
        p.box((x - 0.42, -0.6, 0), (x + 0.42, 0.6, 0.5), "stone", 0.85)
    for x0, x1, zs in ((-3.6, -1.5, (3.0, 3.75)), (1.5, 3.6, (3.0, 3.75)), (-1.5, 1.5, (3.7, 4.35, 5.05))):
        for z in zs:
            p.box((x0, -0.17, z), (x1, 0.17, z + 0.36), "stone", 0.92)
        p.box((x0 + 0.2, -0.1, zs[0] + 0.36), (x1 - 0.2, 0.1, zs[-1]), "stone", 0.72)
        top = zs[-1] + 0.36
        upturned(p, x0 + 0.1, x1 - 0.1, -0.2, 0.2, top, 0.55, 0.42, 0.4, tiles=0.22)
    p.save(name)


if __name__ == "__main__":
    rack("lt_rack", 3)
    bundle("lt_bamboo", 8)
    deck("lt_deck_a", 21)
    deck("lt_deck_b", 34)
    mast("lt_mast")
    column("lt_column")
    stage("lt_stage")
    gate("lt_gate")
