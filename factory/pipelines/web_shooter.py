"""Squad shooter (kind "shooter"): checks game.json and names what the build needs. The game itself is kits/web/shooter/.

A level is one street of the tower defence battlefield (same map keys and themes) with cover on it, the
player and the squad at one end, fights along the way, and an exit at the other end.
"""
from __future__ import annotations

import math
from typing import Any

from factory.pipelines import web_td

GAME = ("kind", "title", "intro", "lighting", "map", "player", "allies", "exit", "supplies", "pickups", "grenade", "fights", "units", "weapons", "sounds", "chars", "levels", "min_wins", "mix", "arsenal", "loot", "drums", "gear", "rides", "mechs", "scenes", "art")
# what a later level may change: its place and its fights; soldiers, guns and sounds are the game's
LEVEL = ("title", "intro", "lighting", "map", "player", "allies", "exit", "supplies", "pickups", "grenade", "fights", "mix", "arsenal", "loot", "drums", "min_wins", "gear", "rides", "scenes", "art")
MAP = ("theme", "size", "cell", "roads", "ruins", "woods", "cover", "flat", "town", "props", "port", "works")
SCENERY = ("tree", "barrel", "tank")  # map.props on a hand-made map (gf map-dress, kits/web/shooter/level/redress.js)
COVER_KINDS = ("low", "high", "wall", "sill", "ruin", "car", "sandbag", "planter", "rubble", "crate", "wire", "fence", "container", "hedge", "grave", "pew", "stall", "bank", "solid", "bulwark", "gate")  # kits/web/shooter/map.js KINDS
UNIT = ("name", "hp", "speed", "weapon", "weapons", "weapon2", "grenades", "skill", "react", "armor", "patience",
        "vehicle", "radius", "height", "turn", "keep", "lock", "model", "sight", "char",
        # the kinds beyond riflemen (kits/web/shooter/kinds.js): most = at most so many a fight when drawn from "mix"
        "role", "most", "shield", "fly", "nimble", "bomb", "close", "muzzle", "scale", "boss",
        # machines (arts.js, gadgets.js, mechview.js): mech = a rigged machine from "mechs"; arts = what a boss can do; node = wards a boss
        "mech", "arts", "node", "machine", "fixed", "run", "tint", "grown")
WEAPON = ("name", "damage", "rate", "spread", "bloom", "recover", "range", "speed", "mag", "ammo", "reload", "pellets",
          "splash", "blast", "pierce", "laser", "model", "arc", "burn", "through", "quiet", "chain", "glow")
ROLES = ("sniper", "rusher", "shield", "grenadier", "medic", "charger", "drone", "exo", "gunship", "sentry", "blinker", "core", "still")
ARTS = ("stomp", "strike", "beams", "blink", "dive", "ward")  # kits/web/shooter/arts.js
GEAR = ("medkit", "vest", "stim", "radio", "dome", "emp", "sentry", "blink")  # kits/web/shooter/gear.js
FIGHT = ("name", "zone", "groups", "later", "room", "trigger", "hold")
GROUP = ("unit", "at", "count", "spread", "patrol", "face", "room")  # room: true for a soldier placed inside a house (gf level-make)
LATER = ("after", "from", "groups")
SOUNDS = {  # recorded war sounds come from `gf sfx-carve` with kits/web/specs/shooter_carve.json
    "rifle": "war_rifle", "shotgun": "war_shotgun", "sniper": "war_sniper", "smg": "war_smg", "enemy": "war_carbine", "mg": "war_mg", "cannon": "war_cannon", "launcher": "missile_launch",
    "boom": "war_boom", "boom_far": "war_boom_far", "bounce": "wood_hit", "throw": "sword_swing",
    "mag_out": "war_mag_out", "mag_in": "war_mag_in", "cock": "war_cock", "dry": "war_dry", "pickup": "war_pickup",
    "whiz": "war_whiz", "flesh": "war_flesh", "thump": "war_thump", "concrete": "war_concrete", "dirt": "war_dirt", "metal": "war_metal",
    "hurt": "gore_hit", "pain": "war_pain", "death": "war_death", "shout": "war_shout",
    "tick": "blade_hit_metal", "kill": "blade_hit_body", "fall": "body_fall",
    "contact": "wave_signal", "clear": "perfect_sting", "supply": "build_clank", "far": "battle_far", "rifles": "rifle_far",
    "engine": "tank_engine", "ambience": "wind_storm",
    "plasma": "scifi_plasma", "arc": "scifi_arc", "gate": "scifi_gate", "press": "scifi_press", "drain": "scifi_drain", "warp": "scifi_warp",
    "charge": "scifi_charge", "warn": "scifi_warn",  # tools/ashfall/sounds.py
}


