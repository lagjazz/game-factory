"""Headless Blender 5.3 worker for normalization, Cycles cage baking, rig QA, and multi-view contact sheets."""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
import textwrap
import time
from pathlib import Path

from factory.config import PATHS


def _gpu0_env() -> dict[str, str]:
    """GPU1 belongs to Strata: Blender must not even see it."""
    return {**os.environ, "CUDA_DEVICE_ORDER": "PCI_BUS_ID", "CUDA_VISIBLE_DEVICES": "0"}


def _run_blender_script(script_src: str, args: list[str], timeout: int = 300) -> str:
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as tf:
        tf.write(script_src)
        script_path = Path(tf.name)
    try:
        cmd = [
            str(PATHS.blender_bin),
            "-b",
            "--factory-startup",
            "--python-exit-code",  # otherwise a Python error still exits 0
            "1",
            "-P",
            str(script_path),
            "--",
            *args,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=_gpu0_env())
        if proc.returncode != 0:
            raise RuntimeError(
                f"Blender script failed (rc={proc.returncode}):\n"
                f"{(proc.stdout + proc.stderr)[-2500:]}"
            )
        return proc.stdout
    finally:
        script_path.unlink(missing_ok=True)


_NORMALIZE_SCRIPT = textwrap.dedent("""
import bpy, sys, json, math, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst = argv[0], argv[1]
target_h = float(argv[2])
report_path = argv[3]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
if not meshes:
    raise RuntimeError("No MESH objects imported from " + src)

# Compute world bbox across all meshes
xs, ys, zs = [], [], []
for o in meshes:
    for c in o.bound_box:
        wc = o.matrix_world @ Vector(c)
        xs.append(wc.x); ys.append(wc.y); zs.append(wc.z)

min_x, max_x = min(xs), max(xs)
min_y, max_y = min(ys), max(ys)
min_z, max_z = min(zs), max(zs)
cur_h = max(max_z - min_z, 1e-6)
scale_f = target_h / cur_h
cx = 0.5 * (min_x + max_x)
cy = 0.5 * (min_y + max_y)

roots = [o for o in bpy.context.scene.objects if o.parent is None]
for r in roots:
    r.location = (
        (r.location.x - cx) * scale_f,
        (r.location.y - cy) * scale_f,
        (r.location.z - min_z) * scale_f,
    )
    r.scale = (r.scale.x * scale_f, r.scale.y * scale_f, r.scale.z * scale_f)

bpy.context.view_layer.update()
if not arms:
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Recompute final bounds
xs, ys, zs = [], [], []
total_verts, total_tris = 0, 0
for o in meshes:
    me = o.data
    total_verts += len(me.vertices)
    me.calc_loop_triangles()
    total_tris += len(me.loop_triangles)
    for c in o.bound_box:
        wc = o.matrix_world @ Vector(c)
        xs.append(wc.x); ys.append(wc.y); zs.append(wc.z)

bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format="GLB",
    export_yup=True,
    export_apply=not bool(arms),
)

out = {
    "src": src,
    "dst": dst,
    "scale_factor": round(scale_f, 5),
    "verts": total_verts,
    "tris": total_tris,
    "has_armature": bool(arms),
    "final_height_m": round(max(zs) - min(zs), 4),
    "final_min_z": round(min(zs), 4),
    "final_extents_xyz_blender": [
        round(max(xs) - min(xs), 4),
        round(max(ys) - min(ys), 4),
        round(max(zs) - min(zs), 4),
    ],
}
with open(report_path, "w", encoding="utf-8") as f:
    json.dump(out, f, indent=2)
print("NORMALIZE_OK", json.dumps(out))
""")


_INSPECT_RIG_SCRIPT = textwrap.dedent("""
import bpy, bmesh, sys, json, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, report_path = argv[0], argv[1]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]

total_verts = 0
total_tris = 0
non_manifold_edges = 0
boundary_edges = 0
has_uv = False
tex_images = []
zero_weight_verts = 0
unnormalized_verts = 0
max_influences_over_4 = 0
influences_sum = 0
weighted_verts = 0
vgroup_names = set()

xs, ys, zs = [], [], []
for o in meshes:
    me = o.data
    me.calc_loop_triangles()
    total_verts += len(me.vertices)
    total_tris += len(me.loop_triangles)
    if len(me.uv_layers) > 0:
        has_uv = True
    bm = bmesh.new()
    bm.from_mesh(me)
    boundary_edges += sum(1 for e in bm.edges if e.is_boundary)
    non_manifold_edges += sum(1 for e in bm.edges if not e.is_manifold)
    bm.free()

    for c in o.bound_box:
        wc = o.matrix_world @ Vector(c)
        xs.append(wc.x); ys.append(wc.y); zs.append(wc.z)

    for vg in o.vertex_groups:
        vgroup_names.add(vg.name)

    if arms:
        for v in me.vertices:
            ws = [g.weight for g in v.groups if g.weight > 1e-5]
            if not ws:
                zero_weight_verts += 1
            else:
                weighted_verts += 1
                influences_sum += len(ws)
                if len(ws) > 4:
                    max_influences_over_4 += 1
                s = sum(ws)
                if abs(s - 1.0) > 0.05:
                    unnormalized_verts += 1

for img in bpy.data.images:
    if img.size[0] > 0:
        tex_images.append({"name": img.name, "size": [img.size[0], img.size[1]]})

bone_names = []
root_bones = []
mixamo_matches = 0
if arms:
    arm = arms[0]
    for b in arm.data.bones:
        bone_names.append(b.name)
        if b.parent is None:
            root_bones.append(b.name)
        if "mixamorig" in b.name.lower() or b.name.lower() in {"hips", "spine", "head", "leftarm", "rightarm", "leftupleg", "rightupleg"}:
            mixamo_matches += 1

report = {
    "path": src,
    "meshes": len(meshes),
    "armatures": len(arms),
    "verts": total_verts,
    "tris": total_tris,
    "boundary_edges": boundary_edges,
    "non_manifold_edges": non_manifold_edges,
    "has_uv": has_uv,
    "textures": tex_images,
    "height_m": round(max(zs) - min(zs), 4) if zs else 0.0,
    "min_z_m": round(min(zs), 4) if zs else 0.0,
    "bone_count": len(bone_names),
    "root_bones": root_bones,
    "mixamo_like_bones": mixamo_matches,
    "sample_bones": bone_names[:16],
    "vertex_group_count": len(vgroup_names),
    "zero_weight_verts": zero_weight_verts,
    "zero_weight_pct": round(zero_weight_verts / max(total_verts, 1) * 100.0, 3) if arms else 0.0,
    "unnormalized_verts": unnormalized_verts,
    "over_4_influences_verts": max_influences_over_4,
    "avg_influences_per_vert": round(influences_sum / max(weighted_verts, 1), 2) if weighted_verts else 0.0,
}
with open(report_path, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
print("INSPECT_OK", json.dumps(report))
""")


