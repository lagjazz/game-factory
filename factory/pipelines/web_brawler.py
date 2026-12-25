"""Checks and packs the game.json of a top-down fighting action RPG ("kind": "brawler"). Runtime: kits/web/brawler/.

A fighter has a move list ("movesets") read like a fighting game's: four buttons (LP HP LK HK), motions in numpad
notation relative to the fighter's facing (236 = quarter circle forward), charges ([4]6), air moves (j.), throws
(LP+LK). Each move plays a baked clip of the fighter's character; its blows (window, limb, reach) come from the bake.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from factory.asset_lib import AssetLibError
from factory.asset_lib import resolve as resolve_ref
from factory.config import PATHS
from factory.pipelines.brawler_arms import arms_problems
from factory.pipelines.brawler_fair import fair_problems
from factory.pipelines.brawler_walk import route_break
from factory.pipelines.brawler_water import water_problems
from factory.workers.blender_worker import _run_blender_script
from factory.workers.char_worker import _web_glb
from factory.workers.polyhaven_worker import download_texture_set
from factory.workers.web_env import SKIES, _sky, _texture

_BAKE_SCRIPT = Path(__file__).resolve().parent.parent / "workers/arena_bake_blender.py"

SOUNDS: dict[str, str] = {  # stock sounds from the library (sfx names), by what the runtime plays
    # synthesised swishes by weight (factory/workers/fight_sfx.py), played as each strike leaves (sim "swing")
    "whiff_light": "whiff_light",
    "whiff_medium": "whiff_medium",
    "whiff_heavy": "whiff_heavy",
    # hits by weight, layered (factory/workers/fight_sfx.py hits) from punches carved out of a bought Unreal pack
    # (gf sfx-carve with kits/web/specs/brawler_carve.json): body, low end and sub thump, closed at 4 kHz so a blow
    # lands deep with no hiss on top; the heavier, the deeper and longer
    "light": "hit_light",
    "medium": "hit_medium",
    "heavy": "hit_heavy",
    "crit": "hit_crit",
    "crack": "punch_crack",  # a sharp slap, only on a fireball landing (on a punch it was a high hiss)
    "block": "punch_block",
    "throw": "body_fall",
    "fall": "body_fall",
    "step": "footstep_stone",
    "projectile": "ki_fire",
    "blast": "ki_blast",
    # a fireball landing: a short bright magic burst (gf sfx-carve of Magic___Spell_Sounds_PRO with
    # kits/web/specs/brawler_magic_carve.json); the old blast stays under it as the tail
    "ki_hit": "ki_hit",
    "super": "boss_braam",
    "ko": "perfect_sting",
    "lose": "leak_downer",
    "shout": "kiai",
    "warn": "war_shout",  # a foe about to rush shouts before it goes (ai.js RUSH_WARN)
    "pain": "war_pain",
    "click": "ui_click",
    "crowd_cheer": "crowd_cheer",  # the street's people at a great blow (crowd.js)
    "wings": "pigeon_wings",  # a flock going up (alive.js)
    "cracker": "firecracker",
    "gong": "temple_gong",  # the dragon is called (umbrella.js pass; fight_sfx.gongs)
    "splash": "water_splash",  # a body going into the canal (fight_sfx.splashes)
    "smash": "prop_smash",  # a crate bursting (fight_sfx.smashes): a dark wooden thud, then its pieces
    "knock": "prop_knock",  # a blow that only shakes it
}
HIT_FX: dict[str, str] = {  # anime hit sparks (kits/web/brawler/hitfx.js), white on alpha, tinted at run time
    # the main sparks, coloured as drawn (Eric VFX Studio): flipbooks of a gold blow, a blue one (blocks), a star
    # burst and a fire splat, plus rays and a flare streak
    "spark_gold": "lib:effects/spark_gold.png",
    "spark_blue": "lib:effects/spark_blue.png",
    "spark_star": "lib:effects/spark_star.png",
    "spark_splat": "lib:effects/spark_splat.png",
    "spark_rays": "lib:effects/spark_rays.png",
    "spark_flare": "lib:effects/spark_flare.png",
    "hit_burst_dir": "lib:effects/hit_burst_dir.png",  # 3x2 jagged directional bursts, the main spark
    "hit_impact_shards": "lib:effects/hit_impact_shards.png",  # 2x2 shards
    "hit_anime_shock": "lib:effects/hit_anime_shock.png",  # 4x4 flipbook
    "hit_star_four": "lib:effects/hit_star_four.png",
    "hit_radial_streaks": "lib:effects/hit_radial_streaks.png",
    "hit_spiky_ring": "lib:effects/hit_spiky_ring.png",
    "hit_ring_soft": "lib:effects/hit_ring_soft.png",
    "hit_dust_burst": "lib:effects/hit_dust_burst.png",  # 8x4 flipbook
    # the fireballs (kits/web/brawler/kiball.js): coloured sprites, drawn additive
    "ki_core": "lib:effects/ki_core.png",  # energy ball with a halo
    "ki_swirl": "lib:effects/ki_swirl.png",  # spinning vortex
    "ki_tail": "lib:effects/ki_tail.png",  # comet tail, head on the left
    "ki_crackle": "lib:effects/ki_crackle.png",  # 2x2 electric crackles
    "ki_wisp": "lib:effects/ki_wisp.png",  # 2x2 wisps curling round the ball
    "ki_burst": "lib:effects/ki_burst.png",  # the blast going off
    "ki_flame": "lib:effects/ki_flame.png",  # 2x2 flame licks left behind
    "ki_plume": "lib:effects/ki_plume.png",  # blue flame, base at the bottom: the flaming tail
    "ember_tail": "lib:effects/ember_tail.png",  # 2x4 fire comet, head on the right
    "ember_core": "lib:effects/ember_core.png",  # fire ball
}
BUTTONS = ("LP", "HP", "LK", "HK", "P", "K", "LP+LK")
MOTIONS = ("", "2", "4", "6", "236", "214", "623", "421", "41236", "63214", "236236", "214214")
KINDS = ("normal", "special", "super", "throw", "follow")  # follow: no input, only a move's "then" leads to it
TIERS = ("light", "medium", "heavy", "crit_finisher")  # docs/VFX_AND_COMBAT_JUICE_SPEC.md
GUARDS = ("high", "mid", "low", "overhead", "unblockable")
ON_HIT = ("stun", "knockdown", "launch", "spin", "crumple")
FIGHTER_NUMBERS = ("hp", "walk", "run")
INPUT_RE = re.compile(r"^(?P<air>j\.)?(?:\[(?P<charge>[46])\])?(?P<motion>[1-9]*)(?P<button>LP\+LK|LP|HP|LK|HK|P|K)$")


class BrawlerSpecError(ValueError):
    """game.json for a brawler is missing a field or has a wrong value."""


def parse_input(text: str) -> dict[str, Any]:
    """'236P' -> {air, charge, motion, button}. Raises BrawlerSpecError for anything the runtime cannot read."""
    m = INPUT_RE.match(str(text))
    if not m or m["motion"] not in MOTIONS:
        raise BrawlerSpecError(f"input {text!r}: write [j.][[4]]<motion><button>, motion one of {', '.join(repr(x) for x in MOTIONS)}, "
                               f"button one of {', '.join(BUTTONS)} (e.g. 236P, 623HP, [4]6K, j.HK, LP+LK)")
    if m["charge"] and m["motion"] != "6":
        raise BrawlerSpecError(f"input {text!r}: a charge is held back, then forward: [4]6P")
    return {"air": bool(m["air"]), "charge": m["charge"], "motion": m["motion"], "button": m["button"]}


def _positive(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0


def _check_move(where: str, mv: Any) -> None:
    if not isinstance(mv, dict):
        raise BrawlerSpecError(f"{where} must be an object")
    for key in ("clip", "kind", "damage", "tier", "guard", "on_hit", *(() if mv.get("kind") == "follow" else ("input",))):
        if key not in mv:
            raise BrawlerSpecError(f"{where} needs {key}")
    if mv["kind"] != "follow":
        try:
            parse_input(mv["input"])
        except BrawlerSpecError as exc:
            raise BrawlerSpecError(f"{where}.{exc}") from exc
    for key, allowed in (("kind", KINDS), ("tier", TIERS), ("guard", GUARDS), ("on_hit", ON_HIT)):
        if mv[key] not in allowed:
            raise BrawlerSpecError(f"{where}.{key} must be one of {', '.join(allowed)}")
    if not _positive(mv["damage"]):
        raise BrawlerSpecError(f"{where}.damage must be above 0")
    if mv["kind"] == "super" and not _positive(mv.get("meter")):
        raise BrawlerSpecError(f"{where}: a super costs meter (\"meter\": 100 is one bar)")
    clips = mv.get("clips")  # one motion for each press in a chain, the first of them "clip"
    if clips is not None and (not isinstance(clips, list) or len(clips) < 2 or not all(isinstance(c, str) for c in clips) or clips[0] != mv["clip"]):
        raise BrawlerSpecError(f"{where}.clips: a list of two or more clips that begins with \"clip\"")
    if not isinstance(mv.get("flow", False), bool):
        raise BrawlerSpecError(f"{where}.flow is true or false")
    shot = mv.get("projectile")
    if shot is not None:
        _check_shot(f"{where}.projectile", shot)
    if "ex" in mv:
        _check_ex(f"{where}.ex", mv)
    if "assist" in mv:
        _check_assist(f"{where}.assist", mv)


ASSISTS = ("5", "6", "4", "2")  # the stick with the special button (inputs.js assisted): alone, toward, away, crouching


def _check_assist(where: str, mv: dict[str, Any]) -> None:
    a = mv["assist"]
    if a not in ASSISTS:
        raise BrawlerSpecError(f"{where} is the stick with the special button: one of {', '.join(ASSISTS)}")
    if mv["kind"] not in ("special", "super"):
        raise BrawlerSpecError(f"{where}: only a special or a super comes out of the special button")
    if (a == "2") != (mv["kind"] == "super"):
        raise BrawlerSpecError(f"{where}: \"2\" (crouching) is for the super, and a super takes \"2\"")


SHOT_LOOKS = ("tide", "crimson", "ember", "jade")  # kiball.js: blue ki, red ki, a fire comet, jade wind
SHOT_NUMBERS = ("speed", "range", "damage", "size")


def _check_shot(where: str, shot: dict[str, Any]) -> None:
    if not all(_positive(shot.get(k)) for k in SHOT_NUMBERS):
        raise BrawlerSpecError(f"{where} needs speed, range, damage and size above 0")
    if shot.get("look", "tide") not in SHOT_LOOKS:
        raise BrawlerSpecError(f"{where}.look must be one of {', '.join(SHOT_LOOKS)}")
    # the same motion with a different button throws a different ball: {"HP": {"look": "crimson", "speed": 12}}
    by = shot.get("by_button", {})
    if not isinstance(by, dict):
        raise BrawlerSpecError(f"{where}.by_button maps a button to changes")
    for button, change in by.items():
        if button not in ("LP", "HP", "LK", "HK") or not isinstance(change, dict) or not change:
            raise BrawlerSpecError(f"{where}.by_button.{button}: a button (LP HP LK HK) and what changes")
        for k, v in change.items():
            ok = v in SHOT_LOOKS if k == "look" else k in SHOT_NUMBERS and _positive(v)
            if not ok:
                raise BrawlerSpecError(f"{where}.by_button.{button}.{k}: look ({', '.join(SHOT_LOOKS)}) or a positive {'/'.join(SHOT_NUMBERS)}")


EX_KEYS = ("damage", "tier", "on_hit", "invuln", "travel", "rise", "projectile", "strike_r", "push", "cancel")
CANCELS = ("normal", "special", "super")  # what a move that landed may be cancelled into


def _check_ex(where: str, mv: dict[str, Any]) -> None:
    """The EX (OD) version of a special, the motion with both punches (or both kicks) for half a bar: what changes."""
    ex = mv["ex"]
    if mv["kind"] != "special":
        raise BrawlerSpecError(f"{where}: only a special has an ex version")
    if not isinstance(ex, dict) or not ex:
        raise BrawlerSpecError(f"{where} lists what the ex version changes: {', '.join(EX_KEYS)}")
    for k, v in ex.items():
        if k not in EX_KEYS:
            raise BrawlerSpecError(f"{where}.{k}: an ex version changes only {', '.join(EX_KEYS)}")
        if k == "tier" and v not in TIERS or k == "on_hit" and v not in ON_HIT:
            raise BrawlerSpecError(f"{where}.{k} must be one of {', '.join(TIERS if k == 'tier' else ON_HIT)}")
        if k == "invuln" and not (isinstance(v, list) and len(v) == 2 and all(_num(x) for x in v) and 0 <= v[0] < v[1]):
            raise BrawlerSpecError(f"{where}.invuln is [from, to] seconds of the clip")
        if k == "cancel" and not (isinstance(v, list) and v and all(c in CANCELS for c in v)):
            raise BrawlerSpecError(f"{where}.cancel lists what it cancels into: {', '.join(CANCELS)}")
        if k in ("damage", "travel", "rise", "strike_r", "push") and not _positive(v):
            raise BrawlerSpecError(f"{where}.{k} must be above 0")
    if "projectile" in ex:
        if "projectile" not in mv or not isinstance(ex["projectile"], dict):
            raise BrawlerSpecError(f"{where}.projectile changes the move's own projectile")
        _check_shot(f"{where}.projectile", {**mv["projectile"], **ex["projectile"], "by_button": {}})


def _check_moveset(name: str, moves: Any) -> None:
    if not isinstance(moves, dict) or not moves:
        raise BrawlerSpecError(f"movesets.{name} must list moves")
    seen: dict[str, str] = {}
    for key, mv in moves.items():
        _check_move(f"movesets.{name}.{key}", mv)
        if "then" in mv and mv["then"] not in moves:
            raise BrawlerSpecError(f"movesets.{name}.{key}.then {mv['then']!r} is not a move of {name}")
        if mv["kind"] == "follow":
            continue
        if mv["input"] in seen:
            raise BrawlerSpecError(f"movesets.{name}: {seen[mv['input']]} and {key} have the same input {mv['input']}")
        seen[mv["input"]] = key
    helped: dict[str, str] = {}
    for key, mv in moves.items():
        if "assist" in mv:
            if mv["assist"] in helped:
                raise BrawlerSpecError(f"movesets.{name}: {helped[mv['assist']]} and {key} have the same assist {mv['assist']}")
            helped[mv["assist"]] = key
    led = {mv.get("then") for mv in moves.values()}
    for key, mv in moves.items():
        if mv["kind"] == "follow" and key not in led:
            raise BrawlerSpecError(f"movesets.{name}.{key} is a follow-up that no move leads to (\"then\": \"{key}\")")


PALETTES = ("tide", "molten", "ember", "plain", "jade")  # the colour of a fighter's sparks and trails (brawler/vfx.js)


def _check_combos(name: str, combos: Any, moves: dict[str, Any]) -> None:
    """Target combos: [{name, seq: [move keys of this fighter, two or more]}], landed in order for bonus damage."""
    where = f"fighters.{name}.combos"
    if not isinstance(combos, list):
        raise BrawlerSpecError(f"{where} must be a list of {{name, seq}}")
    for row in combos:
        if not isinstance(row, dict) or not isinstance(row.get("name"), str) or not row["name"]:
            raise BrawlerSpecError(f"{where}: each combo needs a name")
        seq = row.get("seq")
        if not isinstance(seq, list) or len(seq) < 2:
            raise BrawlerSpecError(f"{where}.{row['name']}: seq lists two or more moves")
        unknown = [k for k in seq if k not in moves]
        if unknown:
            raise BrawlerSpecError(f"{where}.{row['name']}: unknown moves {unknown}")


def _check_routes(name: str, routes: Any) -> None:
    """Combo routes shown in the move list: [{how: "2LK 2LP › 236P", note}], the way to put moves together."""
    ok = isinstance(routes, list) and all(isinstance(r, dict) and isinstance(r.get("how"), str) and r["how"].strip()
                                          and isinstance(r.get("note", ""), str) for r in routes)
    if not ok:
        raise BrawlerSpecError(f"fighters.{name}.routes must be a list of {{how, note}}")


def _check_fighters(game: dict[str, Any]) -> None:
    chars, sets = game.get("chars", {}), game.get("movesets", {})
    for name, f in game["fighters"].items():
        if f.get("char") not in chars:
            raise BrawlerSpecError(f"fighters.{name}.char {f.get('char')!r} is not in chars")
        if f.get("moves") not in sets:
            raise BrawlerSpecError(f"fighters.{name}.moves {f.get('moves')!r} is not in movesets")
        for key in FIGHTER_NUMBERS:
            if not _positive(f.get(key)):
                raise BrawlerSpecError(f"fighters.{name}.{key} must be above 0")
        if "size" in f and not (_num(f["size"]) and 0.8 <= f["size"] <= 1.2):
            raise BrawlerSpecError(f"fighters.{name}.size must be a number from 0.8 to 1.2 (the model's height times it)")
        if "shield" in f:
            _check_ranges(f"fighters.{name}.shield", f["shield"], SHIELD_KEYS)
        if "phases" in f:
            _check_phases(f"fighters.{name}.phases", f["phases"])
        if "call" in f and (not isinstance(f["call"], str) or not f["call"].strip()):
            raise BrawlerSpecError(f"fighters.{name}.call: the short name the cutscenes show, not empty")
        if "palette" in f and f["palette"] not in PALETTES:
            raise BrawlerSpecError(f"fighters.{name}.palette must be one of {', '.join(PALETTES)}")
        _check_combos(name, f.get("combos", []), sets.get(f["moves"], {}))
        _check_routes(name, f.get("routes", []))
    if game.get("player") not in game["fighters"]:
        raise BrawlerSpecError(f"player {game.get('player')!r} is not in fighters")
    for hero in heroes_of(game):
        kinds = {mv["kind"] for mv in sets[game["fighters"][hero]["moves"]].values()}
        for need in ("special", "super"):
            if need not in kinds:
                raise BrawlerSpecError(f"the hero {hero}'s moves need at least one {need}")


def heroes_of(game: dict[str, Any]) -> list[str]:
    """The fighters the player may choose on the title screen (kits/web/brawler/heroes.js): "heroes", the default
    hero ("player") among them; without it, the player alone."""
    if "heroes" not in game:
        return [game["player"]]
    heroes = game["heroes"]
    if not isinstance(heroes, list) or not heroes or not all(isinstance(h, str) for h in heroes):
        raise BrawlerSpecError("heroes is a list of the fighters a player may choose, the player among them")
    for h in heroes:
        if h not in game["fighters"]:
            raise BrawlerSpecError(f"heroes: {h!r} is not in fighters")
        if heroes.count(h) > 1:
            raise BrawlerSpecError(f"heroes: {h!r} is there twice")
    if game["player"] not in heroes:
        raise BrawlerSpecError(f"heroes must hold the player {game['player']!r} (the hero chosen by default)")
    return heroes


HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
STYLES = ("terrace", "street")  # terrace: a round floor on a cliff top; street: a rectangle walled in by buildings
MAX_LIGHTS = 12
# real lights: every lit shader works each one out, and on Windows (ANGLE -> Direct3D) building those shaders took
# seconds a light; the rest are "light": false, a pool of colour on the floor
MAX_REAL_LIGHTS = 5
# a chapter hangs lamps all along its route; the runtime lights only the MAX_REAL_LIGHTS nearest the hero (view.js)
MAX_CHAPTER_LIGHTS = 240


def _num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _points(arena: dict[str, Any], key: str, n: int, what: str) -> None:
    rows = arena.get(key, [])
    if not isinstance(rows, list) or any(not isinstance(r, list) or len(r) != n or not all(map(_num, r)) for r in rows):
        raise BrawlerSpecError(f"arena.{key}: each row is {n} numbers ({what})")


def _check_street(arena: dict[str, Any], chapter: bool = False) -> None:
    b = arena.get("bounds")
    if not isinstance(b, list) or len(b) != 2 or not all(_num(v) and v >= 6 for v in b):
        raise BrawlerSpecError("arena.bounds is [width, depth] in metres of fighting floor, each 6 or more")
    yard = arena.get("yard", b)
    if not isinstance(yard, list) or len(yard) != 2 or not all(_num(v) and v >= w for v, w in zip(yard, b)):
        raise BrawlerSpecError("arena.yard is [width, depth] of paved ground, at least the bounds")
    lights = arena.get("lights", [])
    most = MAX_CHAPTER_LIGHTS if chapter else MAX_LIGHTS
    if not isinstance(lights, list) or len(lights) > most:
        raise BrawlerSpecError(f"arena.lights: at most {most} lamps (each costs every lit pixel)")
    for i, li in enumerate(lights):
        if not isinstance(li, dict) or len(li.get("at", [])) != 3 or not all(map(_num, li["at"])):
            raise BrawlerSpecError(f"arena.lights[{i}] needs at [x, y, z]")
        if not HEX.match(str(li.get("color", ""))):
            raise BrawlerSpecError(f"arena.lights[{i}].color must be like #ff2bd6")
        if not _num(li.get("power")) or li["power"] <= 0:
            raise BrawlerSpecError(f"arena.lights[{i}].power must be above 0")
        if "light" in li and not isinstance(li["light"], bool):
            raise BrawlerSpecError(f"arena.lights[{i}].light is true or false (false: only a pool of colour)")
    if not chapter and sum(1 for li in lights if li.get("light", True)) > MAX_REAL_LIGHTS:
        raise BrawlerSpecError(f"arena.lights: at most {MAX_REAL_LIGHTS} real lights; give the small ones \"light\": false")
    _points(arena, "cables", 7, "x1, y1, z1, x2, y2, z2, sag")
    _points(arena, "steam", 3, "x, y, z")
    blocks = arena.get("blocks", [])
    if not isinstance(blocks, list) or any(not isinstance(b, list) or len(b) != 5 or not all(map(_num, b)) or b[4] <= 0 for b in blocks):
        raise BrawlerSpecError("arena.blocks: each is [x0, y0, x1, y1, height] of solid building behind the fronts")
    if not isinstance(arena.get("wet", True), bool) and arena["wet"] not in ("puddles", "flagstones"):
        raise BrawlerSpecError("arena.wet is true (a rainy night's mirror), \"puddles\" (washed paving drying in the sun), \"flagstones\" (old granite slabs, dew on them) or false (dry)")
    _check_living(arena)
    rain = arena.get("rain", 0)
    if not _num(rain) or not 0 <= rain <= 1:
        raise BrawlerSpecError("arena.rain is 0 (dry) to 1 (a downpour)")


# what lives in a street (kits/web/brawler/alive.js): kind -> the keys it needs
ALIVE: dict[str, tuple[str, ...]] = {"sign": ("at", "text", "size"), "washing": ("at", "to"), "lanterns": ("at", "to"), "pigeons": ("at",),
                                     "cat": ("at",), "fan": ("at",), "wok": ("at",), "crackers": ("at",), "shop": ("at", "pic"), "hung": ("at", "model")}
DOINGS = ("talk", "stand", "watch", "walk")  # kits/web/brawler/crowdplan.js


def _check_living(arena: dict[str, Any]) -> None:
    for i, row in enumerate(arena.get("alive", [])):
        where = f"arena.alive[{i}]"
        need = ALIVE.get(row.get("kind")) if isinstance(row, dict) else None
        if need is None:
            raise BrawlerSpecError(f"{where}.kind must be one of {', '.join(ALIVE)}")
        for k in need:
            if k not in row:
                raise BrawlerSpecError(f"{where} (a {row['kind']}) needs {k}")
            if k in ("at", "to") and not (isinstance(row[k], list) and len(row[k]) in (2, 3) and all(map(_num, row[k]))):
                raise BrawlerSpecError(f"{where}.{k} is a point [x, y, z]")
    _points(arena, "shafts", 4, "x, y, width, strength: a sunbeam's foot")
    _points(arena, "shade", 6, "x0, y0, z0, x1, y1, z1: a roof out of the picture that throws its shade")
    seen = arena.get("seen", 18)
    if not isinstance(seen, int) or isinstance(seen, bool) or not 4 <= seen <= 40:
        raise BrawlerSpecError("arena.seen (how many of the crowd are drawn at once, each a few draws) must be 4 to 40")
    for i, p in enumerate(arena.get("crowd", [])):
        where = f"arena.crowd[{i}]"
        if not isinstance(p, dict) or not isinstance(p.get("who"), str) or not _xy(p.get("at")):
            raise BrawlerSpecError(f"{where} needs who (a lib:chars/crowd_NAME.glb) and at [x, y]")
        if p.get("do", "stand") not in DOINGS:
            raise BrawlerSpecError(f"{where}.do must be one of {', '.join(DOINGS)}")
        if p.get("do") == "walk" and not (isinstance(p.get("path"), list) and len(p["path"]) >= 2 and all(_xy(q) for q in p["path"])):
            raise BrawlerSpecError(f"{where}: one who walks needs path, two [x, y] points or more")


def crowd_set(who: str) -> str:
    """Which set of motions a model uses (crowdplan.js setOf)."""
    if re.match(r"^child.*_m$", who):
        return "boy"
    return "girl" if re.search(r"(_f$|^granny|^girl)", who) else "man"


def pack_crowd(arena: dict[str, Any], project: Path, out: Path) -> int:
    """The models of arena.crowd and the motions of their kinds -> out (assets/crowd). Returns how many models."""
    names = sorted({p["who"] for p in arena.get("crowd", [])})
    files = {f"{n}.glb": _source(f"lib:chars/crowd_{n}.glb", project) for n in names}
    files |= {f"clips_{s}.glb": _source(f"lib:anims/crowd_clips_{s}.glb", project) for s in sorted({crowd_set(n) for n in names})}
    if not files:
        shutil.rmtree(out, ignore_errors=True)
        return 0
    out.mkdir(parents=True, exist_ok=True)
    for name, src in files.items():
        if not src.is_file():
            raise BrawlerSpecError(f"arena.crowd: no such model {src}")
        shutil.copy2(src, out / name)
    for old in out.glob("*.glb"):
        if old.name not in files:
            old.unlink()
    return len(names)


def pack_shops(arena: dict[str, Any], out: Path) -> None:
    """The pictures of arena.shops ({name: file}) that open shopfronts show -> assets/shops."""
    from PIL import Image

    pics = arena.get("shops", {})
    for row in arena.get("alive", []):
        if row["kind"] == "shop" and row["pic"] not in pics:
            raise BrawlerSpecError(f"arena.alive: shop picture {row['pic']!r} is not in arena.shops")
    for name, ref in pics.items():
        if not Path(ref).is_file():
            raise BrawlerSpecError(f"arena.shops.{name}: no such picture {ref}")
        out.mkdir(parents=True, exist_ok=True)
        Image.open(ref).convert("RGB").resize((1024, 768)).save(out / f"{name}.webp", quality=84)


def _check_arena(arena: Any, chapter: bool = False) -> None:
    if not isinstance(arena, dict):
        raise BrawlerSpecError("arena must be an object")
    style = arena.get("style", "terrace")
    if style not in STYLES:
        raise BrawlerSpecError(f"arena.style must be one of {', '.join(STYLES)}")
    if arena.get("lighting") not in SKIES:
        raise BrawlerSpecError(f"arena.lighting must be one of {', '.join(SKIES)}")
    if style == "street":
        _check_street(arena, chapter)
    elif not _num(arena.get("radius")) or arena["radius"] < 4:
        raise BrawlerSpecError("arena.radius (metres of fighting floor) must be 4 or more")
    if not isinstance(arena.get("floor"), str):
        raise BrawlerSpecError("arena.floor must be a Poly Haven texture id, e.g. medieval_blocks_05")
    cam = arena.get("camera", {})
    limits = {"distance": (7, 18), "pitch": (14, 70), "lift": (0.5, 3)}
    if not isinstance(cam, dict) or any(k not in limits or not _num(v) or not limits[k][0] <= v <= limits[k][1] for k, v in cam.items()):
        raise BrawlerSpecError("arena.camera may set distance (7-18 m), pitch (14-70 degrees; low for a side-on street) and "
                               "lift (0.5-3 m: the height it looks at)")
    for i, p in enumerate(arena.get("props", [])):
        if "model" not in p or len(p.get("at", [])) != 3:
            raise BrawlerSpecError(f"arena.props[{i}] needs model and at [x, y, z]")
        if "glow" in p and not HEX.match(str(p["glow"])):
            raise BrawlerSpecError(f"arena.props[{i}].glow must be a colour like #ff2bd6 (it lights the model's own colours)")
        if "tint" in p and not HEX.match(str(p["tint"])):
            raise BrawlerSpecError(f"arena.props[{i}].tint must be a colour like #d9b48a (paints its walls)")
        if "break" in p:
            _check_break(f"arena.props[{i}].break", p["break"])


BREAK_KEYS = {"hp": (1, 1000), "r": (0.1, 2.0), "h": (0.1, 3.0)}


def _check_break(where: str, b: Any) -> None:
    """A prop the fighters can smash (kits/web/brawler/breakables.js)."""
    if not isinstance(b, dict) or set(b) - {*BREAK_KEYS, "drop", "color", "boom"}:
        raise BrawlerSpecError(f"{where}: an object of hp, r (metres round), h (metres high), drop (\"bun\") and color")
    for k, (lo, hi) in BREAK_KEYS.items():
        if k in b and not (_num(b[k]) and lo <= b[k] <= hi):
            raise BrawlerSpecError(f"{where}.{k} must be a number from {lo} to {hi}")
    if "boom" in b:
        _check_ranges(f"{where}.boom", b["boom"], {"r": (0.5, 5), "damage": (10, 600)})
    if b.get("drop") not in (None, "bun"):
        raise BrawlerSpecError(f"{where}.drop may only be \"bun\" (a bun that heals the hero)")
    if "color" in b and not HEX.match(str(b["color"])):
        raise BrawlerSpecError(f"{where}.color must be a colour like #8a6a45 (its splinters)")


def _check_waves(game: dict[str, Any]) -> None:
    waves = game.get("waves")
    if not isinstance(waves, list) or not waves:
        raise BrawlerSpecError("waves must list at least one wave")
    for i, w in enumerate(waves):
        names = [e.get("fighter") for e in w.get("enemies", [])] + ([w["boss"]] if "boss" in w else [])
        if not names:
            raise BrawlerSpecError(f"waves[{i}] has no enemies and no boss")
        for n in names:
            if n not in game["fighters"]:
                raise BrawlerSpecError(f"waves[{i}]: fighter {n!r} is not in fighters")


def _xy(v: Any) -> bool:
    return isinstance(v, list) and len(v) == 2 and all(_num(c) for c in v)


def _check_walk(level: dict[str, Any]) -> None:
    walk = level.get("walk", [{"route": True, "width": 8}])
    if not isinstance(walk, list) or not walk:
        raise BrawlerSpecError("level.walk lists the walkable ground: route, path, circle or rect pieces")
    for i, w in enumerate(walk):
        where = f"level.walk[{i}]"
        if not isinstance(w, dict):
            raise BrawlerSpecError(f"{where} must be an object")
        if w.get("route") or "path" in w:
            if "path" in w and (not isinstance(w["path"], list) or len(w["path"]) < 2 or not all(_xy(q) for q in w["path"])):
                raise BrawlerSpecError(f"{where}.path is two or more [x, y] points")
            if not _num(w.get("width")) or w["width"] < 2:
                raise BrawlerSpecError(f"{where}.width (metres of lane) must be 2 or more")
        elif "circle" in w:
            if not _xy(w["circle"]) or not _num(w.get("r")) or w["r"] < 2:
                raise BrawlerSpecError(f"{where}: a plaza is circle [x, y] with r 2 or more")
        elif "rect" in w:
            r = w["rect"]
            if not (isinstance(r, list) and len(r) == 4 and all(_num(c) for c in r)) or abs(r[2] - r[0]) < 2 or abs(r[3] - r[1]) < 2:
                raise BrawlerSpecError(f"{where}.rect is [x0, y0, x1, y1], each side 2 m or more")
        else:
            raise BrawlerSpecError(f"{where} must be {{route: true}}, {{path}}, {{circle, r}} or {{rect}}")


def _check_encounter(game: dict[str, Any], i: int, enc: Any) -> None:
    where = f"level.encounters[{i}]"
    if not isinstance(enc, dict):
        raise BrawlerSpecError(f"{where} must be an object")
    if not _xy(enc.get("at")):
        raise BrawlerSpecError(f"{where}.at is [x, y] on the route")
    if not _num(enc.get("r", 8)) or not 0 < enc.get("r", 8) <= 20:
        raise BrawlerSpecError(f"{where}.r (how near the hero comes before the group comes for him) must be 0 to 20 m")
    if "ring" in enc:
        raise BrawlerSpecError(f"{where}.ring: fights are open now, nothing holds them in; drop it (r says how near "
                               "the hero comes before the group comes for him)")
    frm = enc.get("from", [])
    if not isinstance(frm, list) or not all(_xy(q) for q in frm):
        raise BrawlerSpecError(f"{where}.from lists [x, y] posts where the foes stand until they come for the hero")
    names = [e.get("fighter") for e in enc.get("enemies", [])] + ([enc["boss"]] if "boss" in enc else [])
    if not names:
        raise BrawlerSpecError(f"{where} has no enemies and no boss")
    for n in names:
        if n not in game["fighters"]:
            raise BrawlerSpecError(f"{where}: fighter {n!r} is not in fighters")


def _check_level(game: dict[str, Any]) -> None:
    level = game["level"]
    if not isinstance(level, dict):
        raise BrawlerSpecError("level must be an object")
    route = level.get("route")
    if not isinstance(route, list) or len(route) < 2 or not all(_xy(q) for q in route):
        raise BrawlerSpecError("level.route is the main way: two or more [x, y] points")
    if not _xy(level.get("start", route[0])):
        raise BrawlerSpecError("level.start is [x, y] where the hero begins")
    _check_walk(level)
    if gap := route_break(level):
        raise BrawlerSpecError(f"level.walk: nobody can pass the route at {gap}; let the pieces of ground there overlap by a metre or more")
    encs = level.get("encounters")
    if not isinstance(encs, list) or not encs:
        raise BrawlerSpecError("level.encounters must list at least one fight")
    for i, enc in enumerate(encs):
        _check_encounter(game, i, enc)
    recover = level.get("recover", 0.15)
    if not _num(recover) or not 0 <= recover <= 1:
        raise BrawlerSpecError("level.recover (share of health back after a fight) must be 0 to 1")
    if "scenes" in level:
        _check_scenes(game, level["scenes"], len(encs))
    for wrong in water_problems(level, game["arena"])[:1]:
        raise BrawlerSpecError(wrong)


SHIELD_KEYS = {"arc": (30, 270), "breaks": (1, 20), "rest": (10, 600)}  # kits/web/brawler/umbrella.js
HAZARD_KEYS = {"every": (30, 1200), "warn": (15, 300), "r": (0.3, 3), "damage": (1, 500)}


def _check_ranges(where: str, value: Any, keys: dict[str, tuple[float, float]]) -> None:
    """An object of exactly these keys, each a number in its range."""
    if not isinstance(value, dict) or set(value) != set(keys):
        raise BrawlerSpecError(f"{where} is an object of {', '.join(keys)}")
    for k, (lo, hi) in keys.items():
        if not (_num(value[k]) and lo <= value[k] <= hi):
            raise BrawlerSpecError(f"{where}.{k} must be a number from {lo} to {hi}")


def _check_phases(where: str, phases: Any) -> None:
    """[{below, hazard?}], highest share first: a boss's later phases as his health runs down."""
    if not isinstance(phases, list) or not phases:
        raise BrawlerSpecError(f"{where} lists the phases: [{{below, hazard}}], highest share of health first")
    last = 1.0
    for i, p in enumerate(phases):
        if not isinstance(p, dict) or set(p) - {"below", "hazard"} or not (_num(p.get("below")) and 0 < p["below"] < last):
            raise BrawlerSpecError(f"{where}[{i}]: below (a share of health under 1, falling phase by phase) and hazard")
        last = p["below"]
        if "hazard" in p:
            hazard = p["hazard"]
            if isinstance(hazard, dict) and hazard.get("kind", "sign") not in ("sign", "dragon"):
                raise BrawlerSpecError(f"{where}[{i}].hazard.kind is sign (falls on the hero) or dragon (flies down his lane)")
            _check_ranges(f"{where}[{i}].hazard", {k: v for k, v in hazard.items() if k != "kind"} if isinstance(hazard, dict) else hazard, HAZARD_KEYS)