class ShooterSpecError(ValueError):
    """game.json for a shooter is wrong; the message says where and how to fix it."""


def _call(check, *args) -> None:
    try:
        check(*args)
    except web_td.TdSpecError as exc:
        raise ShooterSpecError(str(exc)) from exc


def _need(where: str, obj: Any, *keys: str) -> None:
    if not isinstance(obj, dict):
        raise ShooterSpecError(f"{where} must be an object {{...}}")
    _call(web_td._need, where, obj, *keys)


def _only(where: str, obj: dict[str, Any], keys: tuple[str, ...]) -> None:
    _call(web_td._only, where, obj, keys)


def _number(where: str, v: Any, low: float, high: float) -> None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= high:
        raise ShooterSpecError(f"{where} must be a number from {low} to {high}, not {v!r}")


def _point(where: str, p: Any, size: list[float], margin: float = 0.5) -> None:
    if not (isinstance(p, list) and len(p) >= 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in p[:2])):
        raise ShooterSpecError(f"{where} must be a point [x, y] in metres")
    x0, y0, x1, y1 = size
    if not (x0 + margin <= p[0] <= x1 - margin and y0 + margin <= p[1] <= y1 - margin):
        raise ShooterSpecError(f"{where} {p[:2]} is outside map.size {size} (keep {margin} m from the edge)")


def _clear_of_ruins(where: str, p: list[float], ruins: list[list[float]]) -> None:
    for x, y, r in ruins:
        if math.hypot(p[0] - x, p[1] - y) < r * 0.8 + 0.6:
            raise ShooterSpecError(f"{where} {p[:2]} is inside the ruin at [{x}, {y}] (radius {r}); move it out")


def _check_map(m: Any) -> None:
    _need("map", m, "size", "roads")
    _only("map", m, MAP)
    _call(web_td._one_of, "map.theme", m.get("theme", "field"), web_td.THEMES)
    size = m["size"]
    if not (isinstance(size, list) and len(size) == 4):
        raise ShooterSpecError("map.size must be [left, bottom, right, top] in metres")
    x0, y0, x1, y1 = size
    if not 40 <= x1 - x0 <= 180 or not 16 <= y1 - y0 <= 150:
        raise ShooterSpecError(f"map.size {size}: 40 to 180 m wide and 16 to 150 m high (a long street, or a winding route of rows, seen from above)")
    if m.get("cell", 2) != 2:
        raise ShooterSpecError("map.cell is always 2")
    for name, road in (m["roads"] or {}).items():
        if len(road) < 2:
            raise ShooterSpecError(f"map.roads.{name} needs at least two points")
        sx, sy = road[0]
        if x0 < sx < x1 and y0 < sy < y1:
            raise ShooterSpecError(f"map.roads.{name}: the first point {road[0]} must lie outside map.size (the street comes in from off the map)")
    for i, ruin in enumerate(m.get("ruins", [])):
        if len(ruin) != 3:
            raise ShooterSpecError(f"map.ruins[{i}] must be [x, y, radius]")
        _number(f"map.ruins[{i}] radius", ruin[2], 2.5, 9)
        _point(f"map.ruins[{i}]", ruin, size, 0)
    for i, p in enumerate(m.get("props", [])):
        where = f"map.props[{i}]"
        if not (isinstance(p, dict) and p.get("kind") in SCENERY and isinstance(p.get("at"), list) and len(p["at"]) == 2):
            raise ShooterSpecError(f'{where} must be {{"kind": one of {", ".join(SCENERY)}, "at": [x, y], "r": solid radius}}')
        _point(where, p["at"], size, 0)
        _number(f"{where} r", p.get("r", 0.4), 0.2, 3)
    for i, c in enumerate(m.get("cover", [])):
        where = f"map.cover[{i}]"
        if not (isinstance(c, list) and len(c) in (4, 5) and all(isinstance(v, (int, float)) for v in c[:4])):
            raise ShooterSpecError(f"{where} must be [x0, y0, x1, y1] (low cover) or [x0, y0, x1, y1, \"high\"] (a wall)")
        if len(c) == 5 and c[4] not in COVER_KINDS:
            raise ShooterSpecError(f"{where}: the fifth value is one of {', '.join(COVER_KINDS)}, not {c[4]!r}")
        length = math.hypot(c[2] - c[0], c[3] - c[1])
        _number(f"{where} length", round(length, 2), 1, 12)
        _point(f"{where} start", c[:2], size, 0.3)
        _point(f"{where} end", c[2:4], size, 0.3)