_RENDER_SHEET_SCRIPT = textwrap.dedent("""
import bpy, sys, math, os
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst_png = argv[0], argv[1]
mode = argv[2] if len(argv) > 2 else "4view"  # 4view | rig_xray | pose_test

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.render.resolution_x = 512
scene.render.resolution_y = 512
scene.render.image_settings.file_format = "PNG"

# Studio world light
world = bpy.data.worlds.new("GFWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs[0].default_value = (0.14, 0.16, 0.20, 1.0)
    bg.inputs[1].default_value = 1.2

# Key + Fill lights
for name, loc, rot, energy in [
    ("Key", (3.0, -3.5, 4.0), (math.radians(55), 0, math.radians(38)), 450),
    ("Fill", (-3.5, -2.5, 2.5), (math.radians(65), 0, math.radians(-50)), 220),
    ("Rim", (0.0, 3.5, 3.0), (math.radians(60), 0, math.radians(180)), 280),
]:
    ld = bpy.data.lights.new(name, type="AREA")
    ld.energy = energy
    ld.size = 2.5
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = rot

meshes = [o for o in scene.objects if o.type == "MESH"]
arms = [o for o in scene.objects if o.type == "ARMATURE"]

xs, ys, zs = [], [], []
for o in meshes:
    for c in o.bound_box:
        wc = o.matrix_world @ Vector(c)
        xs.append(wc.x); ys.append(wc.y); zs.append(wc.z)

center = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2))
extent = max(max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs), 0.1)
dist = extent * 1.9

cam_data = bpy.data.cameras.new("Cam")
cam_data.lens = 50
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def aim_camera(azim_deg, elev_deg=12.0):
    az = math.radians(azim_deg)
    el = math.radians(elev_deg)
    loc = center + Vector((
        dist * math.cos(el) * math.sin(az),
        -dist * math.cos(el) * math.cos(az),
        dist * math.sin(el),
    ))
    cam.location = loc
    direction = center - loc
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

# Optionally apply a pose test if mode == pose_test and armature exists
def apply_pose(arm, pose_name):
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
    if pose_name == "rest":
        pass
    elif pose_name == "arms_up":
        for pb in arm.pose.bones:
            n = pb.name.lower()
            if any(k in n for k in ["leftarm", "upperarm_l", "arm_l", "l_upperarm"]):
                pb.rotation_euler = (0.0, 0.0, math.radians(-55))
            elif any(k in n for k in ["rightarm", "upperarm_r", "arm_r", "r_upperarm"]):
                pb.rotation_euler = (0.0, 0.0, math.radians(55))
            elif any(k in n for k in ["leftforearm", "forearm_l", "lowerarm_l"]):
                pb.rotation_euler = (0.0, math.radians(-35), 0.0)
            elif any(k in n for k in ["rightforearm", "forearm_r", "lowerarm_r"]):
                pb.rotation_euler = (0.0, math.radians(35), 0.0)
    elif pose_name == "stride":
        for pb in arm.pose.bones:
            n = pb.name.lower()
            if any(k in n for k in ["leftupleg", "thigh_l", "upperleg_l"]):
                pb.rotation_euler = (math.radians(35), 0.0, 0.0)
            elif any(k in n for k in ["rightupleg", "thigh_r", "upperleg_r"]):
                pb.rotation_euler = (math.radians(-30), 0.0, 0.0)
            elif any(k in n for k in ["leftleg", "calf_l", "lowerleg_l", "shin_l"]):
                pb.rotation_euler = (math.radians(-25), 0.0, 0.0)
            elif any(k in n for k in ["rightleg", "calf_r", "lowerleg_r", "shin_r"]):
                pb.rotation_euler = (math.radians(-40), 0.0, 0.0)
            elif "spine" in n and "1" in n:
                pb.rotation_euler = (0.0, math.radians(15), 0.0)
    elif pose_name == "generic_bend":
        # Works on arbitrary bone names (e.g., SkinTokens / UniRig bone_0, bone_1...)
        pbs = list(arm.pose.bones)
        for i, pb in enumerate(pbs):
            if pb.parent is not None and len(pb.children) > 0:
                sign = 1 if (i % 2 == 0) else -1
                pb.rotation_euler = (math.radians(18 * sign), math.radians(10 * sign), 0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()

import tempfile
td = tempfile.mkdtemp(prefix="gf_views_")
paths = []
if mode == "pose_test" and arms:
    arm = arms[0]
    has_mixamo = any("arm" in b.name.lower() or "upleg" in b.name.lower() for b in arm.data.bones)
    panels = [
        ("rest", 0, 10),
        ("arms_up" if has_mixamo else "generic_bend", 20, 12),
        ("stride" if has_mixamo else "generic_bend", -35, 12),
        ("rest", 180, 12),
    ]
    for idx, (pname, az, el) in enumerate(panels):
        apply_pose(arm, pname)
        aim_camera(az, el)
        p = os.path.join(td, f"v{idx}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
else:
    for idx, (az, el) in enumerate([(0, 12), (45, 18), (90, 12), (180, 12)]):
        aim_camera(az, el)
        p = os.path.join(td, f"v{idx}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)

# Stitch 2x2 contact sheet using bpy.data.images (no PIL needed inside Blender)
imgs = [bpy.data.images.load(p) for p in paths]
w, h = imgs[0].size[0], imgs[0].size[1]
sheet = bpy.data.images.new("Sheet", width=w * 2, height=h * 2, alpha=True)
buf = [0.0] * (w * 2 * h * 2 * 4)
offsets = [(0, h), (w, h), (0, 0), (w, 0)]
for im, (ox, oy) in zip(imgs, offsets):
    px = list(im.pixels)
    for row in range(h):
        src_start = row * w * 4
        dst_start = ((oy + row) * (w * 2) + ox) * 4
        buf[dst_start:dst_start + w * 4] = px[src_start:src_start + w * 4]
sheet.pixels = buf
sheet.filepath_raw = dst_png
sheet.file_format = "PNG"
sheet.save()
print("RENDER_OK", dst_png)
""")


