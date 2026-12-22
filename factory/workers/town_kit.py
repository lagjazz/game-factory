"""What a generated town's houses are made of -> assets/town: scanned surfaces and the Blender detail pieces.

Walls are drawn in the browser to the exact sizes of the building contract (kits/web/shooter/townview.js);
they wear these Poly Haven scans (CC0). Windows, shutters and door surrounds are modelled in Blender
(townkit_blender.py) and set into the openings. Guide 20 has the contract.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from PIL import Image

from factory.workers import polyhaven_worker as poly
from factory.workers.blender_worker import _run_blender_script

TILE = 1024
MAPS = ("diff", "nor", "arm")  # colour; normal; ambient occlusion, roughness, metal (r, g, b)
# slot -> Poly Haven id. The plaster is the face of a house; where it has fallen off, the brick shows.
SURFACES = {
    "plaster": "plaster_grey_04",  # cool grey: the houses are painted in cool tints over it
    "brick": "red_brick_03",
    "concrete": "concrete_wall_008",
    "wood": "wood_floor_worn",
    "tiles": "floor_tiles_02",  # the floors inside: grey stone tiles
    # underfoot (kits/web/shooter/streets.js): road, pavement, square, back lane, depot yard, front garden
    "asphalt": "asphalt_02",
    "pavers": "concrete_pavement",
    "setts": "cobblestone_floor_08",
    "cobble": "cobblestone_05",
    "slabs": "cracked_concrete",
    "weeds": "sparse_grass",
}
_SCRIPT = Path(__file__).with_name("townkit_blender.py")


def recipe_key() -> str:
    """Changes when the surfaces or the pieces' script change, so a build only redoes what is stale."""
    return hashlib.sha256(json.dumps([SURFACES, MAPS, TILE, _SCRIPT.read_text(encoding="utf-8")]).encode()).hexdigest()[:16]


def pack_surface(maps: dict[str, str], out: Path, name: str) -> list[str]:
    """Write one surface's maps as {name}_{map}.webp, TILE square."""
    missing = [m for m in MAPS if m not in maps]
    if missing:
        raise ValueError(f"{name}: no {', '.join(missing)} map")
    files = []
    for m in MAPS:
        img = Image.open(maps[m]).convert("RGB").resize((TILE, TILE), Image.Resampling.LANCZOS)
        dst = out / f"{name}_{m}.webp"
        img.save(dst, quality=92 if m == "nor" else 86)
        files.append(dst.name)
    return files


def build_town_kit(out: Path, fetch=poly.download_texture_set, blender=_run_blender_script) -> dict[str, Any]:
    """Fill `out` with the surfaces, kit.glb and town.json; skipped when town.json already has this recipe."""
    out.mkdir(parents=True, exist_ok=True)
    key = recipe_key()
    manifest = out / "town.json"
    if manifest.exists() and json.loads(manifest.read_text(encoding="utf-8")).get("key") == key:
        return json.loads(manifest.read_text(encoding="utf-8"))
    surfaces = {}
    for name, asset in SURFACES.items():
        got = fetch(asset, "1k")
        pack_surface(got["maps"], out, name)
        surfaces[name] = {"id": asset, "size_m": got["size_m"], "license": "CC0-1.0"}
    blender(_SCRIPT.read_text(encoding="utf-8"), [str(out)], timeout=600)
    pieces_file = out / "kit.json"
    if not (out / "kit.glb").exists() or not pieces_file.exists():
        raise RuntimeError("Blender finished without writing kit.glb and kit.json")
    info = {"key": key, "surfaces": surfaces, "kit": "kit.glb", "pieces": json.loads(pieces_file.read_text(encoding="utf-8"))}
    pieces_file.unlink()
    manifest.write_text(json.dumps(info, indent=1), encoding="utf-8")
    return info
