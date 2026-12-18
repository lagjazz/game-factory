"""Runs inside Blender (see unity_model.py): one model from a Unity pack -> GLB with its textures, in metres, on the ground.

argv after --: the job JSON file.
"""
import json
import re
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

JOB = json.loads(Path(sys.argv[sys.argv.index("--") + 1]).read_text(encoding="utf-8"))
SKIN = JOB.get("skin", 1)
IMAGES = {}
BUILT = {}  # materials made here; the FBX's own may carry the same names and must not be reused


def key(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def remapped(slot, remap):
    """unity_model.remapped (tested there; Blender cannot import the factory)."""
    if slot in remap:
        return remap[slot]
    keys = {key(k): v for k, v in remap.items()}
    k = key(re.sub(r"\.\d+$", "", slot))
    if k in keys:
        return keys[k]
    starts = [rk for rk in keys if len(rk) >= 6 and k.startswith(rk)]
    return keys[max(starts, key=len)] if starts else None


def load(src):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = src.suffix.lower()
    if ext == ".fbx":
        try:  # the new importer places 3ds Max parts right; the old one is the fallback
            bpy.ops.wm.fbx_import(filepath=str(src))
        except (AttributeError, RuntimeError):
            bpy.ops.import_scene.fbx(filepath=str(src))
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(src))
    else:
        bpy.ops.wm.obj_import(filepath=str(src))


def image(path, colour):
    if path in IMAGES:
        return IMAGES[path]
    img = bpy.data.images.load(path)
    if not colour:
        img.colorspace_settings.name = "Non-Color"
    if max(img.size) > JOB["texture"]:
        k = JOB["texture"] / max(img.size)
        img.scale(max(1, int(img.size[0] * k)), max(1, int(img.size[1] * k)))
    img.pack()
    IMAGES[path] = img
    return img


def material(look):
    name = look["name"]
    if name in BUILT:
        return BUILT[name]
    mat = bpy.data.materials.new(name)
    BUILT[name] = mat
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    colour = look.get("color") or [1, 1, 1, 1]
    bsdf.inputs["Base Color"].default_value = colour
    bsdf.inputs["Roughness"].default_value = 0.8
    if look.get("albedo"):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image(look["albedo"], True)
        out = tex.outputs["Color"]
        if colour[:3] != [1, 1, 1]:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            nt.links.new(out, mix.inputs["A"])
            mix.inputs["B"].default_value = colour
            out = mix.outputs["Result"]
        nt.links.new(out, bsdf.inputs["Base Color"])
    if look.get("normal"):
        nm = nt.nodes.new("ShaderNodeNormalMap")
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image(look["normal"], False)
        nt.links.new(tex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if look.get("rough"):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image(look["rough"], False)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Roughness"])
    return mat


def by_slot(slot_name):
    """The model's own remap first, then the rule of unity_model._by_slot: the same name, else the name plus _skinN."""
    name = remapped(slot_name, JOB.get("remap", {}))
    if name:
        return JOB["materials"].get(name)
    k = key(slot_name)
    name = JOB["match"].get(k) or JOB["match"].get(f"{k}skin{SKIN}")
    return JOB["materials"].get(name) if name else None


def dress(ob, looks):
    if not ob.material_slots and looks and looks[0]:  # a mesh with no slot that its prefab still gives a material
        ob.data.materials.append(None)
    used, hidden = 0, set()
    for i, slot in enumerate(ob.material_slots):
        look = looks[i] if i < len(looks) and looks[i] else by_slot(slot.material.name if slot.material else slot.name)
        if look:
            slot.material = material(look)
            used += 1
            if look.get("hidden"):
                hidden.add(i)
    if hidden:  # see-through films (marked hidden in ue_meta): drop their faces rather than draw them opaque
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in hidden], context="FACES_ONLY")
        bm.to_mesh(ob.data)
        bm.free()
    return used


src = Path(JOB["src"])
load(src)
want = JOB["parts"]
shapes = {b.custom_shape for a in bpy.data.objects if a.type == "ARMATURE" for b in a.pose.bones if b.custom_shape}
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o not in shapes]  # bone display shapes are not parts
if want:
    keys = {key(p): p for p in want}
    keep = [o for o in meshes if key(o.name) in keys or key(re.sub(r"\.\d+$", "", o.name)) in keys]
else:
    keep = [o for o in meshes if not re.search(r"_LOD[1-9]", o.name)] or meshes
found = {keys[key(re.sub(r"\.\d+$", "", o.name))] for o in keep} if want else set()
for o in meshes:
    if o not in keep:
        bpy.data.objects.remove(o, do_unlink=True)
for o in [o for o in bpy.data.objects if o.type not in ("MESH", "ARMATURE")]:
    bpy.data.objects.remove(o, do_unlink=True)
if not keep:
    raise SystemExit(f"none of {sorted(want)} is in {src.name}")

looks_of = want or JOB.get("part_looks", {})
dressed = sum(dress(o, looks_of.get(re.sub(r"\.\d+$", "", o.name), [])) for o in keep)
slots = sum(len(o.material_slots) for o in keep)

# bake every object's transform in (packs come in centimetres, turned 90 degrees), then stand it on the ground
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
deps = bpy.context.evaluated_depsgraph_get()
pts = [o.matrix_world @ Vector(c) for o in keep for c in o.evaluated_get(deps).bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
rigged = any(o.type == "ARMATURE" for o in bpy.data.objects)
scale = JOB["height"] / (hi.z - lo.z) if JOB.get("height") else (JOB.get("scale") or 1.0)
shift = Vector((0 if rigged else -(lo.x + hi.x) / 2, 0 if rigged else -(lo.y + hi.y) / 2, -lo.z))
fix = Matrix.Scale(scale, 4) @ Matrix.Translation(shift)
for o in bpy.data.objects:
    if o.parent is None:
        o.matrix_world = fix @ o.matrix_world
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

bpy.ops.export_scene.gltf(filepath=JOB["dst"], export_format="GLB", export_animations=False, export_skins=True)
size = (hi - lo) * scale
Path(JOB["report"]).write_text(json.dumps({
    "triangles": sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in keep),
    "size_m": [round(v, 3) for v in size], "rigged": rigged, "parts": sorted(o.name for o in keep),
    "missing": sorted(set(want) - found) if want else [], "slots": slots, "slots_textured": dressed,
}))
