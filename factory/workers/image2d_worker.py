"""WF-01 2D Concept Art, Scene Art, Native-RGBA Sprite & Seamless PBR Texture Worker via Local ComfyUI.

Default backend: Qwen Image 2.1 (qwen_image_2.1_int8_convrot + qwen3vl_8b_int8_convrot + qwen_image_2.1_vae_bf16)
  - Superior scene/concept composition, material sharpness, and Chinese/English prompt adherence
  - Native RGBA alpha channel in VAE for clean transparent sprites/icons/props (no chroma halo)
  - Unified T2I + multi-reference Image Edit (character turnarounds, outfit swaps, relighting)
Fallback backend: SD 3.5 Large FP8 (sd3.5_large_fp8_scaled.safetensors)

Enforces empirical Game Factory visual rules automatically so weak LLMs never make rookie mistakes:
  - 3d_concept_prop: isolated studio turntable, NO fire/smoke/particles/VFX, dry solid silhouette
  - 3d_concept_biped: neutral A-pose, full body head-to-toe, clear gaps between arms/torso and legs
  - scene_concept: 16:9 AAA game environment key art with clear foreground/midground/background depth
  - sprite_alpha: native Qwen 2.1 RGBA transparent PNG (or black-bg alpha cutout fallback on sd35)
  - seamless_pbr: tileable top-down albedo + seamless edge blend + deterministic Normal/Roughness/AO PBR maps
"""
from __future__ import annotations

import glob
import os
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

from factory.config import PATHS
from factory.scheduler.gpu_lock import acquire_gpu0
from factory.utils import comfy_client as comfy

COMFY_OUTPUT_DIR = PATHS.comfy_output_dir

# Style-locked prompt templates so weak LLMs only fill the subject phrase
PROMPT_TEMPLATES: dict[str, tuple[str, str]] = {
    "3d_concept_prop": (
        "{subject}, single isolated 3D game prop, three-quarter studio turntable view, neutral flat studio lighting, "
        "solid neutral dark gray background, crisp architectural edges, dry solid surface, no fire, no smoke, "
        "no glowing particles, no floating debris, ultra sharp PBR material detail",
        "fire, flames, smoke, particles, magic aura, multiple objects, cropped, blurry, watermark, text, ground shadows",
    ),
    "3d_concept_biped": (
        "{subject}, full body character design sheet, front view, strict neutral A-pose with arms 45 degrees away from torso "
        "and legs slightly apart, head to boots fully visible, solid plain gray background, even studio lighting, "
        "no handheld weapon, no flowing smoke, clean silhouette for 3D rigging",
        "cropped, sitting, action pose, arms touching body, holding weapon, fire, smoke, background clutter, text, watermark",
    ),
    "scene_concept": (
        "{subject}, AAA video game environment concept art, wide cinematic composition, rich atmospheric depth with "
        "clear foreground midground and background landmarks, dramatic motivated lighting, crisp architectural and "
        "material detail, painterly realism, no UI elements, no text, no watermark",
        "text, watermark, UI overlay, HUD, border frame, blurry, lowres, distorted perspective",
    ),
    "sprite_alpha": (
        "{subject}, crisp stylized 2D game sprite icon, centered with generous margin, clean silhouette, "
        "vibrant readable colors, game UI art",
        "text, watermark, border frame, cropped, blurry, busy background",
    ),
    "painted_cutout": (
        "{subject}, hand-painted 2D side-scroller game scenery, painterly realistic brushwork, muted natural colours, "
        "soft rim light, no outlines, isolated on empty transparent background",
        "cartoon, thick outlines, cel shading, icon, sticker, text, watermark, frame, sky, background scenery, ground plane",
    ),
    "seamless_pbr": (
        "seamless tileable top-down PBR albedo texture of {subject}, flat orthogonal view, even diffuse lighting, "
        "no directional shadows, no perspective distortion, high detail game material",
        "perspective, horizon, sky, objects, shadows, watermark, text, blurry",
    ),
}

DEFAULT_SIZES: dict[str, tuple[int, int]] = {
    "3d_concept_prop": (1024, 1024),
    "3d_concept_biped": (1024, 1024),
    "scene_concept": (1344, 768),
    "sprite_alpha": (1024, 1024),
    "seamless_pbr": (1024, 1024),
}


