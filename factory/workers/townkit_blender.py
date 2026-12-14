"""Runs inside Blender (see town_kit.py): the detail pieces of the shooter's town houses, one GLB.

Every piece stands in a wall opening: origin at the opening's centre on the ground, width along +X,
the wall's thickness along Y (outside face at -Y, which is +Z in glTF), up +Z. Sizes follow the
building contract (docs/guides/20-level-layout.md): wall 0.55 m thick, sill top 0.95 m, window and
door heads at 2.13 m, doorway 2 m. UVs are in metres (box projection), so the game's tiling scanned
materials fit any piece. Material names are slots the game fills: paint, wood, glass, concrete, metal.
"""
import json
import math
import random
import sys

import bmesh
import bpy

OUT = sys.argv[sys.argv.index("--") + 1]
T = 0.55  # wall thickness
SILL = 0.95  # top of the wall under a window
HEAD = 2.13  # top of a window or door opening
WIDTHS = (1.2, 1.6, 2.0)
SLOTS = ("paint", "wood", "glass", "concrete", "metal")
rnd = random.Random(7)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return {n: bpy.data.materials.new(n) for n in SLOTS}


MATS = {}


def box(x0, y0, z0, x1, y1, z1, slot, bevel=0.006, rot=None):
    """Axis box between two corners; rot = (angle about Z, pivot x, pivot y) turns it, e.g. an open shutter."""
    me = bpy.data.meshes.new(slot)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x = x0 + (v.co.x + 0.5) * (x1 - x0)
        v.co.y = y0 + (v.co.y + 0.5) * (y1 - y0)
        v.co.z = z0 + (v.co.z + 0.5) * (z1 - z0)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, (x1 - x0) / 3, (y1 - y0) / 3, (z1 - z0) / 3), segments=2, affect="EDGES", profile=0.5)
    if rot:
        a, px, py = rot
        c, s = math.cos(a), math.sin(a)
        for v in bm.verts:
            dx, dy = v.co.x - px, v.co.y - py
            v.co.x, v.co.y = px + dx * c - dy * s, py + dx * s + dy * c
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(slot, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(MATS[slot])
    return ob


def shard(pts, y, slot="glass"):
    """A flat broken pane: polygon in XZ at depth y."""
    me = bpy.data.meshes.new(slot)
    me.from_pydata([(x, y, z) for x, z in pts], [], [list(range(len(pts)))])
    ob = bpy.data.objects.new(slot, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(MATS[slot])
    return ob


def metre_uvs(ob):
    """Box projection in metres: each face takes the plane it faces most."""
    me = ob.data
    uv = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            u, v = [(co.y, co.z), (co.x, co.z), (co.x, co.y)][ax]
            uv.data[li].uv = (u, v)


def finish(name, parts):
    """Join the parts per slot, name the object, keep it for export."""
    by_slot = {}
    for ob in parts:
        by_slot.setdefault(ob.data.materials[0].name, []).append(ob)
    joined = []
    for slot, obs in by_slot.items():
        bpy.ops.object.select_all(action="DESELECT")
        for ob in obs:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = f"{name}_{slot}"
        metre_uvs(ob)
        joined.append(ob)
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    for ob in joined:
        ob.parent = root
    return root


def frame_rect(x0, x1, z0, z1, y, member, depth, slot="paint"):
    """A rectangular frame of square members (outer size)."""
    return [
        box(x0, y - depth / 2, z0, x0 + member, y + depth / 2, z1, slot),
        box(x1 - member, y - depth / 2, z0, x1, y + depth / 2, z1, slot),
        box(x0 + member, y - depth / 2, z0, x1 - member, y + depth / 2, z0 + member, slot),
        box(x0 + member, y - depth / 2, z1 - member, x1 - member, y + depth / 2, z1, slot),
    ]


def broken_panes(x0, x1, z0, z1, y, keep):
    """Glass left in a sash: a few jagged shards along the edges, the middle blown out."""
    out = []
    w, h = x1 - x0, z1 - z0
    if keep > 0.8:  # whole pane
        return [shard([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y)]
    for corner in ((x0, z0, 1, 1), (x1, z0, -1, 1), (x1, z1, -1, -1), (x0, z1, 1, -1)):
        if rnd.random() > keep + 0.25:
            continue
        cx, cz, sx, sz = corner
        a, b = w * (0.25 + rnd.random() * 0.45), h * (0.2 + rnd.random() * 0.4)
        mid = (cx + sx * a * (0.3 + rnd.random() * 0.3), cz + sz * b * (0.3 + rnd.random() * 0.3))
        out.append(shard([(cx, cz), (cx + sx * a, cz), mid, (cx, cz + sz * b)][:: sx * sz], y))
    return out


def window(w):
    """Sill slab, a painted casement frame with a mullion and transom, some glass left."""
    parts = [box(-w / 2 - 0.1, -T / 2 - 0.06, SILL - 0.03, w / 2 + 0.1, T / 2 + 0.02, SILL + 0.04, "concrete", 0.01)]
    y = -0.06  # the frame sits a little outside the wall's middle
    m, d = 0.07, 0.09
    parts += frame_rect(-w / 2, w / 2, SILL + 0.04, HEAD, y, m, d)
    trans = SILL + 0.04 + (HEAD - SILL - 0.04) * 0.72
    parts.append(box(-w / 2 + m, y - d / 2, trans - m / 2, w / 2 - m, y + d / 2, trans + m / 2, "paint"))
    parts.append(box(-m / 2, y - d / 2, SILL + 0.04 + m, m / 2, y + d / 2, trans - m / 2, "paint"))
    for a, b in ((-w / 2 + m, -m / 2), (m / 2, w / 2 - m)):
        parts += broken_panes(a, b, SILL + 0.04 + m, trans - m / 2, y, rnd.random())
    parts += broken_panes(-w / 2 + m, w / 2 - m, trans + m / 2, HEAD - m, y, rnd.random())
    return finish(f"window_{round(w * 100)}", parts)


def shutters(w):
    """Two louvred wooden shutters hinged on the outside face, swung open against the wall (one hanging)."""
    parts = []
    face = -T / 2
    h = HEAD - SILL - 0.06
    for side in (-1, 1):
        leaf = w / 2
        hinge = side * w / 2
        x0, x1 = (hinge - leaf, hinge) if side > 0 else (hinge, hinge + leaf)
        # swung round the hinge to lie against the wall outside the opening; one hangs a little open
        rot = (side * math.radians(172 if side > 0 else 150), hinge, face - 0.05)
        z0 = SILL + 0.04
        stile = 0.05
        parts += [
            box(x0, face - 0.05, z0, x0 + stile, face - 0.02, z0 + h, "wood", 0.004, rot),
            box(x1 - stile, face - 0.05, z0, x1, face - 0.02, z0 + h, "wood", 0.004, rot),
            box(x0, face - 0.05, z0, x1, face - 0.02, z0 + stile, "wood", 0.004, rot),
            box(x0, face - 0.05, z0 + h - stile, x1, face - 0.02, z0 + h, "wood", 0.004, rot),
        ]
        z = z0 + stile + 0.03
        while z < z0 + h - stile - 0.04:  # the louvres
            parts.append(box(x0 + stile, face - 0.045, z, x1 - stile, face - 0.025, z + 0.035, "wood", 0.0, rot))
            z += 0.06
    return finish(f"shutters_{round(w * 100)}", parts)


def door(w=2.0):
    """A concrete door surround on the outside, a worn step, and a steel frame in the reveal."""
    parts = []
    face = -T / 2
    band = 0.14
    parts += [
        box(-w / 2 - band, face - 0.035, 0.0, -w / 2, face + 0.01, HEAD, "concrete", 0.01),
        box(w / 2, face - 0.035, 0.0, w / 2 + band, face + 0.01, HEAD, "concrete", 0.01),
        box(-w / 2 - band - 0.04, face - 0.05, HEAD, w / 2 + band + 0.04, face + 0.01, HEAD + 0.2, "concrete", 0.012),
        box(-w / 2 - 0.05, face - 0.32, 0.0, w / 2 + 0.05, face + 0.02, 0.16, "concrete", 0.015),
    ]
    parts += [
        box(-w / 2, -0.04, 0.0, -w / 2 + 0.05, 0.04, HEAD, "metal", 0.004),
        box(w / 2 - 0.05, -0.04, 0.0, w / 2, 0.04, HEAD, "metal", 0.004),
        box(-w / 2, -0.04, HEAD - 0.05, w / 2, 0.04, HEAD, "metal", 0.004),
    ]
    return finish(f"door_{round(w * 100)}", parts)


def balcony(w):
    """An upper-floor balcony: a concrete slab out from the wall's outside face, a steel railing, a broken corner.

    Its origin is on the upper floor (2.8 m up the house), like the window above it.
    """
    face = -T / 2
    out = 1.0
    parts = [box(-w / 2 - 0.3, face - out, -0.02, w / 2 + 0.3, face + 0.02, 0.14, "concrete", 0.012)]
    parts.append(box(-w / 2 - 0.3, face - out, -0.16, w / 2 + 0.3, face - out + 0.06, -0.02, "concrete", 0.008))  # the drip edge
    rail = 0.95
    x0, x1 = -w / 2 - 0.25, w / 2 + 0.25
    y = face - out + 0.06
    parts += [box(x0, y - 0.02, rail, x1, y + 0.02, rail + 0.04, "metal", 0.004)]
    for xs, ya, yb in ((x0, y, face), (x1, y, face)):
        parts.append(box(xs - 0.02, ya - 0.02, rail, xs + 0.02, yb, rail + 0.04, "metal", 0.004))
    x = x0
    bent = rnd.uniform(x0 + 0.4, x1 - 0.4)
    while x <= x1 + 1e-6:  # bars; a few near one spot bent out by a blast
        lean = 0.12 if abs(x - bent) < 0.25 else 0.0
        parts.append(box(x - 0.012, y - 0.012 - lean, 0.14, x + 0.012, y + 0.012 - lean, rail, "metal", 0.0))
        x += 0.13
    for xs in (x0, x1):
        parts.append(box(xs - 0.012, y - 0.012, 0.14, xs + 0.012, face, 0.17, "metal", 0.0))
    return finish(f"balcony_{round(w * 100)}", parts)


def main():
    global MATS
    MATS = reset()
    made = [window(w) for w in WIDTHS] + [shutters(w) for w in WIDTHS] + [balcony(w) for w in WIDTHS] + [door(2.0)]
    info = {}
    for root in made:
        tris = sum(sum(len(p.vertices) - 2 for p in ch.data.polygons) for ch in root.children)
        info[root.name] = {"tris": tris, "slots": sorted(ch.data.materials[0].name for ch in root.children)}
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/kit.glb", export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_materials="EXPORT")
    with open(f"{OUT}/kit.json", "w") as f:
        json.dump(info, f, indent=1)


main()
