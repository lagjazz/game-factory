"""Text to motion with Tencent HY-Motion 1.0, through ComfyUI (ComfyUI-HY-Motion1): FBX takes on Mixamo bones.

The billion-parameter model reads an English sentence and moves a whole body: walks, gestures, falls, climbs,
fights. ComfyUI writes each take on HY-Motion's own skeleton (SMPL-H, fingers included); hymotion_blender.py
rebuilds that as a Mixamo skeleton (names, and bones along the limbs), so the takes drop straight into a
character's `clips` (gf web-char) like any Mixamo clip. Not the node's own Mixamo retarget: it guesses the scale
from the first frame (a take that starts crouched comes out half a metre off the ground) and caps it at 10.
"""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path

from factory.config import PATHS
from factory.scheduler.gpu_lock import acquire_gpu0
from factory.utils import comfy_client as comfy
from factory.workers.blender_worker import _run_blender_script
from factory.workers.smplh_mixamo import table

MODEL = "HY-Motion-1.0"
LLM = "Qwen3-8B-bnb-4bit"  # the text encoder, 4-bit: about 5 GB instead of 16
MAX_SECONDS = 12.0
MAX_WORDS = 60
_BLENDER = Path(__file__).with_name("hymotion_blender.py")


def check_request(prompt: str, seconds: float, samples: int) -> None:
    """Raise ValueError for what the model cannot take."""
    if not prompt.strip():
        raise ValueError("prompt is empty")
    if re.search(r"[^\x00-\x7f]", prompt):
        raise ValueError("write the prompt in English: the model reads English only")
    if len(prompt.split()) > MAX_WORDS:
        raise ValueError(f"keep the prompt under {MAX_WORDS} words")
    if not 0.5 <= seconds <= MAX_SECONDS:
        raise ValueError(f"seconds must be 0.5-{MAX_SECONDS:.0f}")
    if not 1 <= samples <= 4:
        raise ValueError("samples must be 1-4")


def hymotion_graph(prompt: str, seconds: float, seed: int, samples: int, out_dir: str) -> dict:
    """The ComfyUI API graph: text -> motion -> FBX on HY-Motion's own skeleton, under output/out_dir."""
    return {
        "1": {"class_type": "HYMotionLoadNetwork", "inputs": {"model_name": MODEL}},
        "2": {"class_type": "HYMotionLoadLLM", "inputs": {"model_name": LLM, "quantization": "bnb-4bit", "offload_to_cpu": False}},
        "3": {"class_type": "HYMotionEncodeText", "inputs": {"llm": ["2", 0], "text": prompt}},
        "4": {
            "class_type": "HYMotionGenerate",
            "inputs": {
                "network": ["1", 0], "conditioning": ["3", 0], "duration": float(seconds), "seed": int(seed),
                "cfg_scale": 5.0, "num_samples": int(samples),
            },
        },
        "5": {
            "class_type": "HYMotionExportFBX",
            "inputs": {
                "motion_data": ["4", 0], "output_dir": out_dir, "filename_prefix": "take",
                "custom_fbx_path": "", "yaw_offset": 0.0, "scale": 0.0,
            },
        },
    }


def to_mixamo(src: Path, dst: Path) -> None:
    """One HY-Motion take (SMPL-H) -> the same motion on a Mixamo skeleton, standing on the floor."""
    _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [str(src), str(dst), json.dumps(table())])
    if not dst.exists():
        raise RuntimeError(f"Blender wrote no {dst.name}")


def generate_motion(prompt: str, out_dir: Path, seconds: float = 3.0, samples: int = 3, seed: int = 1) -> list[Path]:
    """out_dir/take_NN.fbx, one per sample. The first run loads the model (a minute or two); takes are quick."""
    check_request(prompt, seconds, samples)
    job = f"gf_motion/{uuid.uuid4().hex[:10]}"
    with acquire_gpu0(job_name="hymotion", unload_comfy=False):
        comfy.run(hymotion_graph(prompt, seconds, seed, samples, job), timeout=1800, label="hymotion")
    made = sorted((PATHS.comfy_output_dir / job).glob("*.fbx"))
    if not made:
        raise RuntimeError(f"HY-Motion wrote no FBX under {PATHS.comfy_output_dir / job}: see the ComfyUI log")
    out_dir.mkdir(parents=True, exist_ok=True)
    out = []
    for i, src in enumerate(made):
        dst = out_dir / f"take_{i:02d}.fbx"
        to_mixamo(src, dst)
        out.append(dst)
    (out_dir / "prompt.txt").write_text(f"{prompt}\nseconds={seconds} seed={seed} generator=hymotion\n", encoding="utf-8")
    return out