SCENE_AT = re.compile(r"^(start|(meet|after):(\d+))$")


def _check_scenes(game: dict[str, Any], scenes: Any, groups: int) -> None:
    """Cutscenes (kits/web/brawler/scenes.js): {moment: [{who, say, as?}]}."""
    if not isinstance(scenes, dict):
        raise BrawlerSpecError("level.scenes is an object: moment (start, meet:N, after:N) -> lines")
    for at, lines in scenes.items():
        m = SCENE_AT.match(at)
        if not m or (m.group(3) is not None and int(m.group(3)) >= groups):
            raise BrawlerSpecError(f"level.scenes.{at}: a moment is start, meet:N or after:N with N a group (0 to {groups - 1})")
        if not isinstance(lines, list) or not lines:
            raise BrawlerSpecError(f"level.scenes.{at} must list one line or more")
        for i, line in enumerate(lines):
            where = f"level.scenes.{at}[{i}]"
            if not isinstance(line, dict):
                raise BrawlerSpecError(f"{where}: an object of who, say and as (the name shown)")
            extra = sorted(set(line) - {"who", "say", "as", "by", *FILM})
            if extra:
                raise BrawlerSpecError(f"{where}: unknown {', '.join(extra)} (a line has who, say, as, by, {', '.join(FILM)})")
            _check_film(game, where, line)
            if "by" in line:
                by = line["by"]
                if not isinstance(by, dict):
                    raise BrawlerSpecError(f"{where}.by: hero -> what the line says when that hero plays")
                heroes = heroes_of(game)
                for hero, words in by.items():
                    if hero not in heroes:
                        raise BrawlerSpecError(f"{where}.by.{hero}: not one of the heroes {heroes}")
                    if not isinstance(words, str) or not words.strip():
                        raise BrawlerSpecError(f"{where}.by.{hero}: the words, not empty")
            silent = line.get("say") == "" and "wait" in line
            if silent:
                continue
            if "as" in line and (not isinstance(line["as"], str) or not line["as"].strip()):
                raise BrawlerSpecError(f"{where}.as: the name shown, not empty")
            if line.get("who") not in ("narrator", "npc") and line.get("who") not in game["fighters"]:
                raise BrawlerSpecError(f"{where}.who {line.get('who')!r}: \"narrator\" or a fighter")
            if not isinstance(line.get("say"), str) or not line["say"].strip():
                raise BrawlerSpecError(f"{where}.say: the words, not empty")


