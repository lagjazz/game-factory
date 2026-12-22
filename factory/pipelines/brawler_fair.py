"""The lantern fair's own things in a brawler (kits/web/brawler wear.js, dragon.js, hung.js): masks and the lion worn by
fighters, the dragon lantern, paper lanterns hung as models. Checked and packed."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from factory.asset_lib import AssetLibError, resolve
from factory.workers.char_worker import _web_glb

WEARS = {"mask_red": "lt_mask_red", "mask_black": "lt_mask_black", "mask_gold": "lt_mask_gold", "lion": "lt_lion_mask"}  # wear.js WEARS
DRAGON = "lt_dragon_head"


def _num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def fair_problems(game: dict[str, Any]) -> list[str]:
    """What is wrong with fighters' wear, arena.dragon and the hung lanterns, in words; nothing: []."""
    wrong = [f"fighters.{k}.wear must be one of {', '.join(WEARS)}" for k, f in game.get("fighters", {}).items() if "wear" in f and f["wear"] not in WEARS]
    d = game["arena"].get("dragon")
    if d is not None and not (isinstance(d, dict) and isinstance(d.get("home"), list) and len(d["home"]) == 3 and all(map(_num, d["home"]))):
        wrong.append("arena.dragon is {home: [x, y, z] where it winds, from: x from which it is seen}")
    calls = any(p.get("hazard", {}).get("kind") == "dragon" for f in game.get("fighters", {}).values() for p in f.get("phases", []))
    if calls and d is None:
        wrong.append("a boss calls the dragon (phases hazard kind \"dragon\"): the arena needs arena.dragon")
    for i, row in enumerate(game["arena"].get("alive", [])):
        if row.get("kind") == "hung" and not isinstance(row.get("model"), str):
            wrong.append(f"arena.alive[{i}] (a hung lantern) needs model, a lib:props name")
    return wrong


def _pack(name: str, dst: Path) -> None:
    try:
        src = resolve(f"lib:props/{name}.glb", dst)
    except AssetLibError as exc:
        raise ValueError(str(exc)) from exc
    dst.parent.mkdir(parents=True, exist_ok=True)
    _web_glb(src, dst)


def pack_fair(game: dict[str, Any], assets: Path) -> dict[str, Any]:
    """The models the fair needs -> assets; what the runtime reads: {wear: {name: url}, dragon: {url, home, from}}."""
    out: dict[str, Any] = {}
    worn = sorted({f["wear"] for f in game["fighters"].values() if f.get("wear")})
    for name in worn:
        _pack(WEARS[name], assets / "wear" / f"{name}.glb")
    if worn:
        out["wear"] = {n: f"./assets/wear/{n}.glb" for n in worn}
    if game["arena"].get("dragon"):
        _pack(DRAGON, assets / "wear" / "dragon.glb")
        out["dragon"] = {**game["arena"]["dragon"], "url": "./assets/wear/dragon.glb"}
    for model in sorted({r["model"] for r in game["arena"].get("alive", []) if r.get("kind") == "hung"}):
        _pack(model, assets / "hung" / f"{model}.glb")
    return out
