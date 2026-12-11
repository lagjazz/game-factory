"""Text to motion with NVIDIA Kimodo, as an FBX that `gf ue5-moveset` accepts in place of a Mixamo clip."""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from factory.scheduler.gpu_lock import acquire_gpu0
from factory.workers.blender_worker import _run_blender_script

APP = Path("/mnt/ai/apps/Kimodo")
MODEL = "Kimodo-SOMA-RP-v1.2"
MAX_SECONDS = 10.0
_BLENDER = Path(__file__).with_name("kimodo_blender.py")


def _env() -> dict[str, str]:
    return {
        **os.environ,
        "CUDA_DEVICE_ORDER": "PCI_BUS_ID",
        "CUDA_VISIBLE_DEVICES": "0",
        "TEXT_ENCODER_MODE": "local",
        "CHECKPOINT_DIR": str(APP / "weights"),
        "HF_HUB_DISABLE_TELEMETRY": "1",
    }


def to_fbx(bvh: Path, fbx: Path) -> None:
    """BVH from Kimodo -> FBX with Mixamo bone names and a stand-in skin."""
    _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [str(bvh), str(fbx)])
    if not fbx.exists():
        raise RuntimeError(f"Blender wrote no {fbx.name}")


def generate_motion(prompt: str, out_dir: Path, seconds: float = 3.0, samples: int = 3, seed: int = 1) -> list[Path]:
    """Several takes of one motion. Loading the model takes minutes and a take takes seconds, so ask for a few."""
    if not prompt.strip():
        raise ValueError("prompt is empty")
    if not 1.0 <= seconds <= MAX_SECONDS:
        raise ValueError(f"seconds must be 1-{MAX_SECONDS:.0f}")
    if not 1 <= samples <= 8:
        raise ValueError("samples must be 1-8")
    exe = APP / ".venv/bin/kimodo_gen"
    if not exe.exists():
        raise FileNotFoundError(f"{exe}: run tools/install_tools.sh kimodo")
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        cmd = [str(exe), prompt, "--model", MODEL, "--duration", str(seconds), "--num_samples", str(samples)]
        cmd += ["--seed", str(seed), "--bvh", "--bvh_standard_tpose", "--output", str(Path(tmp) / "take")]
        with acquire_gpu0("kimodo", min_free_mb=18000):
            run = subprocess.run(cmd, env=_env(), capture_output=True, text=True, timeout=1800)
        takes = sorted(Path(tmp).rglob("*.bvh"))
        if run.returncode != 0 or not takes:
            raise RuntimeError(f"Kimodo failed (rc={run.returncode}):\n{run.stderr[-2000:]}")
        out = []
        for i, bvh in enumerate(takes):
            fbx = out_dir / f"take_{i:02d}.fbx"
            shutil.copy2(bvh, fbx.with_suffix(".bvh"))
            to_fbx(bvh, fbx)
            out.append(fbx)
    return out
