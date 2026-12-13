"""A character rigged with Blender's Rigify -> a light skinned GLB on the Mixamo skeleton, so every Mixamo clip plays
on it (gf web-char, the shooter's soldiers). The artist's skin weights are kept: each Mixamo bone takes the weights of
the Rigify deform bones it stands for, and the bones Mixamo has no name for give theirs to the nearest one it has.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from factory.workers.blender_worker import _run_blender_script
from factory.workers.rigify_names import MIXAMO_PARENT, chains, mixamo_for

__all__ = ["MIXAMO_PARENT", "chains", "convert", "mixamo_for"]

_BLENDER = Path(__file__).with_name("rigify_mixamo_blender.py")

def convert(src: Path, dst: Path, faces: int = 16000, texture: int = 2048) -> dict[str, Any]:
    """src: a .blend with one Rigify-rigged character. dst: GLB facing +Z, Mixamo bone names, rest pose as made."""
    if not src.is_file():
        raise FileNotFoundError(src)
    dst.parent.mkdir(parents=True, exist_ok=True)
    job = {"src": str(src), "dst": str(dst), "faces": faces, "texture": texture,
           "report": str(dst.with_suffix(".rig.json"))}
    out = _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [json.dumps(job), str(Path(__file__).parent)], timeout=1800)
    report_path = Path(job["report"])
    if not report_path.exists():
        raise RuntimeError(f"the Blender step wrote no report:\n{out[-1500:]}")
    report = json.loads(report_path.read_text(encoding="utf-8"))
    report_path.unlink()
    missing = [b for b in ("Hips", "Spine", "Head", "LeftArm", "RightHand", "LeftUpLeg", "RightFoot") if b not in report["bones"]]
    if missing:
        raise ValueError(f"{src.name}: not a Rigify character (no {', '.join(missing)})")
    return {**report, "glb": str(dst)}
