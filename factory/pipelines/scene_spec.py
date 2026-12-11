"""Validate a scene spec and turn asset ids into local files. Runs outside Unreal."""
from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

from factory.config import PATHS
from factory.workers.model_prep_worker import prepare_model
from factory.workers.modkit_worker import build_modkit
from factory.workers.polyhaven_worker import download, download_texture_set

REQUIRED = ("level", "surfaces", "slots", "ground", "pieces", "cameras")
# scans of upright masonry: laid flat they look like a fallen wall
WALL_ONLY = {"castle_wall_slates", "old_stone_wall_02", "castle_brick_01", "stone_brick_wall_001"}
EXAMPLES = {
    "level": '"level": "/Game/GF/Maps/MyLevel"',
    "surfaces": '"surfaces": {"stone": {"id": "castle_wall_slates"}, "earth": {"id": "forrest_ground_01"}}',
    "slots": '"slots": {"wall": "stone", "trim": "stone", "roof": "stone"}',
    "ground": '"ground": {"surface": "earth"}',
    "pieces": '"pieces": [{"piece": "wall_gate", "at": [0, 0, 0]}]',
    "cameras": '"cameras": {"hero": {"at": [-9, -27, 1.7], "look": [1, 0, 6], "fov": 58}}',
}


class SceneSpecError(ValueError):
    """The spec is wrong; the message says which key to change."""


def validate(spec: dict[str, Any]) -> None:
    missing = [k for k in REQUIRED if k not in spec]
    if missing:
        raise SceneSpecError("the scene is missing keys; add inside it (in game.json: inside \"scene\"): " + ", ".join(EXAMPLES[k] for k in missing))
    if not str(spec["level"]).startswith("/Game/"):
        raise SceneSpecError("level must start with /Game/")
    surfaces = set(spec["surfaces"])
    used = {("slots", v) for v in spec["slots"].values()} | {("ground", spec["ground"].get("surface"))}
    for n, item in enumerate(spec["pieces"]):
        if "piece" not in item:
            raise SceneSpecError(f"pieces[{n}] has no 'piece'")
        used |= {(f"pieces[{n}].slots", v) for v in item.get("slots", {}).values()}
    for where, name in sorted(used, key=str):
        if name not in surfaces:
            raise SceneSpecError(f"{where} uses surface {name!r}, which is not in surfaces ({', '.join(sorted(surfaces))})")
    if spec["surfaces"][spec["ground"]["surface"]].get("id") in WALL_ONLY:
        raise SceneSpecError("the ground wears a wall texture; add a ground one to surfaces, "
                             'e.g. "earth": {"id": "forrest_ground_01"}, and use "ground": {"surface": "earth"}')
    models = set(spec.get("models", {}))
    for key in ("scatter", "props"):
        for n, item in enumerate(spec.get(key, [])):
            if item.get("model") not in models:
                raise SceneSpecError(f"{key}[{n}] uses model {item.get('model')!r}, which is not in models")
            if key == "scatter" and (len(item.get("area", [])) != 4 or item.get("count", 0) < 1):
                raise SceneSpecError(f"scatter[{n}] needs area [x0, y0, x1, y1] in metres and count >= 1")
    _validate_gameplay(spec.get("gameplay"))
    if not spec["cameras"]:
        raise SceneSpecError("add at least one camera")


def _validate_gameplay(g: dict[str, Any] | None) -> None:
    if g is None:
        return
    if len(g.get("start", [])) not in (2, 3):
        raise SceneSpecError("gameplay.start must be [x, y] or [x, y, yaw]")
    arena = g.get("arena", [])
    if len(arena) != 4 or arena[0] >= arena[2] or arena[1] >= arena[3]:
        raise SceneSpecError("gameplay.arena must be [x0, y0, x1, y1] with x0 < x1 and y0 < y1")
    for where, point in [("start", g["start"])] + [(f"enemies[{i}]", e) for i, e in enumerate(g.get("enemies", []))]:
        if len(point) < 2 or not (arena[0] <= point[0] <= arena[2] and arena[1] <= point[1] <= arena[3]):
            raise SceneSpecError(f"gameplay.{where} must be inside gameplay.arena")


def resolve(spec: dict[str, Any]) -> dict[str, Any]:
    """Return a copy with every texture set, model and kit present on disk."""
    validate(spec)
    full = copy.deepcopy(spec)
    wrong: list[str] = []  # every bad id at once: one per attempt would take all day
    for name, s in full["surfaces"].items():
        try:
            info = download_texture_set(s["id"], s.get("resolution", "2k"))
        except ValueError as exc:
            wrong.append(f"surfaces.{name}: {exc}")
            continue
        full["surfaces"][name] = {**s, "maps": info["maps"], "size_m": s.get("size_m", info["size_m"])}
    for name, m in full.get("models", {}).items():
        local = str(m).endswith((".glb", ".gltf"))
        asset, res = (m["id"], m.get("resolution", "2k")) if isinstance(m, dict) else (m, "2k")
        try:
            src = Path(m) if local else Path(download(asset, res)["file"])
        except ValueError as exc:
            wrong.append(f"models.{name}: {exc}")
            continue
        files = [item["file"] for item in prepare_model(src)]
        pick = m.get("pick") if isinstance(m, dict) else None
        full["models"][name] = [f for f in files if not pick or any(w in Path(f).name for w in pick)]
        if not full["models"][name]:
            wrong.append(f"models.{name}: pick {pick} matches none of {[Path(f).name for f in files]}")
    if wrong:
        raise SceneSpecError("\n".join(wrong))
    kit_dir = Path(full.get("kit_dir") or PATHS.data_root / "staging/modkit_gothic")
    if not (kit_dir / "modkit.json").exists():
        build_modkit(kit_dir)
    full["kit_dir"] = str(kit_dir)
    full["ground"] = {"glb": str(kit_dir / "SM_ground.glb"), **full["ground"]}
    return full