def make_seamless_tile(albedo_path: Path, border_frac: float = 0.12) -> None:
    """Apply a smooth cosine edge crossfade on a half-shifted copy so the tile wraps seamlessly."""
    img = Image.open(albedo_path).convert("RGB")
    arr = np.asarray(img, dtype=np.float32)
    h, w, _ = arr.shape
    shifted = np.roll(np.roll(arr, h // 2, axis=0), w // 2, axis=1)

    by = max(8, int(h * border_frac))
    bx = max(8, int(w * border_frac))

    # Build a 2D weight mask: 1.0 in interior, smoothly tapering to 0.0 at edges
    wy = np.ones(h, dtype=np.float32)
    ramp_y = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, by, dtype=np.float32)))
    wy[:by] = ramp_y
    wy[-by:] = ramp_y[::-1]

    wx = np.ones(w, dtype=np.float32)
    ramp_x = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, bx, dtype=np.float32)))
    wx[:bx] = ramp_x
    wx[-bx:] = ramp_x[::-1]

    mask = (wy[:, None] * wx[None, :])[:, :, None]
    blended = arr * mask + shifted * (1.0 - mask)
    Image.fromarray(np.clip(blended, 0, 255).astype(np.uint8), mode="RGB").save(albedo_path)


def derive_pbr_maps_from_albedo(albedo_path: Path, out_dir: Path, strength: float = 2.2) -> dict:
    """Deterministically derive Normal (OpenGL +Y), Roughness, and AO maps from an albedo PNG."""
    out_dir.mkdir(parents=True, exist_ok=True)
    img = Image.open(albedo_path).convert("RGB")
    arr = np.asarray(img, dtype=np.float32) / 255.0
    # Perceived luminance height proxy
    h = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    # Periodic Sobel gradients (preserves seamless tiling!)
    gx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * strength
    gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * strength
    nz = np.ones_like(h)
    norm = np.sqrt(gx * gx + gy * gy + nz * nz) + 1e-6
    nx = (-gx / norm) * 0.5 + 0.5
    ny = (gy / norm) * 0.5 + 0.5  # OpenGL +Y
    nzc = (nz / norm) * 0.5 + 0.5

    normal_img = np.stack([nx, ny, nzc], axis=-1)
    normal_path = out_dir / f"{albedo_path.stem}_normal.png"
    Image.fromarray((np.clip(normal_img, 0, 1) * 255).astype(np.uint8), mode="RGB").save(normal_path)

    # Roughness: darker crevices rougher (0.45..0.96)
    rough = np.clip(0.92 - h * 0.35, 0.45, 0.96)
    rough_path = out_dir / f"{albedo_path.stem}_roughness.png"
    Image.fromarray((rough * 255).astype(np.uint8), mode="L").save(rough_path)

    # AO: subtle cavity darkening
    ao = np.clip(0.55 + h * 0.45, 0.35, 1.0)
    ao_path = out_dir / f"{albedo_path.stem}_ao.png"
    Image.fromarray((ao * 255).astype(np.uint8), mode="L").save(ao_path)

    return {
        "albedo": str(albedo_path),
        "normal": str(normal_path),
        "roughness": str(rough_path),
        "ao": str(ao_path),
    }


def _qwen21_t2i_graph(
    pos_prompt: str,
    neg_prompt: str,
    seed: int,
    width: int,
    height: int,
    prefix: str,
    steps: int = 25,
) -> dict:
    """ComfyUI Qwen Image 2.1 T2I graph (int8_convrot DiT + Qwen3-VL-8B + native-RGBA bf16 VAE)."""
    return {
        "451": {
            "class_type": "UNETLoader",
            "inputs": {
                "unet_name": "qwen_image_2.1_int8_convrot.safetensors",
                "weight_dtype": "default",
            },
        },
        "469": {
            "class_type": "QwenImage21Cache",
            "inputs": {
                "model": ["451", 0],
                "device": "auto",
                "dtype": "default",
            },
        },
        "453": {
            "class_type": "CLIPLoader",
            "inputs": {
                "clip_name": "qwen3vl_8b_int8_convrot.safetensors",
                "type": "qwen_image",
                "device": "default",
            },
        },
        "454": {
            "class_type": "VAELoader",
            "inputs": {"vae_name": "qwen_image_2.1_vae_bf16.safetensors"},
        },
        "452": {
            "class_type": "TextEncodeQwenImage21",
            "inputs": {
                "clip": ["453", 0],
                "prompt": pos_prompt,
                "negative_prompt": neg_prompt,
                "resolution": int(max(width, height)),
                "vae": ["454", 0],
            },
        },
        "456": {
            "class_type": "EmptyLatentImage",
            "inputs": {"width": int(width), "height": int(height), "batch_size": 1},
        },
        "458": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["469", 0],
                "seed": int(seed),
                "steps": int(steps),
                "cfg": 1.0,
                "sampler_name": "euler",
                "scheduler": "simple",
                "positive": ["452", 0],
                "negative": ["452", 1],
                "latent_image": ["456", 0],
                "denoise": 1.0,
            },
        },
        "457": {
            "class_type": "VAEDecode",
            "inputs": {"samples": ["458", 0], "vae": ["454", 0]},
        },
        "461": {
            "class_type": "SaveImage",
            "inputs": {"images": ["457", 0], "filename_prefix": prefix},
        },
    }


