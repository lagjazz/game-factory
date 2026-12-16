"""Checks the game.json of a tower defence game ("kind": "td"). Rules of play: kits/web/td/sim.js."""
from __future__ import annotations

import copy
import itertools
import math
from typing import Any

TOWER_MODELS = ("mg", "gun", "at", "aa")
ENEMY_MODELS = ("soldier", "jeep", "technical", "mrap", "truck", "apc", "rocket_truck", "tank", "heavy_tank", "ifv", "aa_tank", "heli",
                "walker", "hover", "bomber", "siege")  # the last four lead waves as bosses
WEAPONS = ("bullet", "flak", "missile", "shell")
TARGETS = ("ground", "air")
THEMES = ("field", "city", "coast", "snow", "desert")
GAME = ("kind", "title", "intro", "lighting", "money", "lives", "rest", "map", "towers", "enemies", "strike", "waves", "sounds", "levels")
# what a later level may change; everything else (towers, enemies, strike, sounds) is the same in every level
LEVEL = ("title", "intro", "lighting", "money", "lives", "rest", "map", "waves")
MAP = ("theme", "size", "cell", "roads", "blocked", "river", "hills", "woods", "ruins")
ENEMY = ("name", "model", "hp", "armor", "speed", "bounty", "leak", "air", "size", "lane", "spread", "scale", "boss")
BOSS = ("regen", "escort", "room")  # heals this share of its hp a second; drops escorts; seconds of road kept clear around it
ESCORT = ("enemy", "every", "count")
WAVE_BOSS = ("enemy", "hp")
GROUP = ("enemy", "count", "every", "delay", "hp", "road")
STRIKE = ("name", "cooldown", "delay", "radius", "damage")
LIGHTING = ("day", "dusk", "night", "battle")
# what an upgrade may change
STATS = ("name", "cost", "targets", "weapon", "range", "minRange", "rate", "damage", "pierce", "splash", "speed", "turn", "muzzle")
SOUNDS = {
    "mg": "mg_burst", "cannon": "cannon_fire", "missile": "missile_launch", "flak": "flak_fire", "boom": "explosion_big",
    "build": "build_clank", "wave": "wave_signal", "boss": "boss_braam", "leak": "leak_downer", "deny": "ui_deny", "ambience": "wind_storm",
    "far": "battle_far", "rifles": "rifle_far", "engine": "tank_engine", "rotor": "heli_rotor", "fire": "fire_burning", "jet": "jet_flyby", "debris": "debris_fall",
    "perfect": "perfect_sting", "fireworks": "fireworks",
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
        if any(a == b for a, b in itertools.pairwise(pts)):
            raise TdSpecError(f"map.roads.{name} has the same point twice in a row")
        inside = [x0 < x < x1 and y0 < y < y1 for x, y in pts]
        if inside[0]:
            raise TdSpecError(f"map.roads.{name} must start outside map.size, or enemies appear out of thin air; move its first point {pts[0]} past the edge")
        if not inside[-1]:
            raise TdSpecError(f"map.roads.{name} must end inside map.size, or the command post cannot be seen; move its last point {pts[-1]}")
    for i, b in enumerate(m.get("blocked", [])):
        if len(b) != 4 or b[0] >= b[2] or b[1] >= b[3]:
            raise TdSpecError(f"map.blocked[{i}] must be [x0, y0, x1, y1]")
    river = m.get("river")
    if river is not None and (len(river) < 2 or any(len(p) != 2 for p in river)):
        raise TdSpecError("map.river must be a list of at least two [x, y] points, e.g. [[-30, 4], [0, 0], [30, 2]]")
    for i, hill in enumerate(m.get("hills", [])):
        if len(hill) != 4 or hill[2] <= 0:
            raise TdSpecError(f"map.hills[{i}] must be [x, y, radius, height] with radius > 0")
        if not 0 < hill[3] <= 4:
            raise TdSpecError(f"map.hills[{i}]: height must be between 0 and 4 metres")
    for i, wood in enumerate(m.get("woods", [])):
        if len(wood) != 3 or wood[2] <= 0:
            raise TdSpecError(f"map.woods[{i}] must be [x, y, radius] with radius > 0")
    for i, ruin in enumerate(m.get("ruins", [])):
        if len(ruin) != 3 or not 2.5 <= ruin[2] <= 9:
            raise TdSpecError(f"map.ruins[{i}] must be [x, y, radius]: a bombed house stands there, radius 2.5 to 9 metres")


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
        _only(f"waves[{i}]", wave, ("bonus", "groups", "boss"))
        if "boss" in wave:
            _check_wave_boss(game, f"waves[{i}].boss", wave["boss"])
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


def _check_wave_boss(game: dict[str, Any], where: str, boss: Any) -> None:
    b = {"enemy": boss} if isinstance(boss, str) else boss
    if not isinstance(b, dict):
        raise TdSpecError(f'{where}: give an enemy name, or {{"enemy": name, "hp": 1.5}}')
    _need(where, b, "enemy")
    _only(where, b, WAVE_BOSS)
    _one_of(f"{where}.enemy" if not isinstance(boss, str) else where, b["enemy"], list(game["enemies"]))
    _positive(where, b, "hp")
    if "boss" not in game["enemies"][b["enemy"]]:
        raise TdSpecError(f'{where}: enemies.{b["enemy"]} has no "boss" section, so it cannot lead a wave')


def _check_boss(game: dict[str, Any], name: str, boss: Any) -> None:
    where = f"enemies.{name}.boss"
    if not isinstance(boss, dict):
        raise TdSpecError(f'{where} must be an object such as {{"regen": 0.01}}')
    _only(where, boss, BOSS)
    if not 0 < boss.get("regen", 0.01) <= 0.05:
        raise TdSpecError(f"{where}.regen: a share of its hp healed each second, above 0 and at most 0.05")
    if not 0 <= boss.get("room", 0) <= 12:
        raise TdSpecError(f"{where}.room: seconds of road kept clear around it, 0 to 12")
    if "escort" in boss:
        esc = boss["escort"]
        _need(f"{where}.escort", esc, *ESCORT)
        _only(f"{where}.escort", esc, ESCORT)
        _one_of(f"{where}.escort.enemy", esc["enemy"], list(game["enemies"]))
        if esc["enemy"] == name:
            raise TdSpecError(f"{where}.escort: a boss cannot escort itself")
        _positive(f"{where}.escort", esc, "every", "count")
        if esc["count"] > 6:
            raise TdSpecError(f"{where}.escort.count: at most 6 at a time")


def level_games(game: dict[str, Any]) -> list[dict[str, Any]]:
    """Level 1 is the game itself; each entry of "levels" is a later level that changes only what it names."""
    first = {k: v for k, v in game.items() if k != "levels"}
    return [first, *({**first, **level} for level in game.get("levels", []))]


def validate(game: dict[str, Any]) -> None:
    _validate_one(game)
    levels = game.get("levels", [])
    if not isinstance(levels, list):
        raise TdSpecError('levels must be a list of later levels, such as [{"title": "Old Town", "map": {...}, "waves": [...]}]')
    for i, level in enumerate(levels):
        if not isinstance(level, dict):
            raise TdSpecError(f'levels[{i}] must be an object such as {{"title": "Old Town", "map": {{...}}, "waves": [...]}}')
        wrong = [k for k in level if k not in LEVEL]
        if wrong:
            raise TdSpecError(f"levels[{i}] cannot change {', '.join(wrong)}; a level may change: {', '.join(LEVEL)}")
        try:
            _validate_one(level_games(game)[i + 1])
        except TdSpecError as exc:
            raise TdSpecError(f"levels[{i}]: {exc}") from exc


def _validate_one(game: dict[str, Any]) -> None:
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
        looks = e["model"] if isinstance(e["model"], list) else [e["model"]]
        if not looks:
            raise TdSpecError(f"enemies.{name}.model: give one model or a list of them")
        for look in looks:
            _one_of(f"enemies.{name}.model", look, ENEMY_MODELS)
        _positive(f"enemies.{name}", e, "hp", "speed", "size")
        if not 0.5 <= e.get("scale", 1) <= 3:
            raise TdSpecError(f"enemies.{name}.scale: how much bigger it is drawn, 0.5 to 3")
        if "boss" in e:
            _check_boss(game, name, e["boss"])
    _check_waves(game)
    if "strike" in game:
        _need("strike", game["strike"], "name", "cooldown", "delay", "radius", "damage")
        _only("strike", game["strike"], STRIKE)


def enemy_models(game: dict[str, Any]) -> list[str]:
    """Every model the enemies wear, each once, in order."""
    looks = (e["model"] if isinstance(e["model"], list) else [e["model"]] for e in game["enemies"].values())
    return list(dict.fromkeys(m for many in looks for m in many))


def scale_waves(game: dict[str, Any], *, level: int = 1, waves: list[int] | None = None, hp: float = 1.0, count: float = 1.0,
                every: float = 1.0, boss: float = 1.0, at_least: int = 0) -> dict[str, Any]:
    """A copy of the game with some waves of one level made harder or easier. Waves count from 1.

    hp, count, every and boss multiply each group's hp, count, gap and the wave boss's hp; at_least raises the
    groups of a wave together until the wave has that many enemies, keeping their shares.
    """
    for name, k in (("hp", hp), ("count", count), ("every", every), ("boss", boss)):
        if not 0 < k <= 20:
            raise TdSpecError(f"{name} is a factor above 0 and at most 20, not {k}")
    out = copy.deepcopy(game)
    levels = out.get("levels", [])
    if not 1 <= level <= 1 + len(levels):
        raise TdSpecError(f"there is no level {level}: the game has {1 + len(levels)}")
    own = out if level == 1 else levels[level - 2]
    if "waves" not in own:  # a later level that kept the first level's waves
        own["waves"] = copy.deepcopy(out["waves"])
    found = own["waves"]
    for n in waves or range(1, len(found) + 1):
        if not 1 <= n <= len(found):
            raise TdSpecError(f"there is no wave {n} in level {level}: it has {len(found)}")
        wave = found[n - 1]
        groups = wave["groups"]
        more = max(count, at_least / max(1, sum(g["count"] for g in groups)))
        for g in groups:
            g["count"] = math.ceil(g["count"] * more - 1e-9)
            g["every"] = round(g["every"] * every, 3)
            if hp != 1.0:
                g["hp"] = round(g.get("hp", 1.0) * hp, 3)
        if "boss" in wave and boss != 1.0:
            b = wave["boss"] if isinstance(wave["boss"], dict) else {"enemy": wave["boss"]}
            wave["boss"] = {**b, "hp": round(b.get("hp", 1.0) * boss, 3)}
    validate(out)
    return out


def scale_enemies(game: dict[str, Any], *, names: list[str] | None = None, hp: float = 1.0, speed: float = 1.0,
                  bounty: float = 1.0) -> dict[str, Any]:
    """A copy of the game with some kinds of enemy (default: all) changed for every level. Bounty stays at least 1."""
    for name, k in (("hp", hp), ("speed", speed), ("bounty", bounty)):
        if not 0 < k <= 20:
            raise TdSpecError(f"{name} is a factor above 0 and at most 20, not {k}")
    out = copy.deepcopy(game)
    for name in names or list(out["enemies"]):
        if name not in out["enemies"]:
            raise TdSpecError(f"there is no enemy called {name}: {', '.join(out['enemies'])}")
        e = out["enemies"][name]
        e["hp"] = round(e["hp"] * hp, 2)
        e["speed"] = round(e["speed"] * speed, 3)
        e["bounty"] = max(1, round(e["bounty"] * bounty))
    validate(out)
    return out