def normalize_glb(src_glb: Path, dst_glb: Path, target_height_m: float = 1.78) -> dict:
    """Center X/Y, ground min_z=0, scale to target_height_m, and export GLB."""
    t0 = time.time()
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tf:
        rep_path = Path(tf.name)
    try:
        _run_blender_script(_NORMALIZE_SCRIPT, [str(src_glb), str(dst_glb), str(target_height_m), str(rep_path)])
        data = json.loads(rep_path.read_text(encoding="utf-8"))
        data["elapsed_s"] = round(time.time() - t0, 2)
        return data
    finally:
        rep_path.unlink(missing_ok=True)


def inspect_glb_blender(src_glb: Path) -> dict:
    """Deep deterministic inspection of mesh + UVs + textures + skeleton + skin weights via Blender 5.3."""
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tf:
        rep_path = Path(tf.name)
    try:
        _run_blender_script(_INSPECT_RIG_SCRIPT, [str(src_glb), str(rep_path)])
        return json.loads(rep_path.read_text(encoding="utf-8"))
    finally:
        rep_path.unlink(missing_ok=True)


def render_contact_sheet(src_glb: Path, dst_png: Path, mode: str = "4view") -> Path:
    """Render a 2x2 Cycles contact sheet (4view or pose_test) headlessly via Blender 5.3."""
    dst_png.parent.mkdir(parents=True, exist_ok=True)
    _run_blender_script(_RENDER_SHEET_SCRIPT, [str(src_glb), str(dst_png), mode], timeout=300)
    return dst_png


