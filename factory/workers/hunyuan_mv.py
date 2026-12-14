"""Four views -> Hunyuan3D-2mv shape -> TRELLIS.2 texture from all four views (GPU0, ComfyUI).

Hunyuan3D-2mv (kijai's ComfyUI-Hunyuan3DWrapper, as in its hy3d_multiview_example_02) keeps a
building's walls straight and, given a back view, stops inventing the back. It makes shape only;
TRELLIS.2 then colours the mesh in 3D (Trellis2MeshTexturing, settings from one-photo-to-3d's
s3_texture.py), so faces no camera looks at square-on, such as roofs, do not come out black as
they do with Hunyuan's own paint model.

The views come from `gf views` and are named front.png, left.png, back.png, right.png.
"""
from __future__ import annotations

import glob
import os
import shutil
import time
from pathlib import Path

from PIL import Image

from factory.config import PATHS
from factory.utils import comfy_client as comfy

VIEWS = ("front", "left", "back", "right")
MV_MODEL = "hunyuan3d-dit-v2-mv_fp16.safetensors"
BG_MODEL = "birefnet.safetensors"
SIDE = 1024
SHAPE_SIDE = 518  # the image encoder works at 518 (hy3d_multiview_example_02)


def square(src: Path, dst: Path, side: int = SIDE) -> Path:
    """Pad a view onto a square of its corner colour and scale it to `side`, so every view keeps its scale."""
    img = Image.open(src).convert("RGB")
    n = max(img.size)
    canvas = Image.new("RGB", (n, n), img.getpixel((0, 0)))
    canvas.paste(img, ((n - img.width) // 2, (n - img.height) // 2))
    dst.parent.mkdir(parents=True, exist_ok=True)
    canvas.resize((side, side), Image.Resampling.LANCZOS).save(dst)
    return dst


def views_in(folder: Path) -> dict[str, Path]:
    missing = [v for v in VIEWS if not (folder / f"{v}.png").exists()]
    if missing:
        raise FileNotFoundError(f"{folder} has no {', '.join(m + '.png' for m in missing)}: make them with gf views")
    return {v: folder / f"{v}.png" for v in VIEWS}


def shape_graph(names: dict[str, str], prefix: str, seed: int = 42, octree: int = 512, faces: int = 300000) -> dict:
    """Cut each view out with BiRefNet, then Hunyuan3D-2mv -> mesh -> GLB (no texture)."""
    g: dict = {
        "1": {"class_type": "Hy3DModelLoader", "inputs": {"model": MV_MODEL, "attention_mode": "sdpa", "cublas_ops": False}},
        "2": {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": BG_MODEL}},
    }
    cut = {}
    for i, view in enumerate(VIEWS):
        b = 10 + i * 10
        g[str(b)] = {"class_type": "LoadImage", "inputs": {"image": names[view]}}
        g[str(b + 1)] = {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["2", 0], "image": [str(b), 0]}}
        g[str(b + 2)] = {"class_type": "InvertMask", "inputs": {"mask": [str(b + 1), 0]}}
        g[str(b + 3)] = {"class_type": "JoinImageWithAlpha", "inputs": {"image": [str(b), 0], "alpha": [str(b + 2), 0]}}
        cut[view] = [str(b + 3), 0]
    g["60"] = {"class_type": "Hy3DGenerateMeshMultiView", "inputs": {
        "pipeline": ["1", 0], "guidance_scale": 5.5, "steps": 30, "seed": int(seed), **cut}}
    g["61"] = {"class_type": "Hy3DVAEDecode", "inputs": {
        "vae": ["1", 1], "latents": ["60", 0], "box_v": 1.01, "octree_resolution": int(octree),
        "num_chunks": 32000, "mc_level": 0.0, "mc_algo": "mc",
        # A plain 1024 grid needs more than 24 GB; FlashVDM decodes only near the surface.
        "enable_flash_vdm": octree > 512, "force_offload": octree > 512}}
    g["62"] = {"class_type": "Hy3DPostprocessMesh", "inputs": {
        "trimesh": ["61", 0], "remove_floaters": True, "remove_degenerate_faces": True,
        "reduce_faces": True, "max_facenum": int(faces), "smooth_normals": False}}
    g["63"] = {"class_type": "Hy3DExportMesh", "inputs": {"trimesh": ["62", 0], "filename_prefix": prefix, "file_format": "glb", "save_file": True}}
    return g


def texture_graph(mesh: str, names: dict[str, str], prefix: str, seed: int = 0, resolution: int = 1536) -> dict:
    """TRELLIS.2 colours the mesh from all four views at once (max_views 4)."""
    g: dict = {}
    for i, view in enumerate(VIEWS):
        g[str(1 + i)] = {"class_type": "LoadImage", "inputs": {"image": names[view]}}
    g["5"] = {"class_type": "ImageBatch", "inputs": {"image1": ["1", 0], "image2": ["2", 0]}}
    g["6"] = {"class_type": "ImageBatch", "inputs": {"image1": ["5", 0], "image2": ["3", 0]}}
    g["7"] = {"class_type": "ImageBatch", "inputs": {"image1": ["6", 0], "image2": ["4", 0]}}
    g["8"] = {"class_type": "Trellis2PreProcessImage", "inputs": {"image": ["7", 0], "padding": 0, "remove_background": True, "max_size": 2048}}
    g["9"] = {"class_type": "Trellis2LoadModel", "inputs": {
        "modelname": "microsoft/TRELLIS.2-4B", "backend": "sdpa", "device": "cuda", "low_vram": True,
        "keep_models_loaded": False, "conv_backend": "flex_gemm", "sparse_backend": "flash_attn",
        "use_reconviagen": False, "pixal3d_multiview": False}}
    g["10"] = {"class_type": "Trellis2LoadMesh", "inputs": {"glb_path": mesh, "only_vertices_and_faces": True}}
    g["11"] = {"class_type": "Trellis2MeshTexturing", "inputs": {
        "pipeline": ["9", 0], "image": ["8", 0], "trimesh": ["10", 0], "seed": int(seed),
        "texture_steps": 25, "texture_guidance_strength": 3.0, "texture_guidance_rescale": 0.2,
        "texture_rescale_t": 3.0, "resolution": int(resolution), "texture_size": 4096,
        "texture_alpha_mode": "OPAQUE", "double_side_material": True,
        "texture_guidance_interval_start": 0.0, "texture_guidance_interval_end": 0.9,
        "max_views": 4, "bake_on_vertices": False, "use_custom_normals": False,
        "mesh_cluster_threshold_cone_half_angle_rad": 60.0, "sampler": "euler",
        "inpainting": "telea", "verbose": False, "dino_lock": 0.0, "dino_substeps": 4, "dino_foundation_cap": 1.0}}
    g["12"] = {"class_type": "Trellis2ExportMesh", "inputs": {"trimesh": ["11", 0], "filename_prefix": prefix, "file_format": "glb"}}
    return g


def _newest(prefix: str) -> Path:
    found = sorted(glob.glob(str(PATHS.comfy_output_dir / f"{prefix}*.glb")), key=os.path.getmtime)
    if not found:
        raise FileNotFoundError(f"ComfyUI wrote no {prefix}*.glb")
    return Path(found[-1])


def run_hunyuan_mv(views_dir: Path, dst_glb: Path, work_dir: Path, seed: int = 42, octree: int = 512) -> dict:
    """views_dir/{front,left,back,right}.png -> dst_glb (shape kept beside it as *_shape.glb)."""
    t0 = time.time()
    views = views_in(views_dir)
    small, large = {}, {}
    for view, path in views.items():
        for side, names in ((SHAPE_SIDE, small), (SIDE, large)):
            sq = square(path, work_dir / f"{view}_{side}.png", side)
            names[view] = comfy.upload_image(str(sq), f"gf_mv_{dst_glb.stem}_{view}_{side}.png")
    tag = f"gf_gen/{dst_glb.stem}_s{seed}"
    comfy.run(shape_graph(small, f"{tag}_shape", seed, octree=octree), timeout=1800, label="hunyuan_mv shape")
    shape = dst_glb.with_name(f"{dst_glb.stem}_shape.glb")
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(_newest(f"{tag}_shape"), shape)
    comfy.run(texture_graph(str(shape.resolve()), large, f"{tag}_tex", seed), timeout=2400, label="hunyuan_mv texture")
    shutil.copy2(_newest(f"{tag}_tex"), dst_glb)
    return {
        "generator": "hunyuan_mv",
        "octree": octree,
        "license_tier": "tencent_community",
        "elapsed_s": round(time.time() - t0, 2),
        "output": str(dst_glb),
        "shape": str(shape),
        "output_bytes": dst_glb.stat().st_size,
    }
