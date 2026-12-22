"""Bridges and water in a brawler's chapter (kits/web/brawler/water.js, canal.js): what is wrong with them in game.json."""
from __future__ import annotations

from typing import Any

BRIDGE_KEYS = {"half": (2, 30), "width": (2, 20), "rise": (0.2, 4)}
MAX_LANTERNS = 60
HOURS = ("mist", "forenoon", "river", "amber", "dusk", "noon", "golden", "sunset", "overcast")  # kits/web/brawler/looks.js


def _num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _nums(v: Any, n: int) -> bool:
    return isinstance(v, list) and len(v) == n and all(map(_num, v))


def _bridges(level: dict[str, Any]) -> list[str]:
    rows = level.get("bridges", [])
    if not isinstance(rows, list):
        return ["level.bridges lists bridges: {at: [x, y], half, width, rise}"]
    wrong = []
    for i, b in enumerate(rows):
        where = f"level.bridges[{i}]"
        if not isinstance(b, dict) or not _nums(b.get("at"), 2):
            wrong.append(f"{where} needs at [x, y], the middle of the bridge")
            continue
        for k, (lo, hi) in BRIDGE_KEYS.items():
            if not _num(b.get(k)) or not lo <= b[k] <= hi:
                wrong.append(f"{where}.{k} must be {lo} to {hi} metres")
    return wrong


def _water(level: dict[str, Any]) -> list[str]:
    rows = level.get("water", [])
    if not isinstance(rows, list):
        return ["level.water lists stretches of water: {rect: [x0, y0, x1, y1], z}"]
    wrong = []
    for i, w in enumerate(rows):
        where = f"level.water[{i}]"
        if not isinstance(w, dict) or not _nums(w.get("rect"), 4) or w["rect"][0] >= w["rect"][2] or w["rect"][1] >= w["rect"][3]:
            wrong.append(f"{where}.rect is [x0, y0, x1, y1] with x0 < x1 and y0 < y1")
        elif not _num(w.get("z")) or not -5 <= w["z"] < 0:
            wrong.append(f"{where}.z (the surface, below the street) must be -5 to just under 0")
        elif w["z"] != rows[0].get("z"):
            wrong.append(f"{where}.z must be the same for all water: one mirror draws it")
    return wrong


def _river(level: dict[str, Any], arena: dict[str, Any]) -> list[str]:
    wrong = [f"arena.props[{i}].{k} is true or false" for i, p in enumerate(arena.get("props", [])) for k in ("float", "merge") if not isinstance(p.get(k, False), bool)]
    wrong += [f"arena.props[{i}]: a prop that is merged into the houses cannot move or break" for i, p in enumerate(arena.get("props", []))
              if p.get("merge") is True and any(k in p for k in ("float", "break", "glow"))]
    river = arena.get("river")
    if river is None:
        return wrong
    if not level.get("water"):
        wrong.append("arena.river (lanterns drifting) needs level.water to drift on")
    for r in river if isinstance(river, list) else [river]:
        if not isinstance(r, dict) or not _nums(r.get("x"), 2) or not _nums(r.get("y"), 2):
            return [*wrong, "arena.river is {x: [from, to], y: [from, to], n}, or a list of them"]
        if not isinstance(r.get("n", 14), int) or not 1 <= r.get("n", 14) <= MAX_LANTERNS:
            wrong.append(f"arena.river.n must be 1 to {MAX_LANTERNS} lanterns")
    return wrong


def water_problems(level: dict[str, Any], arena: dict[str, Any]) -> list[str]:
    """Every mistake in the chapter's bridges, water and river, in words; none: []."""
    margin = level.get("margin", 6)
    hours = arena.get("hours", [])
    if not isinstance(hours, list) or not all(isinstance(h, dict) and _num(h.get("x")) and h.get("look") in HOURS for h in hours) or [h["x"] for h in hours] != sorted(h["x"] for h in hours):
        return [f"arena.hours is [{{x, look, over}}, ...] from west to east; look is one of {', '.join(HOURS)}"]
    wide = [] if _num(margin) and 0 <= margin <= 60 else ["level.margin (metres paved round the walk) must be 0 to 60"]
    return [*wide, *_bridges(level), *_water(level), *_river(level, arena)]