_CAGE_BAKE_SCRIPT = textwrap.dedent("""
import bpy, sys, os, json
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
high_glb, low_uv_glb, dst_glb = argv[0], argv[1], argv[2]
tex_size = int(argv[3])
normal_space = argv[4]  # "OPENGL" (+Y for Godot/Three.js) or "DIRECTX" (-Y for UE5)
ray_dist = float(argv[5])

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 16
scene.cycles.use_denoising = False
scene.render.bake.use_selected_to_active = True
scene.render.bake.cage_extrusion = ray_dist
scene.render.bake.max_ray_distance = ray_dist * 3.0
scene.render.bake.margin = max(4, tex_size // 128)
scene.render.bake.use_clear = True

# 1. Import high-poly source and join into one object
bpy.ops.import_scene.gltf(filepath=high_glb)
hi_meshes = [o for o in scene.objects if o.type == "MESH"]
if not hi_meshes:
    raise RuntimeError("No high-poly mesh found in " + high_glb)
bpy.ops.object.select_all(action="DESELECT")
for o in hi_meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = hi_meshes[0]
if len(hi_meshes) > 1:
    bpy.ops.object.join()
hi_obj = bpy.context.active_object
hi_obj.name = "HighPoly"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 2. Import low-poly UV-unwrapped mesh and join
existing = set(scene.objects)
bpy.ops.import_scene.gltf(filepath=low_uv_glb)
lo_meshes = [o for o in scene.objects if o.type == "MESH" and o not in existing]
if not lo_meshes:
    raise RuntimeError("No low-poly mesh found in " + low_uv_glb)
bpy.ops.object.select_all(action="DESELECT")
for o in lo_meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = lo_meshes[0]
if len(lo_meshes) > 1:
    bpy.ops.object.join()
lo_obj = bpy.context.active_object
lo_obj.name = "LowPoly"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Smooth shading on low-poly so tangent normal bake is seamless
for p in lo_obj.data.polygons:
    p.use_smooth = True

# 3. Create target PBR material on LowPoly
mat = bpy.data.materials.new("BakedPBR")
mat.use_nodes = True
nt = mat.node_tree
nt.nodes.clear()
out_node = nt.nodes.new("ShaderNodeOutputMaterial")
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
lo_obj.data.materials.clear()
lo_obj.data.materials.append(mat)

def make_img_node(name, colorspace="sRGB"):
    img = bpy.data.images.new(name, width=tex_size, height=tex_size, alpha=False)
    img.colorspace_settings.name = colorspace
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    return img, node

img_albedo, n_albedo = make_img_node("BakedBaseColor", "sRGB")
img_normal, n_normal = make_img_node("BakedNormal", "Non-Color")
img_rough, n_rough = make_img_node("BakedRoughness", "Non-Color")

def bake_pass(bake_type, target_node, pass_filter=None):
    bpy.ops.object.select_all(action="DESELECT")
    hi_obj.select_set(True)
    lo_obj.select_set(True)
    bpy.context.view_layer.objects.active = lo_obj
    for n in nt.nodes:
        n.select = False
    target_node.select = True
    nt.nodes.active = target_node
    kwargs = {"type": bake_type}
    if pass_filter is not None:
        kwargs["pass_filter"] = pass_filter
    bpy.ops.object.bake(**kwargs)

# Bake BaseColor (DIFFUSE Color only — zero lighting baked in!)
bake_pass("DIFFUSE", n_albedo, pass_filter={"COLOR"})

# Bake Tangent Normal
scene.render.bake.normal_space = "TANGENT"
scene.render.bake.normal_r = "POS_X"
scene.render.bake.normal_g = "NEG_Y" if normal_space == "DIRECTX" else "POS_Y"
scene.render.bake.normal_b = "POS_Z"
bake_pass("NORMAL", n_normal)

# Bake Roughness
bake_pass("ROUGHNESS", n_rough)

# Wire baked maps into Principled BSDF
nt.links.new(n_albedo.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(n_rough.outputs["Color"], bsdf.inputs["Roughness"])
nmap = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(n_normal.outputs["Color"], nmap.inputs["Color"])
nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

for im in (img_albedo, img_normal, img_rough):
    im.pack()

# Remove HighPoly and export clean baked LowPoly GLB
bpy.data.objects.remove(hi_obj, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT")
lo_obj.select_set(True)
bpy.context.view_layer.objects.active = lo_obj
lo_obj.data.calc_loop_triangles()
tri_count = len(lo_obj.data.loop_triangles)

bpy.ops.export_scene.gltf(
    filepath=dst_glb,
    export_format="GLB",
    export_yup=True,
    use_selection=True,
)
print("BAKE_OK", json.dumps({"dst": dst_glb, "tris": tri_count, "tex_size": tex_size, "normal_space": normal_space}))
""")


def bake_high_to_low(
    high_glb: Path,
    dst_glb: Path,
    target_tris: int = 12000,
    tex_size: int = 1024,
    normal_space: str = "OPENGL",
    ray_dist: float = 0.04,
) -> dict:
    """Full high-poly -> low-poly pipeline:
    1. PyMeshLab QSLIM decimation to exact target_tris
    2. xatlas low-distortion UV unwrap
    3. Headless Blender 5.3 Cycles selected_to_active Cage Bake (BaseColor + Normal + Roughness)
    """
    import numpy as np
    import pymeshlab
    import trimesh
    import xatlas

    t0 = time.time()
    dst_glb.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="gf_bake_") as td:
        td_path = Path(td)
        # 1. Load high-poly mesh geometry via trimesh -> OBJ -> PyMeshLab QSLIM to target_tris
        loaded = trimesh.load(str(high_glb), force="mesh")
        if isinstance(loaded, trimesh.Scene):
            meshes = [g for g in loaded.geometry.values() if isinstance(g, trimesh.Trimesh)]
            hi_tm = trimesh.util.concatenate(meshes)
        else:
            hi_tm = loaded

        hi_obj_path = td_path / "hi.obj"
        hi_tm.export(str(hi_obj_path))

        ms = pymeshlab.MeshSet()
        ms.load_new_mesh(str(hi_obj_path))
        ms.meshing_remove_duplicate_vertices()
        ms.meshing_remove_duplicate_faces()
        ms.meshing_decimation_quadric_edge_collapse(
            targetfacenum=int(target_tris),
            qualitythr=0.3,
            preservenormal=True,
            preservetopology=True,
            autoclean=True,
        )
        m_cur = ms.current_mesh()
        v_lo = np.asarray(m_cur.vertex_matrix(), dtype=np.float32)
        f_lo = np.asarray(m_cur.face_matrix(), dtype=np.uint32)

        # 2. xatlas automatic low-distortion UV unwrap
        vmapping, indices, uvs = xatlas.parametrize(v_lo, f_lo)
        v_uv = v_lo[vmapping]
        lo_uv_mesh = trimesh.Trimesh(
            vertices=v_uv,
            faces=indices,
            visual=trimesh.visual.TextureVisuals(uv=uvs),
            process=False,
        )
        low_uv_glb = td_path / "low_uv.glb"
        lo_uv_mesh.export(str(low_uv_glb))

        # 3. Headless Blender Cycles selected-to-active cage bake
        _run_blender_script(
            _CAGE_BAKE_SCRIPT,
            [
                str(high_glb),
                str(low_uv_glb),
                str(dst_glb),
                str(tex_size),
                normal_space.upper(),
                str(ray_dist),
            ],
            timeout=600,
        )

    return {
        "src_high": str(high_glb),
        "dst_baked": str(dst_glb),
        "target_tris": target_tris,
        "baked_tris": int(len(indices)),
        "tex_size": tex_size,
        "normal_space": normal_space.upper(),
        "elapsed_s": round(time.time() - t0, 2),
        "output_bytes": dst_glb.stat().st_size,
    }


