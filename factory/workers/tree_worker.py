"""gf tree: grow a tree in Blender (tree_blender.py) -> GLB with "Tree" (bark) and "Tree_Foliage" (leaf cards).

Image-to-3D cannot make a tree crown, so trees are grown from parameters. PRESETS are the looks the games
use; any parameter can be changed on top (tree_blender.DEFAULTS lists them all). CPU only, seconds a tree.
"""
from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any

from factory.workers.blender_worker import _run_blender_script

_SCRIPT = Path(__file__).with_name("tree_blender.py")
NAMES = ("height_m", "trunk_frac", "trunk_radius_frac", "lean_deg", "lean_dir_deg", "crown_shape", "crown_width_frac",
         "branchiness", "gnarl", "density", "leaf_size", "leaf_type", "leaf_colors", "bark_color",
         "flowers", "flower_color", "fruit", "fruit_color", "fruit_size")
# lush, full crowns: the town's street trees, a park's big ones, a scrubby one in the ruins, a dark conifer
PRESETS: dict[str, dict[str, Any]] = {
    "street": {"height_m": 7.0, "trunk_frac": 0.38, "crown_shape": "round", "crown_width_frac": 0.85, "density": 0.95,
               "branchiness": 0.6, "gnarl": 0.3, "leaf_size": 0.55, "leaf_colors": ["#45652b", "#5e7d34", "#33501f"], "bark_color": "#4b4238"},
    "park": {"height_m": 10.0, "trunk_frac": 0.3, "trunk_radius_frac": 0.05, "crown_shape": "oval", "crown_width_frac": 0.95,
             "density": 0.95, "branchiness": 0.7, "gnarl": 0.45, "leaf_size": 0.5, "leaf_colors": ["#3f5f2a", "#58773a", "#2d4720"], "bark_color": "#463c33"},
    "scrub": {"height_m": 4.5, "trunk_frac": 0.2, "lean_deg": 12, "crown_shape": "irregular", "crown_width_frac": 1.0,
              "density": 0.85, "branchiness": 0.8, "gnarl": 0.7, "leaf_size": 0.45, "leaf_colors": ["#56693a", "#6f8244", "#3f5230"], "bark_color": "#51473c"},
    "pine": {"height_m": 11.0, "trunk_frac": 0.25, "crown_shape": "conical", "crown_width_frac": 0.45, "density": 0.95,
             "branchiness": 0.7, "leaf_type": "needle", "leaf_size": 0.4, "leaf_colors": ["#2f4a2a", "#3e5c33", "#233a20"], "bark_color": "#4a3a2e"},
}


def params(preset: str, over: dict[str, Any]) -> dict[str, Any]:
    """A preset with some parameters changed; an unknown preset or parameter is refused by name."""
    if preset not in PRESETS:
        raise ValueError(f"no preset {preset}; there are: {', '.join(PRESETS)}")
    wrong = [k for k in over if k not in NAMES]
    if wrong:
        raise ValueError(f"no parameter {', '.join(wrong)}; there are: {', '.join(NAMES)}")
    return {**PRESETS[preset], **over}


def grow(p: dict[str, Any], seed: int, out: Path, preview: Path | None = None, blender=_run_blender_script) -> dict[str, Any]:
    """Grow one tree to `out` (and a front picture to `preview`); returns height, width, cards, bark faces."""
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        spec = Path(tmp) / "params.json"
        spec.write_text(json.dumps(p), encoding="utf-8")
        log = blender(_SCRIPT.read_text(encoding="utf-8"), [str(spec), str(seed), str(out), *([str(preview)] if preview else [])], timeout=600)
    line = next((ln for ln in log.splitlines() if ln.startswith("TREE ")), None)
    if line is None or not out.exists():
        raise RuntimeError(f"Blender grew no tree:\n{log[-1500:]}")
    return json.loads(line[5:])
