"""Checks the game.json of a tower defence game ("kind": "td"). Rules of play: kits/web/td/sim.js."""
from __future__ import annotations

from typing import Any

TOWER_MODELS = ("mg", "gun", "at", "aa")
ENEMY_MODELS = ("soldier", "jeep", "tank", "heli")
WEAPONS = ("bullet", "flak", "missile", "shell")
TARGETS = ("ground", "air")
THEMES = ("field",)
GAME = ("kind", "title", "intro", "lighting", "money", "lives", "rest", "map", "towers", "enemies", "strike", "waves", "sounds")
MAP = ("theme", "size", "cell", "roads", "blocked")
ENEMY = ("name", "model", "hp", "armor", "speed", "bounty", "leak", "air", "size", "lane", "spread")
GROUP = ("enemy", "count", "every", "delay", "hp", "road")
STRIKE = ("name", "cooldown", "delay", "radius", "damage")
LIGHTING = ("day", "dusk", "night")
# what an upgrade may change
STATS = ("name", "cost", "targets", "weapon", "range", "minRange", "rate", "damage", "pierce", "splash", "speed", "turn", "muzzle")
SOUNDS = {
    "mg": "mg_burst", "cannon": "cannon_fire", "missile": "missile_launch", "flak": "flak_fire", "boom": "explosion_big",
    "build": "build_clank", "alarm": "alarm_horn", "deny": "ui_deny", "ambience": "wind_storm",
    "far": "battle_far", "rifles": "rifle_far", "engine": "tank_engine", "rotor": "heli_rotor", "fire": "fire_burning", "jet": "jet_flyby", "debris": "debris_fall",
}


class TdSpecError(ValueError):
    """game.json is wrong; the message says which key to change."""


def _need(where: str, obj: dict[str, Any], *keys: str) -> None:
    missing = [k for k in keys if k not in obj]
    if missing:
        raise TdSpecError(f"{where} is missing: {', '.join(missing)}")


def _only(where: str, obj: dict[str, Any], keys: tuple[str, ...]) -> None:
    unknown = [k for k in obj if k not in keys]
    if unknown:
        raise TdSpecError(f"{where} has no key {', '.join(unknown)}; it can have: {', '.join(keys)}")


def _positive(where: str, obj: dict[str, Any], *keys: str) -> None:
    for k in keys:
        v = obj.get(k, 1)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or v <= 0:
            raise TdSpecError(f"{where}.{k} must be a number above 0, not {v!r}")


def _one_of(where: str, value: Any, choices: tuple[str, ...] | list[str]) -> None:
    if value not in choices:
        raise TdSpecError(f"{where}: {value!r} must be one of: {', '.join(choices)}")


def _check_map(m: dict[str, Any]) -> None:
    _need("map", m, "size", "cell", "roads")
    _only("map", m, MAP)
    _one_of("map.theme", m.get("theme", "field"), THEMES)
    x0, y0, x1, y1 = m["size"]
    if x0 >= x1 or y0 >= y1:
        raise TdSpecError("map.size must be [x0, y0, x1, y1] with x0 < x1 and y0 < y1")
    _positive("map", m, "cell")
    if not m["roads"]:
        raise TdSpecError('map.roads needs at least one road, e.g. {"main": [[-27, 0], [0, 0], [0, 8], [23, 8]]}')
    for name, pts in m["roads"].items():
        if len(pts) < 2 or any(len(p) != 2 for p in pts):
            raise TdSpecError(f"map.roads.{name} must be a list of at least two [x, y] points")
        if any(a == b for a, b in zip(pts, pts[1:])):
            raise TdSpecError(f"map.roads.{name} has the same point twice in a row")
        inside = [x0 < x < x1 and y0 < y < y1 for x, y in pts]
        if inside[0]:
            raise TdSpecError(f"map.roads.{name} must start outside map.size, or enemies appear out of thin air; move its first point {pts[0]} past the edge")
        if not inside[-1]:
            raise TdSpecError(f"map.roads.{name} must end inside map.size, or the command post cannot be seen; move its last point {pts[-1]}")
    for i, b in enumerate(m.get("blocked", [])):
        if len(b) != 4 or b[0] >= b[2] or b[1] >= b[3]:
            raise TdSpecError(f"map.blocked[{i}] must be [x0, y0, x1, y1]")


def _check_tower(name: str, t: dict[str, Any]) -> None:
    where = f"towers.{name}"
    _need(where, t, "name", "model", "cost", "targets", "weapon", "range", "rate", "damage")
    _only(where, t, ("about", "model", "upgrades", *STATS))
    _one_of(f"{where}.model", t["model"], TOWER_MODELS)
    levels = [(where, t)]
    for i, up in enumerate(t.get("upgrades", [])):
        _need(f"{where}.upgrades[{i}]", up, "cost", "name")
        unknown = [k for k in up if k not in STATS]
        if unknown:
            raise TdSpecError(f"{where}.upgrades[{i}] cannot change {', '.join(unknown)}; it can change: {', '.join(STATS)}")
        levels.append((f"{where}.upgrades[{i}]", {**levels[-1][1], **up}))
    for at, s in levels:
        _one_of(f"{at}.weapon", s["weapon"], WEAPONS)
        if not isinstance(s["targets"], list) or not s["targets"] or any(k not in TARGETS for k in s["targets"]):
            raise TdSpecError(f"{at}.targets must be a list of: {', '.join(TARGETS)}")
        _need(at, s, *{"shell": ("speed", "splash"), "missile": ("speed",), "flak": ("splash",)}.get(s["weapon"], ()))
        _positive(at, s, "cost", "range", "rate", "damage", "speed", "splash")


def _check_waves(game: dict[str, Any]) -> None:
    if not game["waves"]:
        raise TdSpecError("waves is empty")
    roads = list(game["map"]["roads"])
    for i, wave in enumerate(game["waves"]):
        if not wave.get("groups"):
            raise TdSpecError(f"waves[{i}] has no groups")
        _only(f"waves[{i}]", wave, ("bonus", "groups"))
        for j, g in enumerate(wave["groups"]):
            where = f"waves[{i}].groups[{j}]"
            _need(where, g, "enemy", "count", "every")
            _only(where, g, GROUP)
            _one_of(f"{where}.enemy", g["enemy"], list(game["enemies"]))
            _positive(where, g, "count", "every", "hp")
            if "road" in g:
                _one_of(f"{where}.road", g["road"], roads)
            flies = game["enemies"][g["enemy"]].get("air", False)
            if flies and not any("air" in t["targets"] for t in game["towers"].values()):
                raise TdSpecError(f'{where}: {g["enemy"]} flies, but no tower has "air" in its targets')


def validate(game: dict[str, Any]) -> None:
    _need("game.json", game, "title", "money", "lives", "rest", "map", "towers", "enemies", "waves")
    _only("game.json", game, GAME)
    _positive("game.json", game, "money", "lives", "rest")
    _one_of("lighting", game.get("lighting", "day"), LIGHTING)
    _check_map(game["map"])
    for name, t in game["towers"].items():
        _check_tower(name, t)
    for name, e in game["enemies"].items():
        _need(f"enemies.{name}", e, "name", "model", "hp", "speed", "bounty", "size")
        _only(f"enemies.{name}", e, ENEMY)
        _one_of(f"enemies.{name}.model", e["model"], ENEMY_MODELS)
        _positive(f"enemies.{name}", e, "hp", "speed", "size")
    _check_waves(game)
    if "strike" in game:
        _need("strike", game["strike"], "name", "cooldown", "delay", "radius", "damage")
        _only("strike", game["strike"], STRIKE)
