"""Hang a pack's loose textures on a model whose materials did not come with it, and write a GLB.

blender -b --python-exit-code 3 -P tools/dress_blender.py -- MODEL.glb MAP.json OUT.glb

MAP.json: {"dir": folder of the textures, "size": 2048, "slots": {"0": {...}, ...}}, slots numbered as the model lists them.
A slot: name; base (a file, or [r, g, b]); tint [r, g, b] on it; normal (Unreal's, green pointing down: turned); orm (occlusion, roughness,
metal in r, g, b); rough / metal (numbers, when there is no orm); glow (a file) with glow_power; alpha (a file, its
brightness is the cover; "base" for the base picture's own alpha) with cut.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

MODEL, MAP, OUT = (Path(p) for p in sys.argv[sys.argv.index("--") + 1:][:3])
SPEC = json.loads(MAP.read_text())
DIR, SIZE = Path(SPEC["dir"]), SPEC.get("size", 2048)
TMP = OUT.with_suffix("")
TMP.mkdir(parents=True, exist_ok=True)


def pixels(name):
    img = bpy.data.images.load(str(DIR / name), check_existing=False)
    img.colorspace_settings.name = "Non-Color"  # the numbers in the file, nothing converted
    if img.size[0] > SIZE or img.size[1] > SIZE:
        k = SIZE / max(img.size)
        img.scale(round(img.size[0] * k), round(img.size[1] * k))
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


def write(name, a, data):
    h, w = a.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    img.pixels.foreach_set(a.astype(np.float32).ravel())
    img.filepath_raw, img.file_format = str(TMP / f"{name}.png"), "PNG"
    img.save()
    return img


def fit(a, like):
    """a's rows and columns picked to like's size."""
    h, w = like.shape[:2]
    return a[np.arange(h) * a.shape[0] // h][:, np.arange(w) * a.shape[1] // w]


def dress(mat, s):
    name = mat.name = s["name"]
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out, b = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])

    def tex(img):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        return t

    b.inputs["Roughness"].default_value = s.get("rough", 0.6)
    b.inputs["Metallic"].default_value = s.get("metal", 0.0)
    if isinstance(s["base"], list):
        b.inputs["Base Color"].default_value = (*s["base"], 1)
        base = None
    else:
        base = pixels(s["base"])
        base[..., :3] = np.clip(base[..., :3] * np.asarray(s.get("tint", [1, 1, 1])), 0, 1)
    if s.get("alpha"):
        cover = base[..., 3:4] if s["alpha"] == "base" else fit(pixels(s["alpha"]), base if base is not None else pixels(s["alpha"]))[..., :1]
        if base is None:
            base = np.concatenate([np.ones_like(cover) * np.asarray(s["base"]), cover], axis=2)
        base[..., 3:4] = np.clip(cover * s.get("cover", 1.0), 0, 1)
    elif base is not None:
        base[..., 3] = 1
    if base is not None:
        t = tex(write(f"{name}_base", base, data=False))
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
        if s.get("alpha"):
            cut = nt.nodes.new("ShaderNodeMath")
            cut.operation, cut.inputs[1].default_value = "GREATER_THAN", s.get("cut", 0.4)
            nt.links.new(t.outputs["Alpha"], cut.inputs[0])
            nt.links.new(cut.outputs[0], b.inputs["Alpha"])
    if s.get("normal"):
        n = pixels(s["normal"])
        n[..., 1], n[..., 3] = 1 - n[..., 1], 1
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = s.get("bump", 1.0)
        nt.links.new(tex(write(f"{name}_normal", n, data=True)).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs[0], b.inputs["Normal"])
    if s.get("orm"):
        o = pixels(s["orm"])
        o[..., 3] = 1
        split = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex(write(f"{name}_orm", o, data=True)).outputs["Color"], split.inputs[0])
        nt.links.new(split.outputs[1], b.inputs["Roughness"])
        nt.links.new(split.outputs[2], b.inputs["Metallic"])
    if s.get("glow"):
        g = pixels(s["glow"])
        g[..., 3] = 1
        nt.links.new(tex(write(f"{name}_glow", g, data=False)).outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = s.get("glow_power", 1.0)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(MODEL))
    for o in [o for o in bpy.data.objects if o.type == "MESH" and not o.find_armature()]:
        bpy.data.objects.remove(o)  # the importer's bone shapes
    done = set()
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        for c in list(o.data.color_attributes):
            o.data.color_attributes.remove(c)  # masks for the pack's own shaders, not colours
        for i, slot in enumerate(o.material_slots):
            if slot.material.name in done:
                continue
            dress(slot.material, SPEC["slots"][str(i)])
            done.add(slot.material.name)
    bpy.ops.export_scene.gltf(filepath=str(OUT), export_format="GLB", export_image_format="AUTO", export_animations=False)
    print("DRESSED", sorted(done))


main()