FILM = ("shot", "act", "place", "panel", "cue", "wait", "title", "voice_as")  # what makes a line a film's (scenes.js, cinema.js)


def _check_film(game: dict[str, Any], where: str, line: dict[str, Any]) -> None:
    def point(v: Any) -> bool:
        return isinstance(v, list) and len(v) == 3 and all(map(_num, v))

    shot = line.get("shot")
    if shot is not None:
        if not isinstance(shot, dict) or not point(shot.get("from")) or any(k in shot and not point(shot[k]) for k in ("to", "look", "lookTo")):
            raise BrawlerSpecError(f"{where}.shot: from (and to, look, lookTo) are [x, y, z] metres from whom it is on")
        on = shot.get("on", "hero")
        if not (_xy(on) or on == "hero" or on in game["fighters"]):
            raise BrawlerSpecError(f"{where}.shot.on {on!r}: \"hero\", a fighter or [x, y]")
    for key in line.get("act", {}):
        if key != "hero" and key not in game["fighters"]:
            raise BrawlerSpecError(f"{where}.act.{key}: \"hero\" or a fighter, with the clip to play")
    for key, at in line.get("place", {}).items():
        if key not in game["fighters"] or not _xy(at):
            raise BrawlerSpecError(f"{where}.place.{key}: a fighter and where he is, [dx, dy] metres from the hero")
    if line.get("panel") and line["panel"] not in game.get("panels", {}):
        raise BrawlerSpecError(f"{where}.panel {line['panel']!r} is not in panels")
    if "wait" in line and not (_num(line["wait"]) and 0 < line["wait"] <= 20):
        raise BrawlerSpecError(f"{where}.wait: seconds the beat lasts, 0 to 20")


