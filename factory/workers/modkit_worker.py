"""Blender modular building kit: clean bevelled pieces on a 4 m grid, UV-mapped in metres for tiling materials.

Use this, not image-to-3D, for anything architectural: generated buildings melt and cannot tile.
"""
from __future__ import annotations

import json
from pathlib import Path

from factory.workers.blender_worker import _run_blender_script

_BLENDER_SCRIPT = Path(__file__).with_name("modkit_blender.py")
GRID_M = 4.0


def build_modkit(out_dir: Path) -> dict:
    """Write one GLB per piece plus modkit.json (size and triangle count of every piece)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    _run_blender_script(_BLENDER_SCRIPT.read_text(encoding="utf-8"), [str(out_dir)], timeout=600)
    manifest = out_dir / "modkit.json"
    if not manifest.exists():
        raise RuntimeError("Blender finished without writing modkit.json")
    return json.loads(manifest.read_text(encoding="utf-8"))