def _check_weapon(name: str, w: Any) -> None:
    where = f"weapons.{name}"
    _need(where, w, "name", "damage", "rate", "spread", "range", "speed")
    _only(where, w, WEAPON)
    _number(f"{where}.damage", w["damage"], 0, 500)
    _number(f"{where}.rate", w["rate"], 0.05, 30)
    _number(f"{where}.range", w["range"], 3, 80)
    _number(f"{where}.speed", w["speed"], 10, 200)
    s = w["spread"]
    if not (isinstance(s, list) and len(s) == 2 and 0 <= s[0] <= s[1] <= 30):
        raise ShooterSpecError(f"{where}.spread must be [smallest, largest] degrees, 0 to 30, smallest first")
    if ("mag" in w) != ("reload" in w):
        raise ShooterSpecError(f"{where}: give mag and reload together (or neither, for a gun that never reloads)")
    if "splash" in w:
        _number(f"{where}.splash", w["splash"], 0.5, 8)
    if "model" in w and not (isinstance(w["model"], str) and w["model"].endswith(".glb")):
        raise ShooterSpecError(f"{where}.model: the path of a .glb made by gf gun-prep")
    if "laser" in w and not isinstance(w["laser"], bool):
        _number(f"{where}.laser (metres of beam; true = 3)", w["laser"], 0.5, 80)


def _check_unit(name: str, u: Any, weapons: dict[str, Any]) -> None:
    where = f"units.{name}"
    _need(where, u, "name", "hp", "speed")
    _only(where, u, UNIT)
    _number(f"{where}.hp", u["hp"], 1, 5000)
    _number(f"{where}.speed", u["speed"], 0, 9)
    guns = u.get("weapons", [u["weapon"]] if "weapon" in u else [])
    if "role" in u and u["role"] not in ROLES:
        raise ShooterSpecError(f"{where}.role {u['role']!r}: one of {', '.join(ROLES)}")
    for a in u.get("arts", []):
        if not isinstance(a, dict) or a.get("kind") not in ARTS:
            raise ShooterSpecError(f'{where}.arts: {{"kind": one of {", ".join(ARTS)}, ...}} (kits/web/shooter/arts.js)')
    if not guns and u.get("role") not in ("charger", "still"):
        raise ShooterSpecError(f"{where} needs a weapon (one name from weapons) or weapons (a list of names)")
    for g in [*guns, *([u["weapon2"]] if "weapon2" in u else [])]:
        if g not in weapons:
            raise ShooterSpecError(f"{where}: weapon {g!r} is not in weapons ({', '.join(weapons)})")
    for k, (lo, hi) in {"skill": (0, 1), "armor": (0, 0.95), "react": (0, 5)}.items():
        if k in u:
            _number(f"{where}.{k}", u[k], lo, hi)
    if u.get("vehicle"):
        _need(where, u, "radius", "height")
        # drones and dogs are drawn by gearview.js, rigged machines by mechview.js, nodes, cores and heavy guns by worksview.js
        if u.get("role") not in ("drone", "charger", "still", "core") and "mech" not in u and not u.get("fixed"):
            _need(where, u, "model")
            _call(web_td._one_of, f"{where}.model", u["model"], web_td.ENEMY_MODELS)


