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


class SceneSpecError(ValueError):
    """The spec is wrong; the message says which key to change."""


def validate(spec: dict[str, Any]) -> None:
    missing = [k for k in REQUIRED if k not in spec]
    if missing:
        raise SceneSpecError(f"spec is missing: {', '.join(missing)}")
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
    for name, s in full["surfaces"].items():
        info = download_texture_set(s["id"], s.get("resolution", "2k"))
        full["surfaces"][name] = {**s, "maps": info["maps"], "size_m": s.get("size_m", info["size_m"])}
    for name, m in full.get("models", {}).items():
        local = str(m).endswith((".glb", ".gltf"))
        asset, res = (m["id"], m.get("resolution", "2k")) if isinstance(m, dict) else (m, "2k")
        src = Path(m) if local else Path(download(asset, res)["file"])
        files = [item["file"] for item in prepare_model(src)]
        pick = m.get("pick") if isinstance(m, dict) else None
        full["models"][name] = [f for f in files if not pick or any(w in Path(f).name for w in pick)]
        if not full["models"][name]:
            raise SceneSpecError(f"models.{name}: pick {pick} matches none of {[Path(f).name for f in files]}")
    kit_dir = Path(full.get("kit_dir") or PATHS.data_root / "staging/modkit_gothic")
    if not (kit_dir / "modkit.json").exists():
        build_modkit(kit_dir)
    full["kit_dir"] = str(kit_dir)
    full["ground"] = {"glb": str(kit_dir / "SM_ground.glb"), **full["ground"]}
    return full
