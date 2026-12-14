"""A character on the Unreal Mannequin skeleton (UE4 or UE5) -> a GLB on Mixamo bone names with a T-pose rest, so every
Mixamo clip plays on it (gf web-char, the shooter's soldiers). ue_mixamo_blender.py does the Blender part:

1. bones renamed (ue_names.py; skin weights follow the names);
2. arms laid out level to the sides and legs straight down, then that pose made the rest pose, because clips are
   moved over as turns away from the rest pose and Mixamo's rest is a T-pose (an A-pose character would drop its arms).
"""
from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any

from factory.workers.blender_worker import _run_blender_script

_BLENDER = Path(__file__).with_name("ue_mixamo_blender.py")


def convert(src: Path, dst: Path) -> dict[str, Any]:
    """src: a rigged GLB or FBX. Returns bones renamed, degrees each limb was turned, triangles."""
    if not src.is_file():
        raise FileNotFoundError(src)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="gf_uemx_") as tmp:
        job = {"src": str(src), "dst": str(dst), "report": str(Path(tmp) / "report.json")}
        out = _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [json.dumps(job), str(Path(__file__).parent)], timeout=900)
        report = Path(job["report"])
        if not report.exists():
            raise RuntimeError(f"the Blender step wrote no report:\n{(out or '')[-1500:]}")
        return {**json.loads(report.read_text(encoding="utf-8")), "glb": str(dst)}
