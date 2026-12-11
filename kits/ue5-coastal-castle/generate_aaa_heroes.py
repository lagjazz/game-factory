"""Batch Generator for 9 Sculpted AAA 3D Hero Modules for Stormcliff Keep (V4 Realism Rebuild).

Uses 100% local Qwen-Image 2.1 (studio turntable concept) -> TripoSG Stage 7 (30K-face 2K PBR sculpted GLB)
-> Blender 5.3 real-world metric normalization & Z=0 grounding (preserving 100% sculpted geometry & baked PBR).
Resumable: skips any asset whose final normalized GLB already exists.
"""
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, "/home/tony/workspace/game-factory")
from factory.config import PATHS
from factory.workers.image2d_worker import generate_2d_asset
from factory.workers.generate_worker import generate_3d_from_image

BASE = Path("/mnt/ai/game-factory-data/ue5-stormcliff")
CONCEPT_DIR = BASE / "concepts"
MESH_DIR = BASE / "meshes"
CONCEPT_DIR.mkdir(parents=True, exist_ok=True)
MESH_DIR.mkdir(parents=True, exist_ok=True)

# (name, seed, scale_mode, target_m, subject_prompt)
# scale_mode: "height" scales Z to target_m; "width" scales max(X,Y) to target_m
HERO_SPECS = [
    (
        "SM_AAA_CentralKeep",
        401,
        "height",
        52.0,
        "monumental medieval gothic cathedral castle central keep fortress tower, soaring dark slate spires, intricate carved limestone flying buttresses, pointed arched stained glass windows, weathered medieval masonry, detailed architectural model on solid stone base",
    ),
    (
        "SM_AAA_Gatehouse",
        402,
        "height",
        27.0,
        "imposing medieval gothic castle twin-tower gatehouse entrance, central pointed stone archway with raised iron portcullis, carved battlements and machicolations, twin octagonal towers with steep slate conical roofs, weathered ashlar stone masonry",
    ),
    (
        "SM_AAA_Watchtower",
        403,
        "height",
        29.0,
        "detailed medieval gothic octagonal stone castle watchtower, weathered carved limestone blocks, overhanging stone machicolations and battlements, narrow arrow slit windows, steep dark blue-gray slate conical spire roof",
    ),
    (
        "SM_AAA_CurtainWall",
        404,
        "width",
        18.0,
        "fortified medieval gothic castle stone curtain wall section with thick buttresses, carved stone crenellations and battlements along top walkway, weathered mossy limestone blocks, wide horizontal fortress wall module",
    ),
    (
        "SM_AAA_StoneArchBridge",
        405,
        "width",
        48.0,
        "grand medieval gothic three-arch stone viaduct castle bridge, tall weathered stone piers, smooth ribbed pointed stone arches, crenellated stone parapets along top roadway, ancient coastal mossy stonework, wide side elevation view",
    ),
    (
        "SM_AAA_BasaltCliff_01",
        406,
        "height",
        32.0,
        "massive jagged coastal basalt sea cliff rock formation, sharp angular layered dark gray volcanic rock strata, deep weathered crevices and coastal moss patches on top, dramatic realistic game environment cliff boulder megastructure",
    ),
    (
        "SM_AAA_BasaltCliff_02",
        407,
        "height",
        28.0,
        "rugged craggy dark granite sea cliff promontory rock outcrop with steep fractured stone faces and sparse highland green grass crown on top, photorealistic coastal cliff rock game asset",
    ),
    (
        "SM_AAA_KnightStatue",
        408,
        "height",
        5.2,
        "weathered carved medieval gothic stone knight guardian statue holding a greatsword down in front, standing on an ornate octagonal carved limestone pedestal, realistic aged mossy castle courtyard monument",
    ),
    (
        "SM_AAA_IronBrazier",
        409,
        "height",
        2.3,
        "ornate medieval gothic wrought-iron and carved stone standing fire brazier bowl on sculpted stone pedestal, dry dark forged iron filigree and weathered stone, no fire no flames no smoke",
    ),
]