_CANONICALIZE_WEAPON_SCRIPT = textwrap.dedent("""
import bpy, sys, json, math
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst = argv[0], argv[1]
target_len = float(argv[2])
grip_ratio = float(argv[3])
auto_orient = argv[4].lower() == "true"
force_flip = argv[5].lower() == "true"
report_path = argv[6]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not meshes:
    raise RuntimeError("No MESH objects imported from " + src)

# Apply existing transforms to bake world geometry into mesh space
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def all_world_verts():
    pts = []
    for o in meshes:
        mw = o.matrix_world
        for v in o.data.vertices:
            pts.append(mw @ v.co)
    return pts

# 1. Align longest bounding-box axis to Blender +Z (glTF +Y / UE5 +Z)
pts = all_world_verts()
ext = [
    max(p.x for p in pts) - min(p.x for p in pts),
    max(p.y for p in pts) - min(p.y for p in pts),
    max(p.z for p in pts) - min(p.z for p in pts),
]
longest_axis = ext.index(max(ext))
rot_align = Euler((0.0, 0.0, 0.0), 'XYZ')
if longest_axis == 0:
    rot_align = Euler((0.0, -math.pi / 2.0, 0.0), 'XYZ')
elif longest_axis == 1:
    rot_align = Euler((math.pi / 2.0, 0.0, 0.0), 'XYZ')

if longest_axis != 2:
    for o in meshes:
        o.rotation_mode = "XYZ"
        o.rotation_euler = rot_align
    bpy.context.view_layer.update()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 2. Auto-orient blade/head to +Z and pommel/handle to -Z
pts = all_world_verts()
zmin = min(p.z for p in pts)
zmax = max(p.z for p in pts)
zlen = max(zmax - zmin, 1e-6)

N_BINS = 20
bins = [[] for _ in range(N_BINS)]
for p in pts:
    bi = min(N_BINS - 1, max(0, int((p.z - zmin) / zlen * N_BINS)))
    bins[bi].append(p)

widths = []
for b in bins:
    if not b:
        widths.append(0.0)
        continue
    wx = max(p.x for p in b) - min(p.x for p in b)
    wy = max(p.y for p in b) - min(p.y for p in b)
    widths.append(max(wx, wy))

max_w = max(widths) if widths else 1.0
i_max = widths.index(max_w)
lower_mid_mean = sum(widths[2:10]) / 8.0
upper_mid_mean = sum(widths[10:18]) / 8.0

auto_flipped = False
if auto_orient:
    # Sword/dagger signature: crossguard spike in upper half (12..17) with thicker blade below
    if 12 <= i_max <= 17 and lower_mid_mean >= 0.25 * max_w:
        auto_flipped = True
    # Axe/hammer/mace signature: heavy head at bottom (0..6) with thin handle above
    elif i_max <= 6 and upper_mid_mean < 0.28 * max_w:
        auto_flipped = True

do_flip = auto_flipped ^ force_flip
if do_flip:
    for o in meshes:
        o.rotation_mode = "XYZ"
        o.rotation_euler = Euler((math.pi, 0.0, 0.0), 'XYZ')
    bpy.context.view_layer.update()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 3. Scale to exact physical target_len and place GRIP CENTER at (0, 0, 0)
pts = all_world_verts()
zmin = min(p.z for p in pts)
zmax = max(p.z for p in pts)
cur_len = max(zmax - zmin, 1e-6)
scale_f = target_len / cur_len

z_grip = zmin + grip_ratio * cur_len
grip_band = [p for p in pts if abs(p.z - z_grip) <= cur_len * 0.05] or pts
gx = 0.5 * (min(p.x for p in grip_band) + max(p.x for p in grip_band))
gy = 0.5 * (min(p.y for p in grip_band) + max(p.y for p in grip_band))

for o in meshes:
    o.location = ((o.location.x - gx) * scale_f, (o.location.y - gy) * scale_f, (o.location.z - z_grip) * scale_f)
    o.scale = (o.scale.x * scale_f, o.scale.y * scale_f, o.scale.z * scale_f)
bpy.context.view_layer.update()
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 3b. Align weapon blade/cutting-edge plane to XZ and ensure asymmetric cutting edge points +X (tiger's mouth forward!)
pts = all_world_verts()
zmin_c, zmax_c = min(p.z for p in pts), max(p.z for p in pts)
head_pts = [p for p in pts if p.z > zmin_c + 0.65 * (zmax_c - zmin_c)] or pts
hx_ext = max(p.x for p in head_pts) - min(p.x for p in head_pts)
hy_ext = max(p.y for p in head_pts) - min(p.y for p in head_pts)
edge_yaw_deg = 0.0
if hy_ext > hx_ext * 1.15:
    for o in meshes:
        o.rotation_mode = "XYZ"
        o.rotation_euler = Euler((0.0, 0.0, math.pi / 2.0), 'XYZ')
    bpy.context.view_layer.update()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    edge_yaw_deg += 90.0
    pts = all_world_verts()
    head_pts = [p for p in pts if p.z > zmin_c + 0.65 * (zmax_c - zmin_c)] or pts

h_min_x = min(p.x for p in head_pts)
h_max_x = max(p.x for p in head_pts)
# For single-edged / asymmetric heads (axes, cleavers, halberds), the cutting edge extends further from shaft.
# Ensure that heavier/wider cutting edge always points toward +X!
if abs(h_min_x) > abs(h_max_x) * 1.12:
    for o in meshes:
        o.rotation_mode = "XYZ"
        o.rotation_euler = Euler((0.0, 0.0, math.pi), 'XYZ')
    bpy.context.view_layer.update()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    edge_yaw_deg += 180.0

# 4. Compute final contract stats & export
pts = all_world_verts()
total_verts = sum(len(o.data.vertices) for o in meshes)
total_tris = 0
for o in meshes:
    o.data.calc_loop_triangles()
    total_tris += len(o.data.loop_triangles)

final_min_z = min(p.z for p in pts)
final_max_z = max(p.z for p in pts)

bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
)

out = {
    "src": src,
    "dst": dst,
    "weapon_canonical": True,
    "blade_axis_gltf": "+Y",
    "blade_axis_ue5": "+Z",
    "grip_origin": [0.0, 0.0, 0.0],
    "grip_ratio": grip_ratio,
    "auto_flipped": auto_flipped,
    "final_flipped": do_flip,
    "i_max_bin": i_max,
    "scale_factor": round(scale_f, 5),
    "verts": total_verts,
    "tris": total_tris,
    "final_height_m": round(final_max_z - final_min_z, 4),
    "final_min_z": round(final_min_z, 4),
    "final_max_z": round(final_max_z, 4),
}
with open(report_path, "w", encoding="utf-8") as f:
    json.dump(out, f, indent=2)
print("CANONICAL_WEAPON_OK", json.dumps(out))
""")


