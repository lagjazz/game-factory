"""A model from gf gen3d -> a prop of the lantern fair: fewer triangles, its real height, foot or middle at the origin.

blender -b --python-exit-code 3 -P tools/fair_props_blender.py -- SRC_DIR OUT_DIR
"""
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

SRC, OUT = (Path(p) for p in sys.argv[sys.argv.index("--") + 1:][:2])
# name: (triangles, metres high, stands on its foot)
PROPS = {"fish_carp": (1800, 0.6, False), "fish_jade": (1800, 0.6, False), "lamp_lotus": (2000, 0.45, False), "lamp_rabbit": (3500, 0.62, True), "drum": (12000, 1.55, True),
         "gong": (5000, 1.7, True), "mask_red": (26000, 0.34, False), "mask_black": (22000, 0.33, False), "mask_gold": (22000, 0.46, False), "lion_mask": (48000, 0.86, False), "dragon_head": (16000, 1.75, False)}

RESHELL = {"fish_carp": 2400, "fish_jade": 2400}  # many hang at once: a new skin over the old one, its picture baked across


def reshell(ms, tris):
    """One light closed skin round the model with the model's colours baked onto it."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in ms:
        o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]
    if len(ms) > 1:
        bpy.ops.object.join()
    high = bpy.context.view_layer.objects.active
    low = high.copy()
    low.data = high.data.copy()
    bpy.context.scene.collection.objects.link(low)
    bpy.context.view_layer.objects.active = low
    span = max(high.dimensions)
    skin = low.modifiers.new("skin", "REMESH")
    skin.mode, skin.voxel_size = "VOXEL", span / 110
    bpy.ops.object.modifier_apply(modifier="skin")
    cut = low.modifiers.new("thin", "DECIMATE")
    cut.ratio = min(1.0, tris / len(low.data.polygons) / 2)  # quads count twice
    bpy.ops.object.modifier_apply(modifier="thin")
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.012)
    bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new("painted", 512, 512)
    m = bpy.data.materials.new("paper")
    m.use_nodes = True
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = img
    m.node_tree.nodes.active = t
    low.data.materials.clear()
    low.data.materials.append(m)
    for p in low.data.polygons:
        p.material_index = 0
    for s in high.material_slots:  # its colours alone, unlit: as light, so nothing of the metal darkens them
        b = next(n for n in s.material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        link = b.inputs["Base Color"].links
        e = s.material.node_tree.nodes.new("ShaderNodeEmission")
        if link:
            s.material.node_tree.links.new(link[0].from_socket, e.inputs["Color"])
        out = next(n for n in s.material.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
        s.material.node_tree.links.new(e.outputs[0], out.inputs["Surface"])
    sc = bpy.context.scene
    sc.render.engine, sc.cycles.device, sc.cycles.samples = "CYCLES", "CPU", 4
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=True, cage_extrusion=span * 0.03, max_ray_distance=span * 0.08, margin=6)
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.6
    m.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
    bpy.data.objects.remove(high)
    return [low]


OUT.mkdir(parents=True, exist_ok=True)
for name, (tris, high, stands) in PROPS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC / f"{name}.glb"))
    ms = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in ms:
        w = o.matrix_world.copy()
        o.parent = None
        o.data.transform(w)
        o.matrix_world = Matrix()
    # split at every seam as it comes, thin petals of many loose sheets: weld a little coarser each round until it thins
    if name in RESHELL:
        ms = reshell(ms, RESHELL[name])
    for near in () if name in RESHELL else (0.0004, 0.002, 0.005, 0.01, 0.018):
        total = sum(len(o.data.polygons) for o in ms)
        if total <= tris * 1.15:
            break
        for o in ms:
            bpy.context.view_layer.objects.active = o
            weld = o.modifiers.new("weld", "WELD")
            weld.merge_threshold = near
            cut = o.modifiers.new("thin", "DECIMATE")
            cut.ratio = min(1.0, tris / total)
            for m in (weld, cut):
                bpy.ops.object.modifier_apply(modifier=m.name)
    for o in ms:
        for p in o.data.polygons:
            p.use_smooth = True
    pts = [v.co for o in ms for v in o.data.vertices]
    lo, hi = (Vector([f(p[k] for p in pts) for k in range(3)]) for f in (min, max))
    k = high / (hi.z - lo.z)
    foot = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z if stands else (lo.z + hi.z) / 2))
    for o in ms:
        o.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(-foot))
    for o in [o for o in bpy.data.objects if o.type != "MESH"]:
        bpy.data.objects.remove(o)
    for img in bpy.data.images:
        side = 512 if tris < 3000 else 1024
        if img.size[0] > side:
            img.scale(side, side)
    bpy.ops.export_scene.gltf(filepath=str(OUT / f"lt_{name}.glb"), export_format="GLB", export_image_format="AUTO")
    print("PROP", name, sum(len(o.data.polygons) for o in ms))
