"""Runs inside Blender (see rigify_mixamo.py): a Rigify character .blend -> a light GLB on the Mixamo skeleton.

argv after --: the job as JSON, and the folder holding rigify_names.py.
"""
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1 :]
JOB = json.loads(ARGS[0])
sys.path.insert(0, ARGS[1])
from rigify_names import MIXAMO_PARENT, chains, mixamo_for

bpy.ops.wm.open_mainfile(filepath=JOB["src"], load_ui=False, use_scripts=False)  # never run a script a file carries


def skinned_mesh():
    """The character: the mesh with the most faces that an armature moves."""
    found = []
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        # a Rigify file also keeps the metarig, which deforms nothing: take the armature with the DEF- bones
        rigs = [m.object for m in o.modifiers if m.type == "ARMATURE" and m.object]
        if o.parent and o.parent.type == "ARMATURE":
            rigs.append(o.parent)
        rigs = [r for r in rigs if any(b.name.startswith("DEF-") for b in r.data.bones)]
        if rigs and o.vertex_groups:
            found.append((len(o.data.polygons), o, rigs[0]))
    if not found:
        raise SystemExit("no mesh moved by a Rigify armature (one with DEF- bones)")
    _, mesh, rig = max(found, key=lambda t: t[0])
    return mesh, rig


def target_of(rig, name):
    """The Mixamo bone that takes the weights of the Rigify bone `name`, walking up its parents."""
    b = rig.data.bones.get(name)
    while b is not None:
        t = mixamo_for(b.name)
        if t:
            return t
        b = b.parent
    return mixamo_for(name)


mesh, rig = skinned_mesh()
W = rig.matrix_world
deform = [b.name for b in rig.data.bones if b.name.startswith("DEF-")]
pieces = chains(deform)

# 1. fewer faces (the shape keys must go first, or no modifier can be applied)
bpy.context.view_layer.objects.active = mesh
for o in bpy.context.view_layer.objects:
    o.select_set(o is mesh)
if mesh.data.shape_keys:
    mesh.shape_key_clear()
faces_before = len(mesh.data.polygons)
if faces_before > JOB["faces"]:
    dec = mesh.modifiers.new("dec", "DECIMATE")
    dec.ratio = JOB["faces"] / faces_before
    bpy.ops.object.modifier_move_to_index(modifier="dec", index=0)
    bpy.ops.object.modifier_apply(modifier="dec")

# 2. the Mixamo skeleton, standing where the Rigify deform bones stand
heads = {k: W @ rig.data.bones[a].head_local for k, (a, _) in pieces.items()}
tails = {k: W @ rig.data.bones[b].tail_local for k, (_, b) in pieces.items()}
arm_data = bpy.data.armatures.new("Armature")
arm = bpy.data.objects.new("Armature", arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
for o in bpy.context.view_layer.objects:
    o.select_set(o is arm)
bpy.ops.object.mode_set(mode="EDIT")
made = {}
for name, parent in MIXAMO_PARENT.items():  # parents come before children in this order
    if name not in heads:
        continue
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail = heads[name], tails[name]
    if (eb.tail - eb.head).length < 1e-4:
        eb.tail = eb.head + Vector((0, 0, 0.05))
    p = parent
    while p is not None and p not in made:
        p = MIXAMO_PARENT[p]
    if p:
        eb.parent = made[p]
        eb.use_connect = False
    made[name] = eb
bpy.ops.object.mode_set(mode="OBJECT")

# 3. the weights: each vertex's Rigify weights summed into Mixamo bones, then made to add up to one
group_target = {g.index: target_of(rig, g.name) for g in mesh.vertex_groups}
sums = []
for v in mesh.data.vertices:
    acc = {}
    for g in v.groups:
        t = group_target.get(g.group)
        if t in made and g.weight > 0:
            acc[t] = acc.get(t, 0.0) + g.weight
    sums.append(acc)
for g in list(mesh.vertex_groups):
    mesh.vertex_groups.remove(g)
groups = {name: mesh.vertex_groups.new(name=name) for name in made}
orphans = 0
for i, acc in enumerate(sums):
    total = sum(acc.values())
    if total <= 1e-6:
        acc, total = {"Hips": 1.0}, 1.0
        orphans += 1
    for t, w in acc.items():
        groups[t].add([i], w / total, "REPLACE")

# 4. the mesh hangs from the new skeleton only; everything else goes
world = mesh.matrix_world.copy()
for m in list(mesh.modifiers):
    mesh.modifiers.remove(m)
mesh.parent = None
mesh.matrix_world = world
mod = mesh.modifiers.new("Armature", "ARMATURE")
mod.object = arm
for o in list(bpy.data.objects):
    if o not in (mesh, arm):
        bpy.data.objects.remove(o, do_unlink=True)
mesh.parent = arm
mesh.matrix_parent_inverse = arm.matrix_world.inverted()

# 5. turn to face -Y in Blender (+Z in glTF): the way the toes point
toe = sum(((tails[s + "ToeBase"] if s + "ToeBase" in tails else tails[s + "Foot"]) - heads[s + "Foot"] for s in ("Left", "Right")), Vector())
toe.z = 0
yaw = math.atan2(toe.y, toe.x)
turn = Matrix.Rotation(-math.pi / 2 - yaw, 4, "Z")
arm.matrix_world = turn @ arm.matrix_world
for o in (arm, mesh):
    o.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

# 6. a texture small enough for a browser, carried inside the GLB
for mat in mesh.data.materials:
    if not (mat and mat.use_nodes):
        continue
    for node in mat.node_tree.nodes:
        img = getattr(node, "image", None)
        if img is not None and max(img.size) > JOB["texture"]:
            k = JOB["texture"] / max(img.size)
            img.scale(int(img.size[0] * k), int(img.size[1] * k))
        if img is not None:
            img.pack()

bpy.ops.export_scene.gltf(filepath=JOB["dst"], export_format="GLB", use_selection=True, export_animations=False, export_skins=True)
Path(JOB["report"]).write_text(json.dumps({"faces_before": faces_before, "faces": len(mesh.data.polygons), "bones": sorted(made), "orphans": orphans,
           "turned_deg": round(math.degrees(-math.pi / 2 - yaw), 1)}))