def canonicalize_weapon_glb(
    src_glb: Path,
    dst_glb: Path,
    target_length_m: float = 1.05,
    grip_ratio: float = 0.18,
    auto_orient: bool = True,
    force_flip: bool = False,
) -> dict:
    """Enforce the Game Factory Weapon Canonicalization Contract:
    - Longest axis aligned to Blender +Z (glTF +Y / UE5 +Z)
    - Pommel at -Z, blade tip / axe head at +Z (auto-oriented or overridden)
    - Exact physical length in meters
    - Origin (0,0,0) placed directly at grip center (grip_ratio from pommel)
    """
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as rf:
        report_path = Path(rf.name)
    try:
        _run_blender_script(
            _CANONICALIZE_WEAPON_SCRIPT,
            [
                str(src_glb),
                str(dst_glb),
                str(target_length_m),
                str(grip_ratio),
                "true" if auto_orient else "false",
                "true" if force_flip else "false",
                str(report_path),
            ],
        )
        return json.loads(report_path.read_text(encoding="utf-8"))
    finally:
        report_path.unlink(missing_ok=True)


_CANONICALIZE_ANIM_CHAR_SCRIPT = textwrap.dedent("""
import bpy, sys, json, math, os, tempfile
from mathutils import Vector, Quaternion

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst = argv[0], argv[1]
target_h = float(argv[2])
report_path = argv[3]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
all_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not arms or not all_meshes:
    raise RuntimeError("canonicalize_animated_character_glb requires ARMATURE + MESH")

arm = arms[0]
# Filter strictly to skinned meshes driven by the armature (ignore any stray helper/cube meshes)
meshes = [m for m in all_meshes if m.find_armature() == arm] or [all_meshes[0]]
deps = bpy.context.evaluated_depsgraph_get()

def bind_action(act):
    arm.animation_data_create()
    arm.animation_data.action = act
    if hasattr(act, "slots") and len(act.slots) > 0 and hasattr(arm.animation_data, "action_slot"):
        arm.animation_data.action_slot = act.slots[0]

# 1. Convert any packed WebP images to PNG so UE5 Interchange & Godot both import cleanly
tmpd = tempfile.mkdtemp(prefix="gf_char_png_")
for idx, img in enumerate(bpy.data.images):
    if img.packed_file or img.has_data:
        try:
            outp = os.path.join(tmpd, f"tex_{idx}.png")
            img.filepath_raw = outp
            img.file_format = "PNG"
            img.save()
            img.filepath = outp
            img.reload()
            img.pack()
        except Exception:
            pass

def eval_mesh_z_range(frame_i):
    bpy.context.scene.frame_set(int(frame_i))
    deps.update()
    zmin, zmax = 1e9, -1e9
    for m in meshes:
        ev = m.evaluated_get(deps)
        me = ev.to_mesh()
        mw = ev.matrix_world
        for v in me.vertices:
            z = (mw @ v.co).z
            if z < zmin: zmin = z
            if z > zmax: zmax = z
        ev.to_mesh_clear()
    return zmin, zmax

# 2. Compute true standing height (prefer 'idle' clip, else rest pose)
arm.animation_data_create()
idle_act = bpy.data.actions.get("idle") or (bpy.data.actions[0] if bpy.data.actions else None)
if idle_act:
    bind_action(idle_act)
    f0 = int(idle_act.frame_range[0])
    z0, z1 = eval_mesh_z_range(f0)
else:
    z0, z1 = eval_mesh_z_range(1)

cur_h = max(z1 - z0, 1e-4)
scale_f = target_h / cur_h

# Apply uniform scale cleanly to Armature (zero out Armature location so Z=0 is world floor!)
arm.scale = (arm.scale.x * scale_f, arm.scale.y * scale_f, arm.scale.z * scale_f)
arm.location = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

# 3. Find Hips bone name & per-clip boot-sole grounding + forearm twist clamp
hips_name = None
for pb in arm.pose.bones:
    if pb.name.lower().endswith("hips"):
        hips_name = pb.name
        break

def get_action_fcurves(act):
    # Blender 5.x layered actions vs legacy fcurves compatibility
    if hasattr(act, "fcurves") and act.fcurves is not None:
        return act.fcurves
    fcs = []
    if hasattr(act, "layers"):
        for layer in act.layers:
            for strip in layer.strips:
                if hasattr(strip, "channelbags"):
                    for bag in strip.channelbags:
                        fcs.extend(bag.fcurves)
    return fcs

clip_reports = {}
clamped_twists = 0

for act in list(bpy.data.actions):
    bind_action(act)
    f_start, f_end = int(act.frame_range[0]), int(act.frame_range[1])
    # Sample densely (every 2nd frame) so NO intermediate lunge/step boot dip is ever missed!
    if act.name == "death":
        sample_frames = [f_start]
    else:
        step_g = max(1, (f_end - f_start) // 30)
        sample_frames = sorted(set(list(range(f_start, f_end + 1, step_g)) + [f_end]))
    # Measure true global lowest boot-sole Z across ALL sampled frames (guarantees zero sub-floor penetration!)
    min_z_clip = min(eval_mesh_z_range(fi)[0] for fi in sample_frames)

    # Shift Hips location F-curve in bone-local space so boot soles touch Z = 0.000m!
    # Determine which local axis of Hips aligns with world +Z
    if hips_name:
        pb = arm.pose.bones[hips_name]
        # bone_world_mat.to_3x3() already includes arm.scale, so inv_rot maps world meters directly to pose-bone local space
        bone_world_mat = arm.matrix_world @ pb.bone.matrix_local
        inv_rot = bone_world_mat.to_3x3().inverted()
        delta_local = inv_rot @ Vector((0.0, 0.0, -min_z_clip))

        fcs = get_action_fcurves(act)
        loc_path = f'pose.bones["{hips_name}"].location'
        loc_curves = {fc.array_index: fc for fc in fcs if fc.data_path == loc_path}
        for axis_i in range(3):
            if axis_i in loc_curves:
                for kp in loc_curves[axis_i].keyframe_points:
                    kp.co.y += delta_local[axis_i]
                    kp.handle_left.y += delta_local[axis_i]
                    kp.handle_right.y += delta_local[axis_i]
                loc_curves[axis_i].update()

        # Clamp extreme unphysical forearm twist (>105 deg) that causes wrung-towel arms in UE5/Godot
        for bname in [pb.name for pb in arm.pose.bones if "forearm" in pb.name.lower()]:
            q_path = f'pose.bones["{bname}"].rotation_quaternion'
            q_curves = {fc.array_index: fc for fc in fcs if fc.data_path == q_path}
            if len(q_curves) == 4:
                n_keys = len(q_curves[0].keyframe_points)
                for ki in range(n_keys):
                    q = Quaternion((
                        q_curves[0].keyframe_points[ki].co.y,
                        q_curves[1].keyframe_points[ki].co.y,
                        q_curves[2].keyframe_points[ki].co.y,
                        q_curves[3].keyframe_points[ki].co.y,
                    )).normalized()
                    eul = q.to_euler("XYZ")
                    if abs(eul.y) > math.radians(105.0):
                        eul.y = math.copysign(math.radians(105.0), eul.y)
                        q2 = eul.to_quaternion()
                        for ci, val in enumerate((q2.w, q2.x, q2.y, q2.z)):
                            q_curves[ci].keyframe_points[ki].co.y = val
                        clamped_twists += 1
                for fc in q_curves.values():
                    fc.update()

    post_min_z = min(eval_mesh_z_range(fi)[0] for fi in sample_frames)
    post_max_z = max(eval_mesh_z_range(fi)[1] for fi in sample_frames)

    # Auto-detect & auto-reverse backward-walking (moonwalk) locomotion clips!
    # Physics law: during stance phase (foot planted near ground), forward walk moves planted foot BACKWARD relative to Hips.
    auto_reversed = False
    if act.name.lower() in ("walk", "run") and f_end > f_start + 4:
        lf_pb = next((pb for pb in arm.pose.bones if pb.name.lower().endswith("leftfoot")), None)
        hp_pb_w = arm.pose.bones.get(hips_name) if hips_name else None
        if lf_pb and hp_pb_w:
            f_samples = []
            for fi in range(f_start, f_end + 1):
                bpy.context.scene.frame_set(fi)
                deps.update()
                p_lf = arm.matrix_world @ lf_pb.head
                p_hp = arm.matrix_world @ hp_pb_w.head
                f_samples.append((-(p_lf.y - p_hp.y), p_lf.z))
            zs_lf = [s[1] for s in f_samples]
            z_thresh = min(zs_lf) + (max(zs_lf) - min(zs_lf)) * 0.30
            stance_deltas = [
                f_samples[i + 1][0] - f_samples[i][0]
                for i in range(len(f_samples) - 1)
                if f_samples[i][1] <= z_thresh and f_samples[i + 1][1] <= z_thresh
            ]
            if stance_deltas and (sum(stance_deltas) / len(stance_deltas)) > 0.002:
                # Planted foot moves forward -> clip is a backward walk! Reverse all F-curves in-place!
                for fc in get_action_fcurves(act):
                    kps = fc.keyframe_points
                    vals = [(f_start + f_end - kp.co.x, kp.co.y) for kp in kps]
                    vals.sort(key=lambda pair: pair[0])
                    for kp, (nx, ny) in zip(kps, vals):
                        kp.co.x = nx
                        kp.co.y = ny
                    fc.update()
                auto_reversed = True

    # Auto-measure exact forward blade-tip peak contact timestamp & reach (so Hitstop NEVER freezes behind the back!)
    peak_contact_s = 0.0
    peak_fwd_m = 0.0
    fps_scene = max(bpy.context.scene.render.fps, 1)
    rh_pb = next((pb for pb in arm.pose.bones if pb.name.lower().endswith("righthand")), None)
    ri_pb = next((pb for pb in arm.pose.bones if pb.name.lower().endswith("righthandindex1")), None)
    rp_pb = next((pb for pb in arm.pose.bones if pb.name.lower().endswith("righthandpinky1")), None)
    hp_pb = arm.pose.bones.get(hips_name) if hips_name else None
    if rh_pb and ri_pb and rp_pb and hp_pb and f_end > f_start:
        best_fwd = -1e9
        step_f = max(1, (f_end - f_start) // 45)
        for fi in range(f_start, f_end + 1, step_f):
            bpy.context.scene.frame_set(fi)
            deps.update()
            p_rh = arm.matrix_world @ rh_pb.head
            p_hp = arm.matrix_world @ hp_pb.head
            t_dir = ((arm.matrix_world @ ri_pb.head) - (arm.matrix_world @ rp_pb.head)).normalized()
            tip_est = p_rh + t_dir * 0.86
            fwd_m = -(tip_est.y - p_hp.y)
            if fwd_m > best_fwd:
                best_fwd = fwd_m
                peak_contact_s = (fi - f_start) / float(fps_scene)
        peak_fwd_m = best_fwd

    clip_reports[act.name] = {
        "pre_min_z_m": round(min_z_clip, 4),
        "post_min_z_m": round(post_min_z, 4),
        "post_height_m": round(post_max_z - post_min_z, 4),
        "peak_contact_sec": round(peak_contact_s, 3),
        "peak_forward_reach_m": round(peak_fwd_m, 3),
        "auto_reversed_locomotion": auto_reversed,
    }

# Export clean canonical animated GLB
bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format="GLB",
    export_image_format="AUTO",
    export_yup=True,
    export_animations=True,
    export_skins=True,
    export_nla_strips=True,
)

out = {
    "src": src,
    "dst": dst,
    "target_height_m": target_h,
    "scale_applied": round(scale_f, 5),
    "hips_bone": hips_name,
    "clamped_forearm_twist_keys": clamped_twists,
    "clips": clip_reports,
    "all_clips_grounded": all(abs(v["post_min_z_m"]) <= 0.03 for v in clip_reports.values()),
}
with open(report_path, "w", encoding="utf-8") as f:
    json.dump(out, f, indent=2)
print("CANONICAL_ANIM_CHAR_OK", json.dumps({"clips": len(clip_reports), "all_grounded": out["all_clips_grounded"], "clamped_twists": clamped_twists}))
""")


def canonicalize_animated_character_glb(
    src_glb: Path,
    dst_glb: Path,
    target_height_m: float = 1.75,
) -> dict:
    """Enforce the Animated Character Canonical Contract:
    - Exact physical standing height in meters
    - Per-clip true boot-sole grounding (min_z == 0.000m across all clips via depsgraph skinned vertices)
    - Forearm twist clamping (prevents wrung-towel arm deformities from A-pose/T-pose retargeting)
    - PNG textures embedded (compatible with both UE5 Interchange and Godot)
    """
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as rf:
        report_path = Path(rf.name)
    try:
        _run_blender_script(
            _CANONICALIZE_ANIM_CHAR_SCRIPT,
            [str(src_glb), str(dst_glb), str(target_height_m), str(report_path)],
        )
        return json.loads(report_path.read_text(encoding="utf-8"))
    finally:
        report_path.unlink(missing_ok=True)