def _check_works(where: str, w: Any, rooms: set[str]) -> None:
    """A works map (kits/web/shooter/level/works.js): every gate must wait for something that exists."""
    _need(where, w, "look", "floors", "gates", "switches", "keys", "rooms")
    known = {f"switch:{s['id']}" for s in w["switches"]} | {f"key:{k['id']}" for k in w["keys"]} | {f"clear:{r}" for r in rooms}
    for thing in [*w["gates"], *w["switches"], *w["keys"], *w.get("pads", [])]:
        for need in "&".join(str(thing[k]) for k in ("open", "needs") if thing.get(k)).split("&"):
            if need and not need.startswith("time:") and need not in known:
                raise ShooterSpecError(f"{where}: {thing.get('id', 'a pad')} waits for {need!r}, which nothing gives ({', '.join(sorted(known))})")


def _check_group(where: str, g: Any, game: dict[str, Any], size: list[float]) -> None:
    _need(where, g, "unit", "at")
    _only(where, g, GROUP)
    if g["unit"] not in game["units"]:
        raise ShooterSpecError(f"{where}.unit {g['unit']!r} is not in units ({', '.join(game['units'])})")
    if g["unit"] == game["player"].get("unit", "player"):
        raise ShooterSpecError(f"{where}.unit: the player's own unit cannot be an enemy")
    _point(f"{where}.at", g["at"], size)
    _clear_of_ruins(f"{where}.at", g["at"], game["map"].get("ruins", []))
    if "count" in g:
        _number(f"{where}.count", g["count"], 1, 12)
    for i, p in enumerate(g.get("patrol", [])):
        _point(f"{where}.patrol[{i}]", p, size)
        _clear_of_ruins(f"{where}.patrol[{i}]", p, game["map"].get("ruins", []))
    if "face" in g:
        _number(f"{where}.face", g["face"], -360, 360)


def _check_fights(game: dict[str, Any]) -> None:
    size = game["map"]["size"]
    fights = game["fights"]
    if not isinstance(fights, list) or not fights:
        raise ShooterSpecError("fights must be a list with at least one fight: {\"name\", \"zone\", \"groups\"}")
    for i, f in enumerate(fights):
        where = f"fights[{i}]"
        _need(where, f, *FIGHT[:3])
        _only(where, f, FIGHT)
        z = f["zone"]
        if not (isinstance(z, list) and len(z) == 4 and z[0] < z[2] and z[1] < z[3]):
            raise ShooterSpecError(f"{where}.zone must be [left, bottom, right, top]: walking into it starts the fight")
        if not f["groups"]:
            raise ShooterSpecError(f"{where}.groups needs at least one group")
        for j, g in enumerate(f["groups"]):
            _check_group(f"{where}.groups[{j}]", g, game, size)
        for j, later in enumerate(f.get("later", [])):
            lw = f"{where}.later[{j}]"
            _need(lw, later, "after", "groups")
            _only(lw, later, LATER)
            _number(f"{lw}.after", later["after"], 0, 300)
            for k, g in enumerate(later["groups"]):
                _check_group(f"{lw}.groups[{k}]", g, game, size)


def level_games(game: dict[str, Any]) -> list[dict[str, Any]]:
    """Level 1 is the game itself; each entry of "levels" is a later level that changes only what it names."""
    first = {k: v for k, v in game.items() if k != "levels"}
    return [first, *({**first, **level} for level in game.get("levels", []))]