def _qwen21_edit_graph(
    uploaded_names: list[str],
    instruction: str,
    neg_prompt: str,
    seed: int,
    resolution: int,
    prefix: str,
    steps: int = 25,
) -> dict:
    """ComfyUI Qwen Image 2.1 Edit graph supporting 1..N reference images."""
    graph: dict = {
        "451": {
            "class_type": "UNETLoader",
            "inputs": {
                "unet_name": "qwen_image_2.1_int8_convrot.safetensors",
                "weight_dtype": "default",
            },
        },
        "469": {
            "class_type": "QwenImage21Cache",
            "inputs": {
                "model": ["451", 0],
                "device": "auto",
                "dtype": "default",
            },
        },
        "453": {
            "class_type": "CLIPLoader",
            "inputs": {
                "clip_name": "qwen3vl_8b_int8_convrot.safetensors",
                "type": "qwen_image",
                "device": "default",
            },
        },
        "454": {
            "class_type": "VAELoader",
            "inputs": {"vae_name": "qwen_image_2.1_vae_bf16.safetensors"},
        },
    }

    encode_inputs: dict = {
        "clip": ["453", 0],
        "prompt": instruction,
        "negative_prompt": neg_prompt,
        "resolution": int(resolution),
        "vae": ["454", 0],
    }
    for idx, img_name in enumerate(uploaded_names):
        node_id = f"q21ref_{idx}"
        graph[node_id] = {
            "class_type": "LoadImage",
            "inputs": {"image": img_name},
        }
        encode_inputs[f"images.image_{idx}"] = [node_id, 0]

    graph["452"] = {
        "class_type": "TextEncodeQwenImage21",
        "inputs": encode_inputs,
    }
    graph["458"] = {
        "class_type": "KSampler",
        "inputs": {
            "model": ["469", 0],
            "seed": int(seed),
            "steps": int(steps),
            "cfg": 1.0,
            "sampler_name": "euler",
            "scheduler": "simple",
            "positive": ["452", 0],
            "negative": ["452", 1],
            "latent_image": ["452", 2],
            "denoise": 1.0,
        },
    }
    graph["457"] = {
        "class_type": "VAEDecode",
        "inputs": {"samples": ["458", 0], "vae": ["454", 0]},
    }
    graph["461"] = {
        "class_type": "SaveImage",
        "inputs": {"images": ["457", 0], "filename_prefix": prefix},
    }
    return graph


def _sd35_graph(pos_prompt: str, neg_prompt: str, seed: int, width: int, height: int, prefix: str, steps: int = 24) -> dict:
    """Fallback ComfyUI SD 3.5 Large FP8 graph (single checkpoint)."""
    return {
        "1": {
            "class_type": "CheckpointLoaderSimple",
            "inputs": {"ckpt_name": "sd3.5_large_fp8_scaled.safetensors"},
        },
        "2": {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": pos_prompt, "clip": ["1", 1]},
        },
        "3": {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": neg_prompt, "clip": ["1", 1]},
        },
        "4": {
            "class_type": "EmptySD3LatentImage",
            "inputs": {"width": int(width), "height": int(height), "batch_size": 1},
        },
        "5": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["1", 0],
                "positive": ["2", 0],
                "negative": ["3", 0],
                "latent_image": ["4", 0],
                "seed": int(seed),
                "steps": int(steps),
                "cfg": 4.5,
                "sampler_name": "euler",
                "scheduler": "sgm_uniform",
                "denoise": 1.0,
            },
        },
        "6": {"class_type": "VAEDecode", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},
        "7": {"class_type": "SaveImage", "inputs": {"images": ["6", 0], "filename_prefix": prefix}},
    }


def _wrap_qwen21_rgba(prompt: str) -> str:
    """Wrap prompt with Qwen Image 2.1's native RGBA transparent-background phrasing."""
    return (
        f"This is an RGBA image with transparency. {prompt}. "
        "The image has alpha channel and the background is transparent."
    )


