"""One reference picture -> the same object seen from other sides (GPU0, ComfyUI).

Qwen-Image-Edit-2511 with the multiple-angles LoRA (fal, trained on 96 camera poses) turns the camera
around the object; the Lightning LoRA makes it 4-8 steps. Multi-view 3D generators (Hunyuan3D-2mv,
Pixal3D multi-view) need these views: one picture leaves the back of a building to guesswork.
Prompt format of the LoRA: "<sks> {azimuth} {elevation} {distance}".
"""
from __future__ import annotations

import shutil
from pathlib import Path

from factory.config import PATHS
from factory.scheduler.gpu_lock import acquire_gpu0
from factory.utils import comfy_client as comfy

AZIMUTHS = {
    "front": "front view",
    "front_right": "front-right quarter view",
    "right": "right side view",
    "back_right": "back-right quarter view",
    "back": "back view",
    "back_left": "back-left quarter view",
    "left": "left side view",
    "front_left": "front-left quarter view",
}
ELEVATIONS = ("low-angle shot", "eye-level shot", "elevated shot", "high-angle shot")
DISTANCES = ("close-up", "medium shot", "wide shot")
UNET = "qwen_image_edit_2511_int8_convrot.safetensors"
ANGLES_LORA = "qwen-image-edit-2511-multiple-angles-lora.safetensors"
LIGHTNING_LORA = "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors"


def view_prompt(view: str, elevation: str = "eye-level shot", distance: str = "wide shot") -> str:
    """The LoRA's camera prompt for one of AZIMUTHS."""
    if view not in AZIMUTHS:
        raise ValueError(f"view {view!r} is not one of {', '.join(AZIMUTHS)}")
    if elevation not in ELEVATIONS or distance not in DISTANCES:
        raise ValueError(f"elevation is one of {ELEVATIONS}, distance one of {DISTANCES}")
    return f"<sks> {AZIMUTHS[view]} {elevation} {distance}"


def view_graph(image_name: str, prompt: str, prefix: str, seed: int = 7, steps: int = 8, angles: float = 1.0) -> dict:
    """ComfyUI API graph: edit the uploaded picture into the view the prompt names."""
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "FluxKontextImageScale", "inputs": {"image": ["1", 0]}},
        "3": {"class_type": "UNETLoader", "inputs": {"unet_name": UNET, "weight_dtype": "default"}},
        "4": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["3", 0], "lora_name": LIGHTNING_LORA, "strength_model": 1.0}},
        "5": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["4", 0], "lora_name": ANGLES_LORA, "strength_model": angles}},
        "6": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["5", 0], "shift": 3.1}},
        "7": {"class_type": "CFGNorm", "inputs": {"model": ["6", 0], "strength": 1.0}},
        "8": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen_2.5_vl_7b_fp8_scaled.safetensors", "type": "qwen_image", "device": "default"}},
        "9": {"class_type": "VAELoader", "inputs": {"vae_name": "qwen_image_vae.safetensors"}},
        "10": {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["8", 0], "prompt": prompt, "vae": ["9", 0], "image1": ["2", 0]}},
        "11": {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["8", 0], "prompt": "", "vae": ["9", 0], "image1": ["2", 0]}},
        "12": {"class_type": "VAEEncode", "inputs": {"pixels": ["2", 0], "vae": ["9", 0]}},
        "13": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["7", 0], "positive": ["16", 0], "negative": ["17", 0], "latent_image": ["12", 0],
                "seed": int(seed), "steps": int(steps), "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0,
            },
        },
        "14": {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["9", 0]}},
        "15": {"class_type": "SaveImage", "inputs": {"images": ["14", 0], "filename_prefix": prefix}},
        # Without this the edit model drifts from the reference and the camera barely turns (one-photo-to-3d, tested).
        "16": {"class_type": "FluxKontextMultiReferenceLatentMethod", "inputs": {"conditioning": ["10", 0], "reference_latents_method": "index_timestep_zero"}},
        "17": {"class_type": "FluxKontextMultiReferenceLatentMethod", "inputs": {"conditioning": ["11", 0], "reference_latents_method": "index_timestep_zero"}},
    }


def make_views(ref: Path, out_dir: Path, views: list[str], elevation: str = "eye-level shot", distance: str = "wide shot", seed: int = 7, steps: int = 8) -> dict[str, str]:
    """Write out_dir/{view}.png for every view; the reference is kept as out_dir/reference.png."""
    prompts = {v: view_prompt(v, elevation, distance) for v in views}
    out_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ref, out_dir / "reference.png")
    made = {}
    with acquire_gpu0(job_name=f"views:{ref.name}", unload_comfy=False):
        name = comfy.upload_image(str(ref), f"gf_views_{ref.name}")
        for view, prompt in prompts.items():
            prefix = f"gf_views/{ref.stem}_{view}"
            outputs = comfy.run(view_graph(name, prompt, prefix, seed, steps), timeout=900, label=f"view {view}")
            files = [img for node in outputs.values() for img in node.get("images", [])]
            if not files:
                raise RuntimeError(f"ComfyUI made no picture for {view}")
            f = files[-1]
            src = PATHS.comfy_output_dir / f.get("subfolder", "") / f["filename"]
            dst = out_dir / f"{view}.png"
            shutil.copy2(src, dst)
            made[view] = str(dst)
    return made