def join(games: list[dict[str, Any]]) -> dict[str, Any]:
    """Several shooter games with the same soldiers and guns as one: the first is level 1, the rest later levels."""
    if len(games) < 2:
        raise ShooterSpecError("join needs two games or more")
    first = {k: v for k, v in games[0].items() if k != "levels"}
    for i, g in enumerate(games[1:], 2):
        for k in ("units", "weapons", "chars"):
            if g.get(k) != first.get(k):
                raise ShooterSpecError(f"game {i}: its {k} differ from game 1's; a level shares the game's soldiers, guns and characters")
    later = [{k: g.get(k, DEFAULTS.get(k)) for k in LEVEL if k in g or k in DEFAULTS} for g in games[1:]]
    return {**first, "levels": later}


DEFAULTS = {"lighting": "dusk", "allies": [], "supplies": [], "pickups": [], "grenade": {}}


CELLS = ("street", "checkpoint", "square", "yard", "park", "market", "church", "camp", "bridge")
NODE = ("id", "name", "at", "links", "brief", "threat", "lighting", "reward", "start", "final", "needs", "level", "intro")


def _check_brief(name: str, b: Any, game: dict[str, Any]) -> None:
    where = f"operation.briefs.{name}"
    if not isinstance(b, dict) or not isinstance(b.get("rows"), list) or not b["rows"]:
        raise ShooterSpecError(f'{where}: a winding route, {{"size": [W, S, E, N], "rows": [[cells...], ...]}} (gf guide 20)')
    size = b.get("size")
    if not (isinstance(size, list) and len(size) == 4 and all(isinstance(v, (int, float)) for v in size)):
        raise ShooterSpecError(f"{where}.size: [west, south, east, north] in metres")
    for r, row in enumerate(b["rows"]):
        if not isinstance(row, list) or not row:
            raise ShooterSpecError(f"{where}.rows[{r}]: a list of cells")
        for c, cell in enumerate(row):
            cw = f"{where}.rows[{r}][{c}]"
            if not isinstance(cell, dict) or cell.get("type") not in CELLS:
                raise ShooterSpecError(f"{cw}.type {cell.get('type') if isinstance(cell, dict) else cell!r}: one of {', '.join(CELLS)}")
            for unit in (cell.get("fight") or {}):
                if unit not in game["units"]:
                    raise ShooterSpecError(f"{cw}.fight: {unit!r} is not in units ({', '.join(game['units'])})")
            if "pickup" in cell and cell["pickup"] not in game["weapons"]:
                raise ShooterSpecError(f"{cw}.pickup {cell['pickup']!r} is not in weapons")


