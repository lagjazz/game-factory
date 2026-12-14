"""Category-routed 100% local 3D generation worker with GPU0 cross-process locking.

Routing policy (empirically verified 2026-12-09 on sheet-brazier.jpg & human/dragon benchmarks):
  - hero_prop / rigged_biped -> espalier_21 (Hunyuan3D-2.1 + Hi3D 1024 + xatlas + TRELLIS.2 4K PBR)
  - static_prop              -> triposg_stage7 (TripoSG watertight -> xatlas UV -> Espalier Stage-7 4K PBR)
  - rigged_creature          -> trellis2_1024 (capped max_num_tokens=49152, 16 steps two-pass)
  - prototype_ultratex       -> triposg_ultratex (FLUX.2 Klein 9B — strictly prototype_only license!)
"""
from __future__ import annotations

import glob
import os
import shutil
import subprocess
import time
from pathlib import Path

from factory.config import PATHS
from factory.workers.uv_worker import bake_normals_from_high, prepare_uv_mesh
from factory.scheduler.gpu_lock import acquire_gpu0
from factory.utils import comfy_client as comfy
from factory.workers.pixal3d_graph import pixal3d_graph

DINOV3_DIR = PATHS.dinov3_dir
TRIPOSG_DIR = PATHS.triposg_dir
TRIPOSG_PYTHON = TRIPOSG_DIR / ".venv/bin/python"
ESPALIER_PYTHON = PATHS.espalier_dir / ".venv/bin/python"
COMFY_OUTPUT_DIR = PATHS.comfy_output_dir


def recommend_generator(kind: str, commercial_safe: bool = True) -> str:
    """Deterministic generator routing so modest local LLMs never have to guess."""
    mapping = {
        "hero_prop": "espalier_21",
        "building_module": "espalier_21",
        "static_prop": "triposg_stage7",
        "rigged_biped": "espalier_21",
        "rigged_creature": "trellis2_1024",
    }
    gen = mapping.get(kind, "triposg_stage7")
    if not commercial_safe and kind == "static_prop":
        return "triposg_ultratex"
    return gen


def _espalier_env() -> dict[str, str]:
    cache = PATHS.data_root / "cache/espalier"
    cache.mkdir(parents=True, exist_ok=True)
    env = PATHS.tool_env(gpu_id="0")
    env.update(
        {
            "ESPALIER_ATTENTION": "sdpa",
            "ATTENTION_MODE": "sdpa",
            "XDG_CACHE_HOME": str(cache),
            "TORCH_HOME": str(cache / "torch"),
            "TRITON_CACHE_DIR": str(cache / "triton"),
        }
    )
    return env


def _run_espalier_21(
    ref_image: Path,
    dst_glb: Path,
    work_dir: Path,
    seed: int = 42,
    faces: int = 80000,
    refine: int = 1024,
) -> dict:
    t0 = time.time()
    work_dir.mkdir(parents=True, exist_ok=True)
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        str(ESPALIER_PYTHON),
        str(PATHS.espalier_dir / "espalier.py"),
        str(ref_image),
        str(dst_glb),
        "--paint",
        "none",
        "--faces",
        str(faces),
        "--texture",
        "4096",
        "--refine",
        str(refine),
        "--seed",
        str(seed),
        "--dinov3",
        str(DINOV3_DIR),
        "--work-dir",
        str(work_dir),
    ]
    proc = subprocess.run(cmd, env=_espalier_env(), capture_output=True, text=True, timeout=2400)
    if proc.returncode != 0 or not dst_glb.exists():
        raise RuntimeError(f"Espalier-2.1 failed (rc={proc.returncode}):\n{(proc.stdout + proc.stderr)[-2500:]}")
    return {
        "generator": "espalier_21",
        "license_tier": "commercial_safe",
        "elapsed_s": round(time.time() - t0, 2),
        "output": str(dst_glb),
        "output_bytes": dst_glb.stat().st_size,
    }


