"""What a tower defence battlefield is made of: scanned ground, plants, junk, sky, simulated smoke -> assets/env.

Where things stand is decided in the browser (kits/web/td/scenery.js), which knows the roads; this only delivers the files.
"""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from factory.workers import flipbook_worker
from factory.workers import polyhaven_worker as poly
from factory.workers.model_prep_worker import prepare_model
from factory.workers.td_ruins import build_ruins
from factory.workers.td_ruins import recipe_key as ruins_key
from factory.workers.web_env import web_model

TILE = 1024
SKIES = {"day": "kloofendal_48d_partly_cloudy_puresky", "dusk": "belfast_sunset_puresky", "night": "kloppenheim_02_puresky", "battle": "belfast_sunset_puresky"}
# order matters: the ground shader knows the layers by number; metres = size of one tile in the game
LAYERS = ("grass", "dirt", "road", "burnt", "rock")
THEMES: dict[str, dict[str, Any]] = {
    "field": {
        "ground": {"grass": ("sparse_grass", 3.2), "dirt": ("brown_mud_dry", 2.9), "road": ("cobblestone_floor_08", 2.6), "burnt": ("burned_ground_01", 2.6), "rock": ("rock_wall_08", 4.5)},
        "models": {
            "tree": ["tree_small_02"], "big": ["island_tree_01", "island_tree_02"], "dead": ["dead_tree_trunk", "tree_stump_01"], "grass": ["grass_medium_01"], "shrub": ["shrub_01", "shrub_04"], "rock": ["rock_moss_set_01"],
            "junk": ["concrete_road_barrier", "barrel_03", "old_tyre"],
        },
        # how the ground shader treats the layers: green = tint the first layer like grass; dirt and road = colour factors; nature = share of plants
        "paint": {"green": 1, "dirt": 0.62, "road": [0.74, 0.71, 0.68], "nature": 1,
                  "open": {"first": [0.7, 1.04, 0.62], "road": [0.8, 0.78, 0.74], "woods": {"count": 3000, "tall": 6.5, "tint": [0.68, 0.92, 0.6]}}},  # open: over these when the land goes on to the horizon (td/beyond.js)
    },
    "city": {  # a bombed town: cracked asphalt, concrete yards, heaps of brick; ruined houses from td_ruins
        "ground": {"grass": ("rubble", 3.4), "dirt": ("brick_gravel", 2.4), "road": ("asphalt_02", 3.2), "burnt": ("burned_ground_01", 2.6), "rock": ("rough_block_wall", 3.0)},
        "models": {
            "tree": ["tree_small_02"], "big": [], "dead": ["dead_tree_trunk"], "grass": ["grass_medium_01"], "shrub": ["shrub_01"], "rock": [],
            "junk": ["concrete_road_barrier", "concrete_road_barrier_02", "barrel_03", "old_tyre", "metal_trash_can", "trashbag", "wooden_military_crate"],
            "car": ["covered_car"],
        },
        "paint": {"green": 0, "dirt": 0.85, "road": [0.6, 0.6, 0.64], "nature": 0.25, "open": {"puff": [0.46, 0.44, 0.41], "earth": [0.8, 0.8, 0.82], "road": [0.62, 0.63, 0.66], "first": [0.5, 0.53, 0.55], "rock": [0.72, 0.74, 0.78], "rockSat": 0.4, "woods": {"count": 240, "tall": 5.5, "thick": 0.4}}},  # dark asphalt on grey dust
        "ruins": True,
    },
    "coast": {  # coastal beachhead: sandy shore, sea cliffs, seawall concrete roads, landing barriers & Sweethome ocean
        "ground": {"grass": ("coast_sand_rocks_02", 3.4), "dirt": ("aerial_beach_01", 3.0), "road": ("gravel_concrete_03", 2.8), "burnt": ("burned_ground_01", 2.6), "rock": ("rock_face_03", 4.2)},
        "models": {
            "tree": ["tree_small_02"], "big": ["island_tree_01", "island_tree_02"], "dead": ["dead_tree_trunk", "tree_stump_01"], "grass": ["grass_medium_01"], "shrub": ["shrub_01", "shrub_04"], "rock": ["rock_moss_set_01"],
            "junk": ["concrete_road_barrier", "concrete_road_barrier_02", "barrel_03", "wooden_military_crate", "old_tyre"],
        },
        "paint": {"green": 0, "dirt": 0.88, "road": [0.76, 0.75, 0.72], "nature": 0.55, "open": {"puff": [0.55, 0.48, 0.37], "woods": {"count": 2400, "tall": 6.5, "tint": [0.78, 0.98, 0.72]}}},
    },
    "desert": {  # slot-canyon crossing at golden hour: sand over sandstone, quiver trees and boulder fields, wind-blown dust
        "ground": {"grass": ("sand_01", 3.2), "dirt": ("sandstone_cracks", 3.0), "road": ("rocky_trail_02", 3.0), "burnt": ("red_laterite_soil_stones", 2.8), "rock": ("white_sandstone_blocks_02", 4.5)},
        "models": {
            "tree": ["othonna_cerarioides", "leipoldtia_schultzei"], "big": ["quiver_tree_02"], "dead": ["dead_tree_trunk", "tree_stump_01"],
            "grass": ["cheiridopsis_succulent"], "shrub": ["cheiridopsis_succulent"], "rock": ["boulder_01", "namaqualand_boulder_02", "rock_09"],
            "junk": ["concrete_road_barrier", "barrel_03", "wooden_military_crate"],
        },
        # dust > 0 makes the kit drift sand motes sideways; the air is a warm suspended-sand haze; standard dusk light already suits the canyon, so no mood override
        "paint": {
            "green": 0, "dirt": 0.9, "road": [1.0, 0.96, 0.88], "nature": 0.3, "rock": [1.06, 0.94, 0.8], "dust": 1, "open": {"first": [1.0, 0.93, 0.76], "earth": [0.98, 0.86, 0.62], "road": [1.0, 0.9, 0.72], "dust": 1, "puff": [0.66, 0.5, 0.33], "woods": {"count": 420, "tall": 5.5, "thick": 0.52, "tint": [0.95, 1.12, 0.72]}},
            "air": {"haze": 0xE8C9A0, "sky": 0.8, "near": 55, "far": 175},
        },
    },
    "snow": {  # high mountain pass in a snowfall: deep snow, frozen asphalt, fir forest, pale cold air
        "ground": {"grass": ("snow_02", 3.4), "dirt": ("snow_01", 3.0), "road": ("asphalt_snow", 3.0), "burnt": ("snow_05", 2.8), "rock": ("rocky_terrain_02", 4.5)},
        "models": {
            "tree": ["fir_sapling_medium", "pine_sapling_medium"], "big": ["fir_tree_01", "pine_tree_01"], "dead": ["dead_tree_trunk", "tree_stump_01"],
            "grass": ["dry_branches_medium_01"], "shrub": ["dry_branches_medium_01"], "rock": ["boulder_01"],
            "junk": ["concrete_road_barrier", "barrel_03", "wooden_military_crate"],
        },
        # air: scenery merges this over its lighting table (env intensity, haze, fog reach); mood does the same to the time-of-day light in mood.js;
        # rock = cliff-face tint; frost = share of snow dust on plants and junk; snowfall > 0 makes the kit snow
        "paint": {
            "green": 0, "dirt": 0.85, "road": [0.9, 0.92, 0.97], "nature": 0.45, "rock": [0.9, 0.94, 1.02], "open": {"puff": [0.72, 0.76, 0.82], "rock": [0.72, 0.8, 0.94], "rockSat": 0.15, "frost": 0.27, "woods": {"count": 3200, "tall": 8, "tint": [0.86, 0.95, 1.0]}}, "frost": 0.35, "snowfall": 1,
            "air": {"haze": 0xDDE6F2, "sky": 0.85, "near": 58, "far": 180},
            "mood": {"sun": 0xEFF2FA, "power": 4.4, "sky": 0xB9CBE4, "soil": 0x7E8794, "fill": 0.62, "haze": 0xDDE6F2, "void": 0x4A5462, "near": 62, "far": 215, "exposure": 1.05, "env": 0.55, "dark": [0.9, 0.97, 1.12], "light": [1.02, 1.0, 0.96], "grade": 0.5},
        },
    },
}