READ_CJK = 0.21  # seconds a character takes to read, for a line with no voice
AFTER = 0.45  # seconds of quiet after a voice ends


def _seconds(path: Path) -> float:
    run = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], capture_output=True, text=True, timeout=60)
    try:
        return float(run.stdout.strip())
    except ValueError as exc:
        raise BrawlerSpecError(f"cannot read the length of {path}: {run.stderr.strip()[-300:]}") from exc


def pack_film(game: dict[str, Any], assets: Path) -> dict[str, Any]:
    """The score, the illustrations and the voices -> assets. Returns what replaces them in the packed game: music and
    panels as urls, and the level with every scene line's hold (frames) and voice ({url} or {hero: {url}})."""
    out: dict[str, Any] = {}
    if game.get("music"):
        (assets / "music").mkdir(parents=True, exist_ok=True)
        out["music"] = {}
        for cue, refs in game["music"].items():
            out["music"][cue] = []
            for i, ref in enumerate([refs] if isinstance(refs, str) else refs):
                src = Path(ref)
                if not src.is_file():
                    raise BrawlerSpecError(f"music.{cue}: no such file {ref}")
                dst = assets / "music" / f"{cue}_{i}{src.suffix.lower()}"
                shutil.copy2(src, dst)
                out["music"][cue].append(f"./assets/music/{dst.name}")
    if game.get("panels"):
        from PIL import Image

        (assets / "panels").mkdir(parents=True, exist_ok=True)
        out["panels"] = {}
        for name, ref in game["panels"].items():
            if not Path(ref).is_file():
                raise BrawlerSpecError(f"panels.{name}: no such picture {ref}")
            Image.open(ref).convert("RGB").save(assets / "panels" / f"{name}.webp", quality=86)
            out["panels"][name] = f"./assets/panels/{name}.webp"
    level = game.get("level") or {}
    if level.get("scenes"):
        voices = Path(level["voices"]) if level.get("voices") else None
        if voices:
            (assets / "voice").mkdir(parents=True, exist_ok=True)
        elif (assets / "voice").exists():
            shutil.rmtree(assets / "voice")  # a chapter that has gone silent
        scenes = {key: [_film_line(game, key, i, line, voices, assets / "voice") for i, line in enumerate(lines)] for key, lines in level["scenes"].items()}
        out["level"] = {**{k: v for k, v in level.items() if k != "voices"}, "scenes": scenes}
    return out


