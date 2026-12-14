"""Runs inside Blender (see gun_prep.py): one gun model -> GLB with the barrel on +Z, the top on +Y, the origin
in the hand, scaled to its real length, its textures put on (albedo, normal, metallic found next to the model).

argv after --: the job as JSON, and the folder holding gun_frame.py.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1 :]
JOB = json.loads(ARGS[0])
sys.path.insert(0, ARGS[1])
from gun_frame import gun_frame

bpy.ops.wm.read_factory_settings(use_empty=True)
src = Path(JOB["src"])
if src.suffix.lower() == ".fbx":
    bpy.ops.import_scene.fbx(filepath=str(src))
elif src.suffix.lower() in (".glb", ".gltf"):
    bpy.ops.import_scene.gltf(filepath=str(src))
else:
    bpy.ops.wm.obj_import(filepath=str(src))
# the glTF importer adds a sphere as each bone's display shape: not part of the gun
shapes = {b.custom_shape for a in bpy.data.objects if a.type == "ARMATURE" for b in a.pose.bones if b.custom_shape}
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o not in shapes]
if not meshes:
    raise SystemExit("no mesh in the model")
for o in meshes:
    o.data.transform(o.matrix_world)
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
for o in [o for o in bpy.data.objects if o.type != "MESH"]:
    bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
gun = bpy.context.view_layer.objects.active
gun.name = "gun"

co = np.empty(len(gun.data.vertices) * 3, np.float32)
gun.data.vertices.foreach_get("co", co)
frame = gun_frame(co.reshape(-1, 3).astype(float), JOB["grip"])
fwd, up = Vector(frame["forward"]), Vector(frame["up"])
if JOB.get("flip"):
    fwd = -fwd
side = up.cross(fwd)
# rows: where each model axis goes. forward -> +Z, up -> +Y, side -> +X
R = Matrix((side, up, fwd))
s = JOB["length"] / frame["length"]
grip = Vector(frame["grip"])
M = Matrix.Scale(s, 4) @ R.to_4x4() @ Matrix.Translation(-grip)
gun.data.transform(M)

# textures: the pack keeps them in ../Textures as NAME_Albedos.png, NAME_Normals.png, NAME_Metallics.png
home = Path(JOB.get("textures", src.parent))  # where the model came from (src may be a converted copy)
tex_dir = next((d for d in (home.parent / "Textures", home / "Textures", home) if d.is_dir()), None)
def find(*words):
    if tex_dir is None:
        return None
    for p in sorted(tex_dir.iterdir()):
        n = p.name.lower()
        if p.suffix.lower() in (".png", ".jpg", ".tga") and any(w in n for w in words):
            return p
    return None
albedo, normal, metal = find("albedo", "basecolor", "diffuse"), find("normal"), find("metallic", "metal")
if albedo:
    mat = bpy.data.materials.new("gun")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    def image(path, colour):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(str(path))
        if not colour:
            n.image.colorspace_settings.name = "Non-Color"
        if max(n.image.size) > JOB["texture"]:
            k = JOB["texture"] / max(n.image.size)
            n.image.scale(int(n.image.size[0] * k), int(n.image.size[1] * k))
        n.image.pack()
        return n
    nt.links.new(image(albedo, True).outputs["Color"], bsdf.inputs["Base Color"])
    if metal:
        m = image(metal, False)
        nt.links.new(m.outputs["Color"], bsdf.inputs["Metallic"])
        inv = nt.nodes.new("ShaderNodeMath")  # Unity keeps smoothness in the alpha
        inv.operation = "SUBTRACT"
        inv.inputs[0].default_value = 1.0
        nt.links.new(m.outputs["Alpha"], inv.inputs[1])
        nt.links.new(inv.outputs["Value"], bsdf.inputs["Roughness"])
    if normal:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(image(normal, False).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    gun.data.materials.clear()
    gun.data.materials.append(mat)

muzzle = M @ Vector(frame["muzzle"])
bpy.ops.export_scene.gltf(filepath=JOB["dst"], export_format="GLB", use_selection=False)
Path(JOB["report"]).write_text(json.dumps({"faces": len(gun.data.polygons), "muzzle": [round(v, 3) for v in muzzle], "textures": bool(albedo),
           "scale": round(s, 4)}))
