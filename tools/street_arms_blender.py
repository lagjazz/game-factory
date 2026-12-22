"""The things people in SEALBREAKER pick up and swing: arm_pole, arm_bamboo, arm_bench, arm_umbrella, arm_spear (.glb).

blender -b --python-exit-code 3 -P tools/street_arms_blender.py -- OUT_DIR POLE.glb STOOL.glb

Each lies along +z with the fist at the origin and the business end up; lengths match kits/web/brawler/arms.js (len: past
the fist). POLE and STOOL are the old-town pack's carrying pole and stool, turned and scaled; the rest are built here.
"""
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

OUT, POLE, STOOL = (Path(p) for p in sys.argv[sys.argv.index("--") + 1:][:3])
OUT.mkdir(parents=True, exist_ok=True)
rnd = random.Random(5)


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgb, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value, b.inputs["Roughness"].default_value, b.inputs["Metallic"].default_value = (*rgb, 1), rough, metal
    return m


def lathe(name, rings, m, sides=10, tint=None):
    """A solid of revolution about z through [(z, radius)]."""
    verts, faces = [], []
    for z, r in rings:
        verts += [(r * math.cos(2 * math.pi * k / sides), r * math.sin(2 * math.pi * k / sides), z) for k in range(sides)]
    for i in range(len(rings) - 1):
        faces += [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k) for k in range(sides)]
    faces += [tuple(range(sides))[::-1], tuple(range((len(rings) - 1) * sides, len(rings) * sides))]
    return solid(name, verts, faces, m)


