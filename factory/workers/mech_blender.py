"""Runs inside Blender: a rigged machine and its motions (FBX files from gf ue-export) -> one GLB with named clips.

blender -b -P mech_blender.py -- JOB.json   (written by factory/workers/mech.py)"""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Vector

JOB = json.loads(Path(sys.argv[sys.argv.index("--") + 1]).read_text(encoding="utf-8"))


def imported(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def material(name, spec):
    """base, normal (already OpenGL's way round), orm (R shade, G roughness, B metal), glow."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")

    def image(key, data):
        node = t.nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(spec[key])
        if data:
            node.image.colorspace_settings.name = "Non-Color"
        return node.outputs["Color"]

    if "base" in spec:
        t.links.new(image("base", False), b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = [*spec.get("color", [0.3, 0.3, 0.32]), 1]
    if "normal" in spec:
        n = t.nodes.new("ShaderNodeNormalMap")
        t.links.new(image("normal", True), n.inputs["Color"])
        t.links.new(n.outputs["Normal"], b.inputs["Normal"])
    if "orm" in spec:
        s = t.nodes.new("ShaderNodeSeparateColor")
        t.links.new(image("orm", True), s.inputs["Color"])
        t.links.new(s.outputs["Green"], b.inputs["Roughness"])
        t.links.new(s.outputs["Blue"], b.inputs["Metallic"])
    else:
        b.inputs["Roughness"].default_value = spec.get("rough", 0.5)
        b.inputs["Metallic"].default_value = spec.get("metal", 0.6)
    if "glow" in spec:
        t.links.new(image("glow", False), b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = 1.0
    return m


def dress(meshes, mats):
    made = {k: material(k, v) for k, v in mats.items()}
    for o in meshes:
        for slot in o.material_slots:
            key = next((k for k in made if slot.material and slot.material.name.startswith(k)), None) or next(iter(made))
            slot.material = made[key]


def box(meshes):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    return [min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    new = imported(JOB["mesh"])
    rig = next((o for o in new if o.type == "ARMATURE"), None)  # none: a thing that stands still
    meshes = [o for o in new if o.type == "MESH"]
    for o in list(meshes):
        if any(o.name.startswith(d) for d in JOB.get("drop", [])):
            meshes.remove(o)
            bpy.data.objects.remove(o)
    if rig and rig.animation_data:
        rig.animation_data_clear()
    for add in JOB.get("add", []):  # a gun or a rack on a bone
        for o in [o for o in imported(add["mesh"]) if o.type == "MESH"]:
            bone = rig.pose.bones[add["bone"]]
            place = Matrix.Translation(Vector(add.get("at", [0, 0, 0]))) @ Euler([v * 3.14159265 / 180 for v in add.get("turn", [0, 0, 0])]).to_matrix().to_4x4()
            o.parent = None
            o.matrix_world = Matrix.Translation(rig.matrix_world @ bone.head) @ place @ Matrix.Scale(o.matrix_world.to_scale().x * add.get("size", 1), 4)
            bpy.context.view_layer.update()
            o.data.transform(rig.matrix_world.inverted() @ o.matrix_world)
            o.matrix_world = rig.matrix_world
            o.parent = rig
            o.matrix_parent_inverse = Matrix.Identity(4)
            o.matrix_basis = Matrix.Identity(4)
            g = o.vertex_groups.new(name=add["bone"])
            g.add(range(len(o.data.vertices)), 1.0, "REPLACE")
            o.modifiers.new("rig", "ARMATURE").object = rig
            meshes.append(o)
    for o in meshes:  # a scanner's cone of light and the like
        gone = {i for i, m in enumerate(o.data.materials) if m and any(m.name.startswith(d) for d in JOB.get("drop_materials", []))}
        if gone:
            import bmesh

            b = bmesh.new()
            b.from_mesh(o.data)
            bmesh.ops.delete(b, geom=[f for f in b.faces if f.material_index in gone], context="FACES")
            b.to_mesh(o.data)
            b.free()
    dress(meshes, JOB["materials"])
    total = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    if total > JOB["tris"]:
        for o in meshes:
            d = o.modifiers.new("few", "DECIMATE")
            d.ratio = JOB["tris"] / total
            bpy.context.view_layer.objects.active = o
            while o.modifiers[0].name != "few":
                bpy.ops.object.modifier_move_up(modifier="few")
            bpy.ops.object.modifier_apply(modifier="few")
    # the motions, each on a track of its own
    if rig:
        rig.animation_data_create()
    names = {b.name for b in rig.data.bones} if rig else set()
    for clip, path in JOB["clips"].items():
        parts = imported(path)
        src = next(o for o in parts if o.type == "ARMATURE")
        action = src.animation_data.action if src.animation_data else None
        if not action:
            raise SystemExit(f"{path}: no motion")
        shared = names & {b.name for b in src.data.bones}
        if len(shared) < len(names) * 0.6:
            raise SystemExit(f"{path}: another skeleton ({len(shared)} of {len(names)} bones)")
        action.name = clip
        slot = src.animation_data.action_slot
        track = rig.animation_data.nla_tracks.new()
        track.name = clip
        strip = track.strips.new(clip, int(action.frame_range[0]), action)
        strip.action_slot = slot
        for o in parts:
            bpy.data.objects.remove(o)
        print("CLIP", clip, round((action.frame_range[1] - action.frame_range[0]) / bpy.context.scene.render.fps, 2), "s")
    # standing on the ground, facing +Z of the browser (-Y here), as tall as asked
    lo, hi = box(meshes)
    size = JOB["height"] / (hi[2] - lo[2]) if JOB["height"] else 1.0
    root = bpy.data.objects.new("machine", None)
    bpy.context.scene.collection.objects.link(root)
    for o in [o for o in bpy.data.objects if o.parent is None and o is not root]:
        o.parent = root
    cx, cy = (0, 0) if JOB.get("own_centre") else ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2)
    turn = Matrix.Rotation(JOB.get("turn", 0) * 3.14159265 / 180, 4, "Z")
    root.matrix_world = turn @ Matrix.Scale(size, 4) @ Matrix.Translation(Vector((-cx, -cy, -lo[2])))
    print("SIZE", [round((b - a) * size, 2) for a, b in zip(lo, hi, strict=True)], "tris", sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons))
    bpy.ops.export_scene.gltf(filepath=JOB["out"], export_animation_mode="NLA_TRACKS", export_yup=True, export_skins=True, export_def_bones=False, export_force_sampling=True, export_optimize_animation_size=True, export_tangents=False)


main()