def _check_operation(op: Any, game: dict[str, Any]) -> None:
    """The war map of operation mode (op/ in the kit): briefs to draw maps from, and strongholds linked by roads."""
    if not isinstance(op, dict):
        raise ShooterSpecError('operation: {"briefs": {...}, "nodes": [...]} (gf guide 18)')
    _need("operation", op, "briefs", "nodes")
    _only("operation", op, ("title", "intro", "armory", "briefs", "nodes"))
    if not isinstance(op["briefs"], dict) or not op["briefs"]:
        raise ShooterSpecError("operation.briefs: at least one brief")
    for name, b in op["briefs"].items():
        _check_brief(name, b, game)
    for w in op.get("armory", ["rifle"]):
        if w not in game["weapons"]:
            raise ShooterSpecError(f"operation.armory: {w!r} is not in weapons ({', '.join(game['weapons'])})")
    nodes = op["nodes"]
    if not isinstance(nodes, list) or len(nodes) < 2:
        raise ShooterSpecError("operation.nodes: two strongholds or more")
    ids = [n.get("id") if isinstance(n, dict) else None for n in nodes]
    for i in ids:
        if ids.count(i) > 1:
            raise ShooterSpecError(f"operation.nodes: id {i!r} is used twice")
    lights = {g.get("lighting", "dusk") for g in level_games(game)}
    for k, n in enumerate(nodes):
        where = f"operation.nodes[{k}] ({n.get('id')})"
        _need(where, n, "id", "name", "at", "links", "brief")
        _only(where, n, NODE)
        at = n["at"]
        if not (isinstance(at, list) and len(at) == 2 and all(isinstance(v, (int, float)) and 0 <= v <= 100 for v in at)):
            raise ShooterSpecError(f"{where}.at: [x, y] on the war map, each 0 to 100")
        for link in n["links"]:
            if link not in ids:
                raise ShooterSpecError(f"{where}.links: {link!r} is not a node")
            other = nodes[ids.index(link)]
            if n["id"] not in other.get("links", []):
                raise ShooterSpecError(f"{where}.links: the road to {link!r} must go both ways (add {n['id']!r} to its links)")
        if n["brief"] not in op["briefs"]:
            raise ShooterSpecError(f"{where}.brief {n['brief']!r} is not in operation.briefs ({', '.join(op['briefs'])})")
        _number(f"{where}.threat", n.get("threat", 1), 1, 3)
        light = n.get("lighting", "dusk")
        _call(web_td._one_of, f"{where}.lighting", light, web_td.LIGHTING)
        if light not in lights:
            raise ShooterSpecError(f"{where}.lighting {light!r}: no level of the game is lit so, and the sortie borrows a level's ground and sky; add a level with \"lighting\": \"{light}\"")
        reward = n.get("reward", {})
        if not isinstance(reward, dict):
            raise ShooterSpecError(f'{where}.reward: {{"weapon": "shotgun"}} and/or {{"parts": 4}}')
        if "weapon" in reward and reward["weapon"] not in game["weapons"]:
            raise ShooterSpecError(f"{where}.reward.weapon {reward['weapon']!r} is not in weapons")
        if "parts" in reward:
            _number(f"{where}.reward.parts", reward["parts"], 0, 50)
        if "needs" in n and not (isinstance(n["needs"], int) and 1 <= n["needs"] <= len(n["links"])):
            raise ShooterSpecError(f"{where}.needs: how many of its {len(n['links'])} neighbours must be taken first")
    if sum(1 for n in nodes if n.get("start")) < 1:
        raise ShooterSpecError('operation.nodes: one needs "start": true (where the war begins)')
    if sum(1 for n in nodes if n.get("final")) != 1:
        raise ShooterSpecError('operation.nodes: exactly one needs "final": true (taking it wins the war)')


def validate(game: dict[str, Any]) -> None:
    if "operation" in game:
        rest = {k: v for k, v in game.items() if k != "operation"}
        validate(rest)
        _check_operation(game["operation"], rest)
        return
    levels = game.get("levels", [])
    if not isinstance(levels, list):
        raise ShooterSpecError('levels must be a list of later levels, such as [{"title": "Old Town", "map": {...}, "fights": [...]}]')
    for i, level in enumerate(levels):
        if not isinstance(level, dict):
            raise ShooterSpecError(f"levels[{i}] must be an object")
        wrong = [k for k in level if k not in LEVEL]
        if wrong:
            raise ShooterSpecError(f"levels[{i}] cannot change {', '.join(wrong)}; a level may change: {', '.join(LEVEL)}")
    for i, one in enumerate(level_games(game)):
        try:
            _validate_one(one)
        except ShooterSpecError as exc:
            raise ShooterSpecError(f"levels[{i - 1}]: {exc}" if i else str(exc)) from exc