def _film_line(game: dict[str, Any], key: str, i: int, line: dict[str, Any], voices: Path | None, out: Path) -> dict[str, Any]:
    if not any(k in line for k in FILM):
        return line  # an old plain line: it waits for the button
    row = {k: v for k, v in line.items() if k not in ("voice_as", "wait")}
    stem = f"{key.replace(':', '_')}_{i:02d}"
    took = 0.0
    for hero in ("", *heroes_of(game)):
        src = voices / f"{stem}{'_' + hero if hero else ''}.mp3" if voices else None
        if src is None or not src.is_file():
            continue
        shutil.copy2(src, out / src.name)
        took = max(took, _seconds(src))
        said = {"url": f"./assets/voice/{src.name}"}
        row["voice"] = {**row.get("voice", {}), **({hero: said} if hero else said)}
    text = line.get("say", "")
    seconds = line.get("wait") or (took + AFTER if took else 1.0 + READ_CJK * len(text))
    return {**row, "say": text, "hold": round(seconds * 60)}


def validate(game: dict[str, Any]) -> None:
    for key in ("chars", "fighters", "movesets", "player", "arena"):
        if key not in game:
            raise BrawlerSpecError(f"game.json needs {key}")
    if "waves" not in game and "level" not in game:
        raise BrawlerSpecError("game.json needs waves (an arena) or level (a chapter)")
    for name, moves in game["movesets"].items():
        _check_moveset(name, moves)
    _check_fighters(game)
    pace = game.get("pace", 1)
    if not _num(pace) or not 0.6 <= pace <= 1.2:
        raise BrawlerSpecError("pace (how fast the fight runs) must be 0.6 to 1.2; 1 is as the motions were captured")
    recover = game.get("recover", 0.35)
    if not isinstance(recover, (int, float)) or not 0 <= recover <= 1:
        raise BrawlerSpecError("recover (share of health back between trials) must be 0 to 1")
    _check_arena(game["arena"], "level" in game)
    for wrong in [*arms_problems(game), *fair_problems(game)][:1]:
        raise BrawlerSpecError(wrong)
    if "waves" in game:
        _check_waves(game)
    if "level" in game:
        _check_level(game)


