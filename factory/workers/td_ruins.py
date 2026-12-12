"""Bombed-out buildings for a tower defence city, all in one GLB (one object each), so the browser loads it once.

Made from pictures (gf gen2d + gf gen3d, guide 17) when the library has them in generated/td_ruins; ruins are
crooked anyway and seen from above, so image-to-3D suits them, unlike whole buildings seen up close (guide 03).
Without them, houses are built from wall cells and scanned materials. Made once per recipe, kept in the unit folder.
"""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Any

from factory.config import PATHS
from factory.workers import polyhaven_worker as poly
from factory.workers.blender_worker import _run_blender_script
from factory.workers.td_units import unit_dir
from factory.workers.web_env import _optimize

_SCRIPT = Path(__file__).with_name("td_ruins_blender.py")
_GEN_SCRIPT = Path(__file__).with_name("td_ruins_gen_blender.py")
GENERATED_DIR = "generated/td_ruins"
# made from pictures: name.glb in GENERATED_DIR; w = its widest side in metres; tris = how many it keeps
GENERATED = [
    {"name": "apartment", "w": 10.0, "tris": 15000},
    {"name": "shop", "w": 7.5, "tris": 12000},
    {"name": "office", "w": 11.0, "tris": 15000},
    {"name": "warehouse", "w": 12.0, "tris": 14000},
    {"name": "church", "w": 9.0, "tris": 14000},
    {"name": "station", "w": 10.0, "tris": 12000},
    {"name": "terrace", "w": 8.0, "tris": 14000},
    {"name": "hotel", "w": 11.0, "tris": 15000},
]
# Poly Haven scans and the size of one tile in metres
MATERIALS = {
    "plaster": ("painted_plaster_wall", 2.5),
    "beige": ("beige_wall_001", 2.5),
    "redbrick": ("red_brick_03", 2.0),
    "brick": ("brick_wall_006", 1.6),
    "inner": ("grey_plaster", 2.5),
    "floor": ("concrete_floor_worn_001", 3.0),
    "rubble": ("brick_gravel", 2.2),
}
# footprints in metres; the camera looks from the south, so a front facing -y is what it sees
HOUSES = [
    {"w": 9.0, "d": 7.0, "floors": 3, "facade": "plaster", "shop": True},
    {"w": 7.0, "d": 6.0, "floors": 2, "facade": "redbrick"},
    {"w": 11.0, "d": 7.5, "floors": 4, "facade": "beige", "shop": True},
    {"w": 6.0, "d": 6.0, "floors": 2, "facade": "plaster"},
    {"w": 8.0, "d": 6.5, "floors": 3, "facade": "redbrick", "shop": True},
    {"w": 5.0, "d": 5.0, "floors": 1, "facade": "beige"},
]
TEXTURE = 1024


def generated() -> list[dict[str, Any]]:
    """The buildings made from pictures that the library has, each with its source file."""
    folder = PATHS.asset_library / GENERATED_DIR
    return [{**g, "src": str(folder / f"{g['name']}.glb")} for g in GENERATED if (folder / f"{g['name']}.glb").exists()]


def recipe_key() -> str:
    gen = [{**g, "size": Path(g["src"]).stat().st_size} for g in generated()]
    code = "".join(p.read_text(encoding="utf-8") for p in (_SCRIPT, _GEN_SCRIPT, Path(__file__)))
    recipe = {"materials": MATERIALS, "houses": HOUSES, "generated": gen, "seed": 7, "texture": TEXTURE, "code": code}
    return hashlib.sha256(json.dumps(recipe, sort_keys=True).encode()).hexdigest()[:12]


def build_ruins(out: Path) -> list[dict[str, Any]]:
    """ruins.glb in out/; returns each house: {name, w, d, height, tris}."""
    key = recipe_key()
    made, info = unit_dir() / f"ruins_{key}.glb", unit_dir() / f"ruins_{key}.json"
    if not (made.exists() and info.exists()):
        gen = generated()
        if gen:
            _make_generated(gen, made, info)
        else:
            _make(made, info)
    out.mkdir(parents=True, exist_ok=True)
    shutil.copy2(made, out / "ruins.glb")
    return json.loads(info.read_text(encoding="utf-8"))


def _make(made: Path, info: Path) -> None:
    unit_dir().mkdir(parents=True, exist_ok=True)
    mats = {}
    for name, (asset, metres) in MATERIALS.items():
        maps = poly.download_texture_set(asset, "1k")["maps"]
        mats[name] = {"diff": maps["diff"], "nor": maps["nor"], "arm": maps["arm"], "metres": metres}
    _run(_SCRIPT, {"seed": 7, "houses": HOUSES, "materials": mats}, made, info)


def _make_generated(gen: list[dict[str, Any]], made: Path, info: Path) -> None:
    unit_dir().mkdir(parents=True, exist_ok=True)
    _run(_GEN_SCRIPT, {"houses": gen}, made, info)


def _run(script: Path, job_data: dict[str, Any], made: Path, info: Path) -> None:
    raw = made.with_suffix(".raw.glb")
    job = unit_dir() / "ruins.job.json"
    job.write_text(json.dumps({**job_data, "out": str(raw), "info": str(info)}), encoding="utf-8")
    try:
        _run_blender_script(script.read_text(encoding="utf-8"), [str(job)], timeout=1800)
        _optimize(raw, made, TEXTURE, keep_objects=True)
    finally:
        job.unlink(missing_ok=True)
        raw.unlink(missing_ok=True)
    for old in unit_dir().glob("ruins_*"):
        if old not in (made, info):
            old.unlink()