def _run_triposg_stage7(
    ref_image: Path,
    dst_glb: Path,
    work_dir: Path,
    seed: int = 42,
    target_faces: int = 120000,
) -> dict:
    """Hole-free fast prop chain: TripoSG watertight -> Blender/xatlas UV clay -> Espalier Stage-7 4K PBR."""
    t0 = time.time()
    work_dir.mkdir(parents=True, exist_ok=True)
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    env = _espalier_env()

    white_glb = work_dir / "triposg_white.glb"
    dense_ply = work_dir / "dense.ply"
    cutout_png = work_dir / "cutout.png"
    clay_glb = work_dir / "clay_uv.glb"
    textured_glb = work_dir / "textured.glb"

    # 1. TripoSG watertight white mesh
    p1 = subprocess.run(
        [
            str(TRIPOSG_PYTHON),
            "-m",
            "scripts.inference_triposg",
            "--image-input",
            str(ref_image),
            "--output-path",
            str(white_glb),
        ],
        cwd=str(TRIPOSG_DIR),
        env=env,
        capture_output=True,
        text=True,
        timeout=600,
    )
    if p1.returncode != 0 or not white_glb.exists():
        raise RuntimeError(f"TripoSG failed:\n{(p1.stdout + p1.stderr)[-2000:]}")

    # 2. Normalized dense PLY + Espalier Stage-1 cutout
    espalier_pypath = (
        f"{PATHS.espalier_dir}/src/TRELLIS.2:"
        f"{PATHS.espalier_dir}/src/Hunyuan3D-2.1/hy3dshape:"
        f"{PATHS.espalier_dir}"
    )
    env_esp = {**env, "PYTHONPATH": espalier_pypath}

    p2 = subprocess.run(
        [
            str(ESPALIER_PYTHON),
            str(PATHS.normply_script),
            str(white_glb),
            str(dense_ply),
        ],
        env=env_esp,
        capture_output=True,
        text=True,
        timeout=180,
    )
    if p2.returncode != 0:
        raise RuntimeError(f"normply failed:\n{(p2.stdout + p2.stderr)[-1500:]}")

    p3 = subprocess.run(
        [
            str(ESPALIER_PYTHON),
            str(PATHS.espalier_dir / "stages/1_cutout.py"),
            str(ref_image),
            str(cutout_png),
        ],
        env=env_esp,
        capture_output=True,
        text=True,
        timeout=180,
    )
    if p3.returncode != 0:
        raise RuntimeError(f"Espalier 1_cutout failed:\n{(p3.stdout + p3.stderr)[-1500:]}")

    # 3. Weld + decimate + xatlas unwrap BEFORE Stage-7, so the 4K atlas is actually used
    uv_report = prepare_uv_mesh(white_glb, clay_glb, target_faces=target_faces)

    # 4. Official Espalier Stage-7 TRELLIS.2 4K PBR bake onto watertight UV mesh
    p5 = subprocess.run(
        [
            str(ESPALIER_PYTHON),
            str(PATHS.espalier_dir / "stages/7_albedo.py"),
            str(cutout_png),
            str(dense_ply),
            str(clay_glb),
            str(textured_glb),
            "--texture",
            "4096",
            "--seed",
            str(seed),
            "--dinov3",
            str(DINOV3_DIR),
        ],
        env=env_esp,
        capture_output=True,
        text=True,
        timeout=600,
    )
    if p5.returncode != 0 or not textured_glb.exists():
        raise RuntimeError(f"Espalier 7_albedo failed:\n{(p5.stdout + p5.stderr)[-2000:]}")

    # 5. Recover the detail decimation removed as a tangent-space normal map
    normal_report = bake_normals_from_high(dense_ply, textured_glb, dst_glb)

    return {
        "uv": uv_report,
        "normal_bake": normal_report,
        "generator": "triposg_stage7",
        "license_tier": "commercial_safe",
        "elapsed_s": round(time.time() - t0, 2),
        "output": str(dst_glb),
        "output_bytes": dst_glb.stat().st_size,
    }


# ComfyUI-Trellis2 routes: generator -> (model, cascade). Pixal3D (TencentARC, MIT) runs on the same nodes;
# it lifts the picture's pixels into 3D, so the model keeps to the reference far more closely.
TRELLIS_ROUTES = {
    "trellis2_1024": ("microsoft/TRELLIS.2-4B", "1024_cascade"),
    "pixal3d_1024": ("TencentARC/Pixal3D", "1024_cascade"),
    "pixal3d_1536": ("TencentARC/Pixal3D", "1536_cascade"),
}