def check_moves(game: dict[str, Any], baked: dict[str, Any]) -> None:
    """After the bake: every move's clip is one of its character's attack clips (with blows found in it)."""
    for name, f in game["fighters"].items():
        clips = baked[f["char"]]["clips"]
        for key, mv in game["movesets"][f["moves"]].items():
            for clip in mv.get("clips", [mv["clip"]]):
                row = clips.get(clip)
                if row is None:
                    raise BrawlerSpecError(f"movesets.{f['moves']}.{key}: {f['char']} has no clip {clip!r}")
                if not row.get("hits"):
                    raise BrawlerSpecError(f"movesets.{f['moves']}.{key}: clip {clip!r} is not an attack (\"attack\": true in the character)")


def _floor_maps(floor_id: str) -> dict[str, Any]:
    return download_texture_set(floor_id, "2k")


def _source(ref: str, project: Path) -> Path:
    try:
        return resolve_ref(ref, project)
    except AssetLibError as exc:
        raise BrawlerSpecError(str(exc)) from exc


def bake_static(rows: list[dict[str, Any]], dst: Path) -> None:
    """Copies of models (rows: model path, at, yaw, scale) -> one browser GLB, its parts joined by material and its
    textures shared: a street's few hundred wall modules then cost a handful of draw calls and one set of textures."""
    tmp = dst.with_name(f".{dst.stem}_raw.glb")
    job = dst.with_name(f".{dst.stem}_job.json")
    job.write_text(json.dumps([{**r, "model": str(r["model"])} for r in rows]), encoding="utf-8")
    try:
        _run_blender_script(_BAKE_SCRIPT.read_text(encoding="utf-8"), [str(job), str(tmp)], timeout=1800)
        cmd = [str(PATHS.gltf_transform_bin), "optimize", str(tmp), str(dst), "--compress", "meshopt", "--texture-compress", "webp",
               "--texture-size", "1024", "--simplify", "false", "--join", "true", "--flatten", "true", "--palette", "false", "--instance", "false"]
        run = subprocess.run(cmd, env=PATHS.tool_env(), capture_output=True, text=True, timeout=900)
        if run.returncode != 0 or not dst.exists():
            raise BrawlerSpecError(f"baking the still props failed:\n{(run.stdout + run.stderr)[-1500:]}")
    finally:
        tmp.unlink(missing_ok=True)
        job.unlink(missing_ok=True)