def generate_2d_asset(
    subject: str,
    dst_png: Path,
    mode: str = "3d_concept_prop",
    backend: str = "qwen21",
    width: int | None = None,
    height: int | None = None,
    seed: int = 42,
    steps: int = 25,
    rgba: bool = False,
) -> dict:
    """Generate a style-locked 2D concept, scene art, alpha sprite, or seamless PBR material via local ComfyUI."""
    t0 = time.time()
    dst_png.parent.mkdir(parents=True, exist_ok=True)

    def_w, def_h = DEFAULT_SIZES.get(mode, (1024, 1024))
    w = int(width or def_w)
    h = int(height or def_h)

    pos_tpl, neg_prompt = PROMPT_TEMPLATES.get(mode, PROMPT_TEMPLATES["3d_concept_prop"])
    pos_prompt = pos_tpl.format(subject=subject)

    want_native_rgba = (backend == "qwen21") and (rgba or mode in ("sprite_alpha", "painted_cutout"))
    if want_native_rgba:
        pos_prompt = _wrap_qwen21_rgba(pos_prompt)
    elif mode == "sprite_alpha" and backend == "sd35":
        pos_prompt = f"{pos_prompt}, solid pure black background"

    prefix = f"gf_2d/{dst_png.stem}_{backend}_s{seed}"
    if backend == "qwen21":
        graph = _qwen21_t2i_graph(pos_prompt, neg_prompt, seed, w, h, prefix, steps=steps)
    elif backend == "sd35":
        graph = _sd35_graph(pos_prompt, neg_prompt, seed, w, h, prefix, steps=min(steps, 28))
    else:
        raise ValueError(f"Unsupported 2D backend: {backend}")

    with acquire_gpu0(job_name=f"gen2d:{backend}:{mode}:{dst_png.stem}", unload_comfy=False):
        comfy.run(graph, timeout=420, label=f"gen2d_{backend}_{mode}")

    cands = sorted(glob.glob(str(COMFY_OUTPUT_DIR / f"{prefix}*.png")), key=os.path.getmtime)
    if not cands:
        raise FileNotFoundError(f"ComfyUI gen2d produced no PNG matching {prefix}*.png")
    shutil.copy2(cands[-1], dst_png)

    out_img = Image.open(dst_png)
    has_alpha = out_img.mode == "RGBA"
    res: dict = {
        "backend": backend,
        "mode": mode,
        "subject": subject,
        "width": out_img.width,
        "height": out_img.height,
        "image_mode": out_img.mode,
        "native_rgba": bool(want_native_rgba and has_alpha),
        "seed": seed,
        "steps": steps,
        "output": str(dst_png),
        "elapsed_s": round(time.time() - t0, 2),
        "license_tier": "commercial_safe",
    }

    if mode == "seamless_pbr":
        make_seamless_tile(dst_png, border_frac=0.12)
        res["seamless_blended"] = True
        res["pbr_maps"] = derive_pbr_maps_from_albedo(dst_png, dst_png.parent)
    elif mode == "sprite_alpha" and not has_alpha:
        # Fallback black-background alpha cutout (mainly for sd35)
        img = out_img.convert("RGB")
        arr = np.asarray(img, dtype=np.float32)
        lum = np.max(arr, axis=-1)
        alpha = np.clip((lum - 14.0) / 28.0, 0.0, 1.0) * 255.0
        rgba_arr = np.dstack([arr.astype(np.uint8), alpha.astype(np.uint8)])
        Image.fromarray(rgba_arr, mode="RGBA").save(dst_png)
        res["alpha_cutout"] = True
        res["image_mode"] = "RGBA"

    return res


def edit_2d_asset(
    ref_images: list[Path],
    instruction: str,
    dst_png: Path,
    resolution: int = 1024,
    seed: int = 42,
    steps: int = 25,
    rgba: bool = False,
) -> dict:
    """Edit or derive consistent concept art / turnarounds / relighting via Qwen Image 2.1 Edit."""
    if not ref_images:
        raise ValueError("At least one reference image is required for edit_2d_asset")
    t0 = time.time()
    dst_png.parent.mkdir(parents=True, exist_ok=True)

    prompt = _wrap_qwen21_rgba(instruction) if rgba else instruction
    prefix = f"gf_2d_edit/{dst_png.stem}_s{seed}"

    with acquire_gpu0(job_name=f"edit2d:qwen21:{dst_png.stem}", unload_comfy=False):
        uploaded = [comfy.upload_image(str(p), name=f"gf_edit_{i}_{p.name}") for i, p in enumerate(ref_images)]
        graph = _qwen21_edit_graph(uploaded, prompt, "", seed, resolution, prefix, steps=steps)
        comfy.run(graph, timeout=420, label=f"edit2d_qwen21_{dst_png.stem}")

    cands = sorted(glob.glob(str(COMFY_OUTPUT_DIR / f"{prefix}*.png")), key=os.path.getmtime)
    if not cands:
        raise FileNotFoundError(f"ComfyUI edit2d produced no PNG matching {prefix}*.png")
    shutil.copy2(cands[-1], dst_png)

    out_img = Image.open(dst_png)
    return {
        "backend": "qwen21_edit",
        "ref_images": [str(p) for p in ref_images],
        "instruction": instruction,
        "width": out_img.width,
        "height": out_img.height,
        "image_mode": out_img.mode,
        "native_rgba": bool(rgba and out_img.mode == "RGBA"),
        "seed": seed,
        "steps": steps,
        "output": str(dst_png),
        "elapsed_s": round(time.time() - t0, 2),
        "license_tier": "commercial_safe",
    }
