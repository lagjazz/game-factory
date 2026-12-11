"""Blender 5.3 Hybrid Hero Ancient Oak Builder for Stormcliff Keep.

Combines:
  1. The real sculpted TripoSG gnarled trunk, flaring roots & heavy spreading limbs (dust islands stripped!)
     with clean UV-mapped OakBark material slot.
  2. 120 organically displaced, ruffled multi-tier botanical oak bough clusters crowning the spreading limbs
     with clean UV-mapped OakFoliage material slot (bound to Qwen-Image 2.1 seamless oak leaf PBR in UE5).
"""
import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, noise

MESH_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/meshes"
SRC_GLB = os.path.join(MESH_DIR, "SM_HeroAncientOak_raw.glb")
DST_GLB = os.path.join(MESH_DIR, "SM_HeroAncientOak.glb")


def make_mat(name, color, rough=0.80):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
    return m


def apply_box_uv(bm, faces, uv_scale=0.6):
    uv_layer = bm.loops.layers.uv.verify()
    for f in faces:
        n = f.normal
        for l in f.loops:
            p = l.vert.co
            if abs(n.z) > 0.65:
                l[uv_layer].uv = (p.x * uv_scale, p.y * uv_scale)
            elif abs(n.x) > 0.65:
                l[uv_layer].uv = (p.y * uv_scale, p.z * uv_scale)
            else:
                l[uv_layer].uv = (p.x * uv_scale, p.z * uv_scale)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC_GLB)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    trunk_obj = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Weld glTF split-UV vertices first so the sculpted trunk & limbs form one connected component!
    bm = bmesh.new()
    bm.from_mesh(trunk_obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.005)
    bm.verts.ensure_lookup_table()
    visited = set()
    components = []
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        comp = []
        visited.add(v.index)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.link_edges:
                nb = e.other_vert(cur)
                if nb.index not in visited:
                    visited.add(nb.index)
                    stack.append(nb)
        components.append(comp)
    components.sort(key=len, reverse=True)
    keep_set = set(components[0]) if components else set()
    to_del = [v for v in bm.verts if v not in keep_set]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")

    # Normalize main sculpted trunk: center X/Y, ground Z=0, scale height to 12.2m
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    cx, cy = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys))
    zmin, h = min(zs), max(max(zs) - min(zs), 1e-4)
    sc = 12.2 / h
    for v in bm.verts:
        v.co = Vector(((v.co.x - cx) * sc, (v.co.y - cy) * sc, (v.co.z - zmin) * sc))

    bm.normal_update()
    for f in bm.faces:
        f.material_index = 0
    apply_box_uv(bm, bm.faces, uv_scale=0.55)

    # Add lush, organically ruffled botanical oak canopy boughs crowning the upper trunk & spreading limbs!
    rng = random.Random(77)
    # 5 major bough lobes + central crown, each composed of 18-24 ruffled overlapping leafy sub-clusters
    lobe_centers = [
        (0.0, 0.0, 12.8, 3.6, 2.2),
        (3.4, 1.2, 10.6, 3.1, 1.9),
        (-3.5, 1.0, 10.8, 3.2, 2.0),
        (1.6, -3.3, 10.4, 3.0, 1.8),
        (-1.8, -3.1, 10.9, 3.1, 1.9),
        (0.5, 3.4, 10.5, 3.0, 1.9),
        (4.5, -1.8, 9.2, 2.5, 1.6),
        (-4.4, -1.5, 9.4, 2.5, 1.6),
    ]
    leaf_faces = []
    for lx, ly, lz, lrad, lh in lobe_centers:
        for _ in range(14):
            ang = rng.uniform(0, 2 * math.pi)
            dist = rng.uniform(0.0, lrad)
            px = lx + math.cos(ang) * dist
            py = ly + math.sin(ang) * dist
            pz = lz + rng.uniform(-lh * 0.55, lh * 0.65)
            rad = rng.uniform(1.05, 1.85)
            res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad)
            verts = res["verts"]
            sx = rng.uniform(0.95, 1.35)
            sy = rng.uniform(0.95, 1.35)
            sz = rng.uniform(0.62, 0.88)
            for v in verts:
                # Organic botanical leaf-cluster displacement (breaks up any spherical silhouette!)
                p_local = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
                n_disp = noise.noise(Vector((p_local.x * 1.1 + px, p_local.y * 1.1 + py, p_local.z * 1.1 + pz)))
                v.co = Vector((px, py, pz)) + p_local * (1.0 + 0.34 * n_disp)
            vset = set(verts)
            for f in bm.faces:
                if all(v in vset for v in f.verts):
                    f.material_index = 1
                    leaf_faces.append(f)

    bm.normal_update()
    apply_box_uv(bm, leaf_faces, uv_scale=0.65)

    me = bpy.data.meshes.new("SM_HeroAncientOak")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True

    m_bark = make_mat("OakBark", (0.28, 0.22, 0.16), rough=0.90)
    m_leaf = make_mat("OakFoliage", (0.16, 0.28, 0.11), rough=0.72)

    obj = bpy.data.objects.new("SM_HeroAncientOak", me)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(m_bark)
    obj.data.materials.append(m_leaf)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(filepath=DST_GLB, export_format="GLB", use_selection=True, export_yup=True)
    print(f"HYBRID_HERO_OAK_DONE: {len(me.vertices)} verts, {len(me.polygons)} faces (kept trunk {len(keep_set)} verts, deleted {len(to_del)} dust verts)")


if __name__ == "__main__":
    main()