def _run_trellis2_1024(
    ref_image: Path,
    dst_glb: Path,
    work_dir: Path,
    seed: int = 42,
    generator: str = "trellis2_1024",
) -> dict:
    """A ComfyUI-Trellis2 cascade (TRELLIS.2 or Pixal3D, see TRELLIS_ROUTES), 16 steps, textured GLB."""
    model, cascade = TRELLIS_ROUTES[generator]
    t0 = time.time()
    work_dir.mkdir(parents=True, exist_ok=True)
    dst_glb.parent.mkdir(parents=True, exist_ok=True)

    img_name = comfy.upload_image(str(ref_image), f"gf_tr_{ref_image.name}")
    prefix = f"gf_gen/{dst_glb.stem}_s{seed}"
    g_tr = {
        "1": {"class_type": "LoadImage", "inputs": {"image": img_name}},
        "2": {
            "class_type": "Trellis2PreProcessImage",
            "inputs": {"image": ["1", 0], "padding": 0, "remove_background": True, "max_size": 2048},
        },
        "3": {
            "class_type": "Trellis2LoadModel",
            "inputs": {
                "modelname": model,
                "backend": "sdpa",
                "device": "cuda",
                "low_vram": True,
                "keep_models_loaded": False,
                "conv_backend": "flex_gemm",
                "sparse_backend": "flash_attn",
                "use_reconviagen": False,
                "pixal3d_multiview": False,
            },
        },
        "4": {
            "class_type": "Trellis2MeshWithVoxelCascadeGenerator",
            "inputs": {
                "pipeline": ["3", 0],
                "image": ["2", 0],
                "seed": int(seed),
                "pipeline_type": cascade,
                "sparse_structure_steps": 16,
                "sparse_structure_guidance_strength": 7.5,
                "sparse_structure_guidance_rescale": 0.05,
                "sparse_structure_rescale_t": 4.0,
                "sparse_structure_sampler": "euler",
                "sparse_structure_resolution": 32,
                "sparse_structure_guidance_interval_start": 0.1,
                "sparse_structure_guidance_interval_end": 1.0,
                "low_res_shape_steps": 16,
                "low_res_shape_guidance_strength": 7.5,
                "low_res_shape_guidance_rescale": 0.05,
                "low_res_shape_rescale_t": 4.0,
                "low_res_shape_sampler": "euler",
                "low_res_shape_guidance_interval_start": 0.1,
                "low_res_shape_guidance_interval_end": 1.0,
                "high_res_shape_steps": 16,
                "high_res_shape_guidance_strength": 7.5,
                "high_res_shape_guidance_rescale": 0.05,
                "high_res_shape_rescale_t": 4.0,
                "high_res_shape_sampler": "euler",
                "high_res_shape_guidance_interval_start": 0.1,
                "high_res_shape_guidance_interval_end": 1.0,
                "generate_texture_slat": True,
                "texture_steps": 16,
                "texture_guidance_strength": 6.5,
                "texture_guidance_rescale": 0.05,
                "texture_rescale_t": 4.0,
                "texture_sampler": "euler",
                "texture_guidance_interval_start": 0.0,
                "texture_guidance_interval_end": 0.9,
                "max_num_tokens": 49152,
                "use_tiled_decoder": True,
                "max_views": 4,
                "fill_holes": True,
                "hole_iterations": 1,
                "verbose": False,
                "dino_lock": 0.0,
                "dino_substeps": 4,
                "hole_fill_algorithm": "flood_fill",
                "dino_foundation_cap": 1.0,
                "keep_only_shell": True,
            },
        },
        "5": {
            "class_type": "Trellis2OvoxelExportToGLB",
            "inputs": {"mesh": ["4", 0], "resolution": int(cascade.split("_")[0]), "texture_size": 2048, "target_face_num": 300000 if model != "microsoft/TRELLIS.2-4B" else 150000},
        },
        "6": {
            "class_type": "Trellis2ExportMesh",
            "inputs": {"trimesh": ["5", 0], "filename_prefix": prefix, "file_format": "glb"},
        },
    }
    if model == "TencentARC/Pixal3D":
        g_tr = pixal3d_graph(img_name, prefix, seed=seed, resolution=int(cascade.split("_")[0]))
    comfy.run(g_tr, timeout=2400, label=generator)
    cands = sorted(glob.glob(str(COMFY_OUTPUT_DIR / f"{prefix}*.glb")), key=os.path.getmtime)
    if not cands:
        raise FileNotFoundError(f"No TRELLIS.2 output found matching {prefix}*.glb")
    shutil.copy2(cands[-1], dst_glb)
    return {
        "generator": generator,
        "license_tier": "commercial_safe",
        "elapsed_s": round(time.time() - t0, 2),
        "output": str(dst_glb),
        "output_bytes": dst_glb.stat().st_size,
    }


def generate_3d_from_image(
    ref_image: Path,
    dst_glb: Path,
    kind: str = "static_prop",
    generator: str = "auto",
    seed: int = 42,
    work_dir: Path | None = None,
    views: Path | None = None,
    octree: int = 512,
) -> dict:
    """Unified entry point: routes by asset category and enforces GPU0 mutex lock."""
    gen = recommend_generator(kind) if generator == "auto" else generator
    wd = work_dir or (dst_glb.parent / f".work_{dst_glb.stem}")
    unload_comfy = gen in {"espalier_21", "triposg_stage7"}

    with acquire_gpu0(job_name=f"gen3d:{gen}:{ref_image.name}", unload_comfy=unload_comfy):
        if gen == "espalier_21":
            return _run_espalier_21(ref_image, dst_glb, wd, seed=seed)
        if gen == "triposg_stage7":
            return _run_triposg_stage7(ref_image, dst_glb, wd, seed=seed)
        if gen == "hunyuan_mv":
            from factory.workers.hunyuan_mv import run_hunyuan_mv

            if views is None:
                raise ValueError("hunyuan_mv needs --views DIR with front/left/back/right.png (gf views)")
            return run_hunyuan_mv(views, dst_glb, wd, seed=seed, octree=octree)
        if gen in TRELLIS_ROUTES:
            return _run_trellis2_1024(ref_image, dst_glb, wd, seed=seed, generator=gen)
        raise ValueError(f"Unsupported generator: {gen}")