def solid(name, verts, faces, m, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def one_surface(meshes):
    """Every plain colour into the vertices and one material over all: a weapon is one draw."""
    m = mat("arm", (1, 1, 1), 0.5)
    b = m.node_tree.nodes["Principled BSDF"]
    vc = m.node_tree.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    m.node_tree.links.new(vc.outputs["Color"], b.inputs["Base Color"])
    for o in meshes:
        colours = [s.material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value[:] for s in o.material_slots]
        layer = o.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        for p in o.data.polygons:
            for k in p.loop_indices:
                layer.data[k].color = colours[p.material_index]
            p.material_index = 0
        o.data.materials.clear()
        o.data.materials.append(m)


def save(name):
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not any(n.type == "TEX_IMAGE" for o in meshes for s in o.material_slots for n in s.material.node_tree.nodes):
        one_surface(meshes)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    zs = [v.co.z for v in o.data.vertices]
    bpy.ops.export_scene.gltf(filepath=str(OUT / f"{name}.glb"), export_format="GLB", use_selection=True, export_yup=False, export_vertex_color="ACTIVE")
    print("ARM", name, round(min(zs), 2), round(max(zs), 2), len(o.data.polygons))


def bamboo():
    fresh()
    skin, node = mat("bamboo", (0.42, 0.40, 0.12), 0.45), mat("bamboo_node", (0.30, 0.25, 0.09), 0.6)
    z, rings, knots = -0.95, [], []
    while z < 1.35:
        r = 0.021 - 0.004 * (z + 0.95) / 2.3
        step = min(rnd.uniform(0.24, 0.32), 1.35 - z)
        rings += [(z, r), (z + step - 0.012, r * 0.96)]
        knots.append((z + step, r * 1.18))
        z += step
    lathe("skin", rings, skin)
    for k, r in knots:
        lathe("node", [(k - 0.014, r * 0.8), (k - 0.004, r), (k + 0.004, r), (k + 0.014, r * 0.8)], node)
    save("arm_bamboo")


def umbrella():
    """Oiled paper, folded: pleats round a bamboo shaft, a red band, ribs' ends at the rim, a crook of a handle."""
    fresh()
    paper, band, wood = mat("oilpaper", (0.42, 0.035, 0.03), 0.5), mat("band", (0.55, 0.42, 0.2), 0.7), mat("shaft", (0.23, 0.13, 0.06), 0.5)
    n = 24
    prof = [(0.70, 0.012), (0.66, 0.03), (0.52, 0.042), (0.30, 0.052), (0.06, 0.058), (0.04, 0.05)]
    verts, faces = [], []
    for z, r in prof:
        verts += [(r * (1.12 if k % 2 else 0.78) * math.cos(2 * math.pi * k / n), r * (1.12 if k % 2 else 0.78) * math.sin(2 * math.pi * k / n), z) for k in range(n)]
    for i in range(len(prof) - 1):
        faces += [(i * n + k, (i + 1) * n + k, (i + 1) * n + (k + 1) % n, i * n + (k + 1) % n) for k in range(n)]
    solid("folds", verts, faces, paper, smooth=False)
    lathe("band", [(0.27, 0.056), (0.29, 0.06), (0.31, 0.056)], band, 14)
    lathe("shaft", [(-0.34, 0.013), (-0.32, 0.016), (-0.1, 0.015), (0.05, 0.012), (0.74, 0.011), (0.76, 0.006)], wood)
    save("arm_umbrella")


def spear():
    """White wax wood, a leaf blade, a red tassel under it."""
    fresh()
    wax, steel, red, brass = mat("waxwood", (0.52, 0.38, 0.2), 0.5), mat("steel", (0.62, 0.64, 0.66), 0.28, 1.0), mat("tassel", (0.5, 0.02, 0.02), 0.85), mat("brass", (0.6, 0.42, 0.14), 0.35, 1.0)
    lathe("wood", [(-0.95, 0.014), (-0.9, 0.019), (0.0, 0.018), (1.16, 0.014)], wax)
    lathe("collar", [(1.13, 0.017), (1.15, 0.024), (1.2, 0.022), (1.22, 0.013)], brass)
    pts = [(1.2, 0.012), (1.25, 0.04), (1.3, 0.043), (1.4, 0.026), (1.47, 0.0)]
    verts = [p for z, w in pts for p in ((-w, 0, z), (0, 0.009 if w else 0, z), (w, 0, z), (0, -0.009 if w else 0, z))]
    solid("blade", verts, [(i * 4 + k, i * 4 + (k + 1) % 4, (i + 1) * 4 + (k + 1) % 4, (i + 1) * 4 + k) for i in range(len(pts) - 1) for k in range(4)], steel, smooth=False)
    for k in range(34):
        a, r = 2 * math.pi * k / 34 + rnd.uniform(-0.1, 0.1), rnd.uniform(0.035, 0.075)
        c, s, z0, z1 = math.cos(a), math.sin(a), 1.15, 1.15 - rnd.uniform(0.13, 0.2)
        t = Vector((-s, c, 0)) * 0.006
        a0, a1, a2 = Vector((c * 0.018, s * 0.018, z0)), Vector((c * r * 0.8, s * r * 0.8, (z0 + z1) / 2 + 0.02)), Vector((c * r, s * r, z1))
        solid("hair", [a0 - t, a0 + t, a1 - t, a1 + t, a2], [(0, 1, 3, 2), (2, 3, 4), (2, 3, 1, 0), (4, 3, 2)], red)
    save("arm_spear")


def blade():
    """柳叶刀, one of a pair: a broad curved blade, a disc of a guard, red cloth at the pommel."""
    fresh()
    steel, brass, grip, red = mat("steel", (0.6, 0.62, 0.64), 0.25, 1.0), mat("brass", (0.6, 0.42, 0.14), 0.35, 1.0), mat("grip", (0.16, 0.05, 0.04), 0.8), mat("cloth", (0.55, 0.03, 0.02), 0.9)
    lathe("grip", [(-0.1, 0.014), (-0.08, 0.017), (0.07, 0.016)], grip)
    lathe("guard", [(0.065, 0.02), (0.075, 0.06), (0.085, 0.06), (0.095, 0.02)], brass, 14)
    n, verts = 9, []
    for i in range(n + 1):
        t = i / n
        z, back = 0.09 + 0.57 * t, -0.018 + 0.05 * t * t
        w = 0.042 + 0.03 * math.sin(t * 2.3) if i < n else 0.0
        verts += [(back, 0.004, z), (back, -0.004, z), (back + w, 0.0, z - (0.05 * t if i < n else 0))]
    solid("blade", verts, [(i * 3 + a, i * 3 + b, (i + 1) * 3 + b, (i + 1) * 3 + a) for i in range(n) for a, b in ((0, 1), (1, 2), (2, 0))], steel, smooth=False)
    for s in (-1, 1):
        a = [Vector((s * 0.004, 0.0, -0.1)), Vector((s * 0.03, 0.02, -0.2)), Vector((s * 0.05, -0.01, -0.3))]
        solid("cloth", [a[0] + Vector((0.012, 0, 0)), a[0] - Vector((0.012, 0, 0)), a[1] + Vector((0.018, 0, 0)), a[1] - Vector((0.018, 0, 0)), a[2] + Vector((0.02, 0, 0)), a[2] - Vector((0.02, 0, 0))],
              [(0, 1, 3, 2), (2, 3, 5, 4), (2, 3, 1, 0), (4, 5, 3, 2)], red)
    save("arm_blades")


def borrowed(src, name, lo, hi, flip=False):
    """A pack's model with its long side turned to z, from lo to hi."""
    fresh()
    bpy.ops.import_scene.gltf(filepath=str(src))
    ms = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in ms:
        w = o.matrix_world.copy()
        o.parent = None
        o.data.transform(w)
        o.matrix_world = Matrix()
    pts = [v.co for o in ms for v in o.data.vertices]
    a, b = (Vector([f(p[k] for p in pts) for k in range(3)]) for f in (min, max))
    long = max(range(3), key=lambda k: b[k] - a[k])
    turn = [Matrix.Rotation(-math.pi / 2, 4, "Y"), Matrix.Rotation(math.pi / 2, 4, "X"), Matrix()][long]
    k = (hi - lo) / (b[long] - a[long])
    for o in ms:
        o.data.transform(Matrix.Translation((0, 0, (lo + hi) / 2)) @ Matrix.Scale(k, 4) @ turn @ Matrix.Translation(-(a + b) / 2))
    for o in [o for o in bpy.data.objects if o.type != "MESH"]:
        bpy.data.objects.remove(o)
    save(name)


bamboo()
umbrella()
spear()
blade()
borrowed(POLE, "arm_pole", -0.85, 0.95)
borrowed(STOOL, "arm_bench", -0.32, 0.56)
