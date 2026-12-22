"""Things a brawler's fighters pick up off the street and swing (kits/web/brawler/arms.js): checked and packed."""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from factory.asset_lib import AssetLibError, resolve
from factory.workers.char_worker import _web_glb

KINDS = ("pole", "bamboo", "bench", "umbrella", "spear", "blades", "iron")  # arms.js ARMS; models lib:weapons/arm_KIND.glb
LOOKS = {"iron": "umbrella"}  # a kind drawn with another's model (arms.js looks)


def _xy(v: Any) -> bool:
    return isinstance(v, list) and len(v) == 2 and all(isinstance(c, (int, float)) and not isinstance(c, bool) for c in v)


def arms_problems(game: dict[str, Any]) -> list[str]:
    """What is wrong with arena.arms and the fighters' own weapons, in words; nothing: []."""
    known = f"one of {', '.join(KINDS)}"
    wrong = [f"fighters.{k}.arm must be {known}" for k, f in game.get("fighters", {}).items() if "arm" in f and f["arm"] not in KINDS]
    wrong += [f"fighters.{k}.stilts (metres of stilt under its feet) must be 0.3 to 1.2" for k, f in game.get("fighters", {}).items()
              if "stilts" in f and not (isinstance(f["stilts"], (int, float)) and 0.3 <= f["stilts"] <= 1.2)]
    reward = game.get("reward")
    if reward is not None and (not isinstance(reward, dict) or reward.get("arm") not in KINDS or not reward.get("name") or not reward.get("after")):
        wrong.append(f"reward is {{arm: {known}, name, after: the chapter won for it, note}}")
    spec = game["arena"].get("arms")
    if spec is None:
        return wrong
    if not isinstance(spec, dict) or not isinstance(spec.get("spots"), list) or not all(map(_xy, spec["spots"])):
        return [*wrong, "arena.arms is {spots: [[x, y], ...], kinds: [...], chance}"]
    kinds = spec.get("kinds")
    if not isinstance(kinds, list) or not kinds or any(k not in KINDS for k in kinds):
        wrong.append(f"arena.arms.kinds lists what may lie there, each {known}")
    chance = spec.get("chance", 0.6)
    if not isinstance(chance, (int, float)) or isinstance(chance, bool) or not 0 <= chance <= 1:
        wrong.append("arena.arms.chance (that a spot has something this game) must be 0 to 1")
    return wrong


def pack_arms(game: dict[str, Any], out: Path) -> dict[str, str]:
    """The models of every kind this game may show -> out; {kind: url}."""
    kinds = {*(game["arena"].get("arms") or {}).get("kinds", []), *(f["arm"] for f in game["fighters"].values() if "arm" in f)}
    if game.get("reward"):
        kinds.add(game["reward"]["arm"])
    kinds = {LOOKS.get(k, k) for k in kinds}
    urls = {}
    for kind in sorted(kinds):
        try:
            src = resolve(f"lib:weapons/arm_{kind}.glb", out)
        except AssetLibError as exc:
            raise ValueError(f"weapon {kind}: {exc}; make it with tools/street_arms_blender.py") from exc
        out.mkdir(parents=True, exist_ok=True)
        _web_glb(src, out / f"{kind}.glb")
        urls[kind] = f"./assets/arms/{kind}.glb"
    if not kinds and out.exists():
        shutil.rmtree(out)
    return urls