_NORM_BLENDER_SCRIPT = r'''
import json, os, sys, bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
cfg = json.loads(argv[0])
src, dst, mode, target = cfg["src"], cfg["dst"], cfg["mode"], float(cfg["target"])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not meshes:
    raise RuntimeError(f"No mesh in {src}")
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Preserve 100% sculpted faces & baked 2K PBR textures! Just center X/Y, ground Z=0, and scale cleanly.
bb = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
xs = [p.x for p in bb]; ys = [p.y for p in bb]; zs = [p.z for p in bb]
cx = 0.5 * (min(xs) + max(xs))
cy = 0.5 * (min(ys) + max(ys))
zmin = min(zs)
dx = max(max(xs) - min(xs), 1e-4)
dy = max(max(ys) - min(ys), 1e-4)
dz = max(max(zs) - zmin, 1e-4)

# For horizontal wide assets (Wall, Bridge), ensure the longest horizontal axis is aligned along X (for Wall) or Y (for Bridge)!
rot_z = 0.0
if "Bridge" in dst and dx > dy:
    rot_z = 1.5707963267948966  # align bridge length along Y!
elif "Wall" in dst and dy > dx:
    rot_z = 1.5707963267948966  # align wall length along X!
elif "Gatehouse" in dst and dy > dx:
    rot_z = 1.5707963267948966  # align gatehouse wide facade along X!

if abs(rot_z) > 1e-4:
    import math
    c, s = math.cos(rot_z), math.sin(rot_z)
    for v in obj.data.vertices:
        x, y = v.co.x - cx, v.co.y - cy
        v.co.x = x * c - y * s + cx
        v.co.y = x * s + y * c + cy
    obj.data.update()
    bb = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [p.x for p in bb]; ys = [p.y for p in bb]; zs = [p.z for p in bb]
    cx = 0.5 * (min(xs) + max(xs)); cy = 0.5 * (min(ys) + max(ys)); zmin = min(zs)
    dx = max(max(xs) - min(xs), 1e-4); dy = max(max(ys) - min(ys), 1e-4); dz = max(max(zs) - zmin, 1e-4)

sc = (target / dz) if mode == "height" else (target / max(dx, dy))
for v in obj.data.vertices:
    v.co = Vector(((v.co.x - cx) * sc, (v.co.y - cy) * sc, (v.co.z - zmin) * sc))
obj.data.update()
obj.name = os.path.splitext(os.path.basename(dst))[0]

bpy.ops.object.select_all(action="DESELECT")
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_yup=True)
print(f"NORMALIZED_AAA {obj.name}: {len(obj.data.polygons)} faces, dims=({dx*sc:.1f}x{dy*sc:.1f}x{dz*sc:.1f}m)", flush=True)
'''


def normalize_glb(src: Path, dst: Path, mode: str, target: float):
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as tf:
        tf.write(_NORM_BLENDER_SCRIPT)
        sp = tf.name
    try:
        cfg = json.dumps({"src": str(src), "dst": str(dst), "mode": mode, "target": target})
        proc = subprocess.run(
            [str(PATHS.blender_bin), "--background", "--python", sp, "--", cfg],
            capture_output=True, text=True, check=True, timeout=120,
        )
        for line in proc.stdout.splitlines():
            if "NORMALIZED_AAA" in line:
                print(" ", line, flush=True)
    finally:
        Path(sp).unlink(missing_ok=True)


def main():
    t_all = time.time()
    for i, (name, seed, mode, target, subject) in enumerate(HERO_SPECS, start=1):
        concept_png = CONCEPT_DIR / f"{name}.png"
        raw_glb = MESH_DIR / f"{name}_raw.glb"
        final_glb = MESH_DIR / f"{name}.glb"
        if final_glb.exists() and final_glb.stat().st_size > 100_000:
            print(f"[{i}/{len(HERO_SPECS)}] SKIP {name} (already exists)", flush=True)
            continue

        print(f"\n[{i}/{len(HERO_SPECS)}] === Generating {name} (seed={seed}) ===", flush=True)
        if not concept_png.exists():
            r2d = generate_2d_asset(subject=subject, dst_png=concept_png, mode="3d_concept_prop", seed=seed)
            print(f"  2D concept: {concept_png.name} ({r2d.get('elapsed_s')}s)", flush=True)

        if not raw_glb.exists():
            r3d = generate_3d_from_image(concept_png, raw_glb, kind="static_prop", generator="auto", seed=seed)
            print(f"  3D sculpted GLB: {raw_glb.name} ({r3d.get('elapsed_s')}s, {r3d.get('output_bytes', 0)//1024} KB)", flush=True)

        normalize_glb(raw_glb, final_glb, mode, target)

    print(f"\nALL_9_AAA_HERO_MODULES_COMPLETE in {(time.time() - t_all)/60.0:.1f} min!", flush=True)


if __name__ == "__main__":
    main()