class ThemeError(ValueError):
    """No such theme."""


def _image(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB").resize((TILE, TILE), Image.Resampling.LANCZOS))


def ground_sheets(sets: list[dict[str, Any]], out: Path) -> dict[str, str]:
    """All layers under each other: one colour picture, one with normal x, normal y, roughness."""
    colour = np.concatenate([_image(s["maps"]["diff"]) for s in sets])
    detail = np.concatenate([np.dstack([_image(s["maps"]["nor"])[..., :2], _image(s["maps"]["arm"])[..., 1]]) for s in sets])
    Image.fromarray(colour).save(out / "ground_colour.webp", quality=88)
    Image.fromarray(detail).save(out / "ground_detail.webp", quality=90)
    return {"colour": "ground_colour.webp", "detail": "ground_detail.webp"}


MAX_TREE_MB = 200


def _models(ids: list[str], out: Path) -> list[dict[str, Any]]:
    found = []
    for asset in ids:
        parts = [Path(p["file"]) for p in prepare_model(Path(poly.download(asset, "1k")["file"]))]
        small = [p for p in parts if p.stat().st_size < MAX_TREE_MB << 20] or sorted(parts, key=lambda p: p.stat().st_size)[:1]
        body = [p for p in small if p.stem == asset]  # a prop in parts (car and wheels, can and lid): its main part only
        for p in body or small[:2 if asset != "rock_moss_set_01" else 3]:
            m = web_model(p)
            shutil.copy2(m["file"], out / Path(m["file"]).name)
            found.append({"glb": Path(m["file"]).name, "id": asset, **{k: m[k] for k in ("tris", "height", "radius")}})
    return found


def build_td_env(theme: str, lighting: str, out: Path) -> dict[str, Any]:
    """Write every file the battlefield needs and env.json. Kept until the theme, the light or this code changes."""
    if theme not in THEMES:
        raise ThemeError(f"map.theme must be one of: {', '.join(THEMES)}")
    spec = THEMES[theme]
    code = Path(__file__).read_text(encoding="utf-8") + Path(flipbook_worker.__file__).read_text(encoding="utf-8")
    houses = ruins_key() if spec.get("ruins") else ""  # the houses change when pictures are added to the library
    key = hashlib.sha256(json.dumps([theme, lighting, code, houses]).encode()).hexdigest()[:16]
    manifest = out / "env.json"
    if manifest.exists() and json.loads(manifest.read_text(encoding="utf-8")).get("key") == key:
        return json.loads(manifest.read_text(encoding="utf-8"))
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    sets = [poly.download_texture_set(spec["ground"][name][0], "1k") for name in LAYERS]
    shutil.copy2(poly.download(SKIES[lighting], "1k")["file"], out / "sky.hdr")
    env = {
        "key": key, "lighting": lighting, "sky": "sky.hdr",
        "ground": {**ground_sheets(sets, out), "metres": [spec["ground"][name][1] for name in LAYERS]},
        "models": {name: _models(ids, out) for name, ids in spec["models"].items()},
        "flipbooks": flipbook_worker.bake_all(out),
        "paint": spec["paint"],
    }
    if spec.get("ruins"):
        env["ruins"] = {"glb": "ruins.glb", "houses": build_ruins(out)}
    manifest.write_text(json.dumps(env), encoding="utf-8")
    return env