def pack_hit_fx(out: Path) -> dict[str, str]:
    """Copy the hit-spark textures into the game: {name: url}."""
    out.mkdir(parents=True, exist_ok=True)
    urls: dict[str, str] = {}
    for name, ref in HIT_FX.items():
        try:
            src = resolve_ref(ref, out)
        except AssetLibError as exc:
            raise BrawlerSpecError(f"hit spark {name}: {exc}") from exc
        shutil.copy2(src, out / f"{name}.png")
        urls[name] = f"./assets/fx/{name}.png"
    return urls


def pack_arena(game: dict[str, Any], project: Path, out: Path) -> dict[str, Any]:
    """The fighting floor's sky, stone and props -> out; returns what the runtime reads (assets/arena/...)."""
    arena = game["arena"]
    out.mkdir(parents=True, exist_ok=True)
    props = []
    still = []  # cast no shadow and do not glow: baked into one model
    for i, p in enumerate(arena.get("props", [])):
        src = _source(p["model"], project)
        if not src.is_file():
            raise BrawlerSpecError(f"arena.props[{i}].model: no such file {p['model']}")
        if p.get("cast") is False and "glow" not in p and "break" not in p and "level" not in game:  # a chapter keeps copies (view.js chunks)
            still.append({"model": src, "at": p["at"], "yaw": p.get("yaw", 0), "scale": p.get("scale", 1.0)})
            continue
        dst, stamp = out / src.name, out / f".{src.stem}.from"
        want = f"{src.resolve()} {src.stat().st_mtime_ns}"
        if not dst.exists() or not stamp.exists() or stamp.read_text(encoding="utf-8") != want:
            _web_glb(src, dst)
            stamp.write_text(want, encoding="utf-8")
        row = {"glb": dst.name, "at": p["at"], "yaw": p.get("yaw", 0), "scale": p.get("scale", 1.0)}
        props.append({**row, **{k: p[k] for k in ("glow", "glow_power", "cast", "break", "tint", "float", "merge") if k in p}})
    static = None
    if still:
        dst, stamp = out / "arena_static.glb", out / ".arena_static.from"
        want = json.dumps([{**r, "model": f"{r['model'].resolve()} {r['model'].stat().st_mtime_ns}"} for r in still])
        if not dst.exists() or not stamp.exists() or stamp.read_text(encoding="utf-8") != want:
            bake_static(still, dst)
            stamp.write_text(want, encoding="utf-8")
        static = dst.name
    used = {p["glb"] for p in props} | ({static} if static else set())
    for old in out.glob("*.glb"):  # models an earlier build packed that no row uses now
        if old.name not in used:
            old.unlink()
    floor = _floor_maps(arena["floor"])
    maps = {k: _texture(floor["maps"][k], out, 1024) for k in ("diff", "nor", "arm")}
    ground = None
    if arena.get("ground"):  # the plateau around the fighting floor
        g = _floor_maps(arena["ground"])
        ground = {**{k: _texture(g["maps"][k], out, 1024) for k in ("diff", "nor", "arm")}, "size_m": g["size_m"]}
    clouds = []
    for i, ref in enumerate(arena.get("clouds", [])):
        src = _source(ref, project)
        if not src.is_file():
            raise BrawlerSpecError(f"arena.clouds[{i}]: no such file {ref}")
        shutil.copy2(src, out / f"cloud_{i}{src.suffix.lower()}")
        clouds.append(f"cloud_{i}{src.suffix.lower()}")
    packed = {"lighting": arena["lighting"], "sky": _sky(arena["lighting"], out),
              "floor": {**maps, "size_m": floor["size_m"]}, "ground": ground, "props": props, "clouds": clouds,
              **({"camera": arena["camera"]} if arena.get("camera") else {}), **({"static": static} if static else {})}
    if arena.get("style") == "street":
        return {**packed, "style": "street", "bounds": arena["bounds"], "yard": arena.get("yard", arena["bounds"]),
                "lights": arena.get("lights", []), "cables": arena.get("cables", []), "steam": arena.get("steam", []),
                "rain": arena.get("rain", 0), "wet": arena.get("wet", True), "blocks": arena.get("blocks", []),
                **{k: arena[k] for k in ("alive", "shafts", "shade", "crowd", "storm", "river", "arms", "hours", "seen") if k in arena}}
    return {**packed, "style": "terrace", "radius": arena["radius"], "cliff": arena.get("cliff", 30)}