def _validate_one(game: dict[str, Any]) -> None:
    _need("game.json", game, "kind", "title", "map", "player", "units", "weapons", "fights")
    _only("game.json", game, GAME)
    wins = game.get("min_wins", 3)
    if isinstance(wins, bool) or not isinstance(wins, int) or not 1 <= wins <= 8:
        raise ShooterSpecError("min_wins: how many of 8 games the gate's computer player must win, 1 to 8 (3 if left out; 1 for a hard game)")
    _call(web_td._one_of, "lighting", game.get("lighting", "dusk"), web_td.LIGHTING)
    _check_map(game["map"])
    size = game["map"]["size"]
    if not game["weapons"]:
        raise ShooterSpecError("weapons needs at least one gun")
    for name, w in game["weapons"].items():
        _check_weapon(name, w)
    chars = game.get("chars", {})
    if not isinstance(chars, dict):
        raise ShooterSpecError("chars: {name: the character's JSON (see gf guide 18)}")
    for name, u in game["units"].items():
        _check_unit(name, u, game["weapons"])
        if "char" in u:
            if u.get("vehicle"):
                raise ShooterSpecError(f"units.{name}: a vehicle wears a model, not a char")
            if u["char"] not in chars:
                raise ShooterSpecError(f"units.{name}.char {u['char']!r} is not in chars ({', '.join(chars) or 'none'})")
    _need("player", game["player"], "at")
    me = game["player"].get("unit", "player")
    if me not in game["units"]:
        raise ShooterSpecError(f"player.unit {me!r} is not in units ({', '.join(game['units'])})")
    _point("player.at", game["player"]["at"], size)
    for i, a in enumerate(game.get("allies", [])):
        _need(f"allies[{i}]", a, "at")
        if a.get("unit", "ally") not in game["units"]:
            raise ShooterSpecError(f"allies[{i}].unit {a.get('unit', 'ally')!r} is not in units")
        _point(f"allies[{i}].at", a["at"], size)
    if "exit" in game:
        _point("exit", game["exit"], size)
    for i, s in enumerate(game.get("supplies", [])):
        _point(f"supplies[{i}]", s, size)
        _clear_of_ruins(f"supplies[{i}]", s, game["map"].get("ruins", []))
    for i, a in enumerate(game.get("pickups", [])):
        _need(f"pickups[{i}]", a, "at", "weapon")
        if a["weapon"] not in game["weapons"]:
            raise ShooterSpecError(f"pickups[{i}].weapon {a['weapon']!r} is not in weapons ({', '.join(game['weapons'])})")
        _point(f"pickups[{i}].at", a["at"], size)
        _clear_of_ruins(f"pickups[{i}].at", a["at"], game["map"].get("ruins", []))
    if "works" in game["map"]:
        _check_works("map.works", game["map"]["works"], {f["room"] for f in game["fights"] if "room" in f})
    for i, ride in enumerate(game.get("rides", [])):
        _need(f"rides[{i}]", ride, "at", "unit")
        if ride["unit"] not in game["units"]:
            raise ShooterSpecError(f"rides[{i}].unit {ride['unit']!r} is not in units")
        _point(f"rides[{i}].at", ride["at"], size)
    for name, u in game["units"].items():
        if "mech" in u and u["mech"] not in game.get("mechs", {}):
            raise ShooterSpecError(f"units.{name}.mech {u['mech']!r} is not in mechs ({', '.join(game.get('mechs', {})) or 'none'})")
    _check_variety(game)
    _check_fights(game)


def _check_variety(game: dict[str, Any]) -> None:
    """mix: who may come in a unit's place, with weights; loot and drums: what lies about."""
    for name, pool in (game.get("mix") or {}).items():
        if not isinstance(pool, dict) or not pool:
            raise ShooterSpecError(f'mix.{name}: {{"trooper": 5, "sniper": 1}}, unit names with weights')
        for k, w in pool.items():
            if k not in game["units"] or name not in game["units"]:
                raise ShooterSpecError(f"mix.{name}: {k!r} is not in units ({', '.join(game['units'])})")
            _number(f"mix.{name}.{k}", w, 0, 1000)
    for name, pool in (game.get("arsenal") or {}).items():
        for k in (name, *(pool if isinstance(pool, dict) else ())):
            if k not in game["weapons"]:
                raise ShooterSpecError(f"arsenal.{name}: {k!r} is not in weapons ({', '.join(game['weapons'])})")
    for k, n in (game.get("loot") or {}).items():
        if k not in GEAR:
            raise ShooterSpecError(f"loot.{k}: one of {', '.join(GEAR)}")
        _number(f"loot.{k}", n, 0, 12)
    _number("drums", game.get("drums", 0), 0, 6)


def vehicle_models(game: dict[str, Any]) -> list[str]:
    """Every model a vehicle of this game wears, each once."""
    return list(dict.fromkeys(u["model"] for u in game["units"].values() if u.get("vehicle") and "model" in u))
