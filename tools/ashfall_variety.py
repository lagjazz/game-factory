"""Who fights in Ashfall, with what, and what lies about: writes units, weapons, chars, mixes, gear and bosses into game.json.

usage: python tools/ashfall_variety.py PROJECT      (then gf web-check PROJECT --quick)
The maps are not touched: a level keeps its fights, and each game draws who really comes from the level's "mix"."""
from __future__ import annotations

import json
import sys
from pathlib import Path

GUN = "lib:guns/{}.glb"


def gun(name: str, damage: float, rate: float, spread: list[float], reach: float, speed: float, model: str | None = None, **more) -> dict:
    return {"name": name, "damage": damage, "rate": rate, "spread": spread, "range": reach, "speed": speed, **({"model": GUN.format(model)} if model else {}), **more}


# found on the way
FINDS = {
    "smg": gun("Submachine gun", 11, 13, [2, 7], 20, 70, "modular_rifle_3", bloom=0.35, recover=9, mag=35, ammo=210, reload=1.5, laser=2),
    "lmg": gun("Light machine gun", 17, 10, [1.8, 7], 32, 75, "mp_mg_m240", bloom=0.35, recover=7, mag=100, ammo=200, reload=4.0, laser=3),
    "glauncher": gun("Grenade launcher", 0, 1.4, [0.5, 1], 24, 20, "rocket_launcher_2", mag=6, ammo=18, reload=2.8, arc=True, splash=2.8, blast=105, laser=2),
    "rail": gun("Rail gun", 130, 0.9, [0, 0.5], 60, 170, "sniper_rifle_6", mag=4, ammo=20, reload=2.4, through=True, laser=30),
    "hushed": gun("Silenced rifle", 24, 6, [0.6, 4], 32, 75, "assault_rifle_5", bloom=0.4, recover=9, mag=25, ammo=175, reload=1.8, quiet=0.25, laser=3),
    "flamer": gun("Flamethrower", 1.6, 16, [3, 6], 8.5, 17, "automatic_gun_5", mag=140, ammo=280, reload=3.0, burn=16),
}
# theirs
THEIRS = {
    "e_sniper": gun("Sniper rifle", 32, 0.4, [0, 0.2], 48, 150, "sniper_rifle_4", mag=5, reload=3.0, laser=45),
    "e_shotgun": gun("Breaching gun", 2.4, 0.9, [5, 7], 13, 65, "shotgun_2", pellets=7, mag=6, reload=2.8),
    "e_smg": gun("Machine pistol", 3.0, 8, [3, 8], 20, 65, "modular_rifle_3", bloom=0.6, recover=7, mag=25, reload=2.2),
    "e_lobber": gun("Grenade thrower", 0, 0.45, [1.5, 3], 24, 20, "rocket_launcher_2", mag=4, reload=4.0, arc=True, splash=2.2, blast=28),
    "e_flamer": gun("Flame projector", 0.7, 13, [3, 6], 7.5, 16, "automatic_gun_5", mag=90, reload=3.2, burn=6),
    "minigun": gun("Rotary gun", 2.3, 14, [3, 8], 32, 72, "machine_gun_1", bloom=0.25, recover=8),
    "mortar": gun("Shoulder mortars", 0, 0.5, [2, 3], 26, 20, pellets=3, arc=True, splash=2.3, blast=28),
    "rockets": gun("Rocket pods", 0, 0.9, [2, 3], 30, 20, pellets=2, arc=True, splash=2.4, blast=30),
    "twin": gun("Twin guns", 0, 0.3, [0.6, 1.6], 42, 48, pellets=2, splash=2.6, blast=30),
}


def man(name: str, hp: int, speed: float, weapon: str, char: str, **more) -> dict:
    return {"name": name, "hp": hp, "speed": speed, "weapon": weapon, "char": f"{char}", **more}


KINDS = {
    "sniper": man("Sniper", 45, 2.8, "e_sniper", "sniper", role="sniper", lock=1.35, skill=0.8, react=0.4, sight=30, most=1),
    "breacher": man("Breacher", 65, 3.6, "e_shotgun", "breacher", role="rusher", close=4, skill=0.5, react=0.35, most=2),
    "shield": man("Shield bearer", 75, 2.4, "e_smg", "shield", role="shield", shield=130, close=5, skill=0.35, react=0.6, most=1),
    "grenadier": man("Grenadier", 65, 2.8, "e_lobber", "grenadier", role="grenadier", skill=0.55, react=0.5, most=1),
    "medic": man("Medic", 60, 3.1, "carbine", "medic", role="medic", skill=0.3, react=0.6, most=1),
    "flamer": man("Flame trooper", 95, 3.0, "e_flamer", "flamer", role="rusher", close=4.5, armor=0.15, skill=0.5, react=0.4, most=1, bomb={"r": 2.6, "damage": 45}),
    "dog": {"name": "Bomb dog", "hp": 36, "speed": 5.6, "role": "charger", "vehicle": True, "nimble": True, "radius": 0.45, "height": 0.75, "bomb": {"r": 2.8, "damage": 28}, "most": 1},
    "drone": {"name": "Gun drone", "hp": 32, "speed": 3.6, "weapon": "e_smg", "role": "drone", "vehicle": True, "nimble": True, "fly": 3.0, "radius": 0.55, "height": 0.7, "keep": [7, 10], "skill": 0.35, "react": 0.5, "most": 2},
}
BOSSES = {
    "boss_exo": man("Colonel Varga", 420, 2.1, "minigun", "exo", role="exo", weapon2="mortar", height=2.5, radius=0.8, muzzle=1.6, armor=0.25, keep=[6, 12], skill=0.5, react=0.5, sight=26,
                    boss={"rage": 0.3, "adds": [{"below": 0.65, "unit": "trooper", "count": 2}, {"below": 0.35, "unit": "dog", "count": 2}]}),
    "boss_gunship": {"name": "Black Kite", "hp": 480, "speed": 5.2, "weapon": "minigun", "weapon2": "rockets", "role": "gunship", "vehicle": True, "nimble": True, "fly": 6.0, "radius": 1.7, "height": 1.8, "model": "heli",
                     "keep": [12, 16], "armor": 0.2, "skill": 0.45, "sight": 30, "boss": {"rage": 0.3, "adds": [{"below": 0.6, "unit": "drone", "count": 2}]}},
    "boss_walker": {"name": "Arachne", "hp": 440, "speed": 2.6, "weapon": "cannon", "weapon2": "coax", "vehicle": True, "radius": 1.9, "height": 2.4, "model": "walker", "armor": 0.6, "turn": 45, "keep": [8, 15], "lock": 1.1,
                    "skill": 0.4, "sight": 24, "boss": {"rage": 0.35, "adds": [{"below": 0.7, "unit": "dog", "count": 2}, {"below": 0.35, "unit": "dog", "count": 2}]}},
    "boss_siege": {"name": "Behemoth", "hp": 540, "speed": 1.6, "weapon": "twin", "weapon2": "coax", "vehicle": True, "radius": 2.3, "height": 2.8, "model": "siege", "armor": 0.8, "turn": 30, "keep": [10, 18], "lock": 1.3,
                   "skill": 0.4, "sight": 24, "boss": {"rage": 0.3, "adds": [{"below": 0.6, "unit": "trooper", "count": 2}, {"below": 0.3, "unit": "breacher", "count": 1}]}},
}
CHARS = ("sniper", "breacher", "shield", "grenadier", "medic", "flamer", "exo")

ARSENAL = {"shotgun": {"shotgun": 3, "smg": 3, "flamer": 2, "hushed": 2}, "sniper": {"sniper": 3, "rail": 2, "lmg": 3, "glauncher": 2}}


def mix(plain: float, **kinds: float) -> dict:
    return {"trooper": {"trooper": plain, **kinds}}


# level by level: who may come, what lies about, the boss that takes the last fight (in the tank's place, or added)
# the operation's sorties are drawn with level 1's sheet: where a brief asks for a tank, any boss may stand
SORTIE = {"tank": {"tank": 2, "boss_exo": 1, "boss_gunship": 1, "boss_walker": 1, "boss_siege": 1}}
LEVELS = [
    {"mix": SORTIE | mix(14, breacher=1, sniper=0.7, medic=0.7, dog=0.8), "loot": {"medkit": 4, "vest": 1}, "drums": 2, "boss": "boss_exo"},
    {"mix": mix(14, breacher=1, shield=1, dog=1, sniper=0.7, medic=0.6), "loot": {"medkit": 4, "vest": 1, "stim": 1}, "drums": 2, "boss": None},
    {"mix": mix(14, breacher=1.2, shield=1, grenadier=1, sniper=1, medic=1, dog=1, drone=0.8), "loot": {"medkit": 4, "vest": 2, "stim": 1, "radio": 1}, "drums": 2, "boss": "boss_gunship"},
    {"mix": mix(18, breacher=1, flamer=1, sniper=1, medic=1, drone=1.4, dog=0.8, shield=0.8), "loot": {"medkit": 4, "vest": 2, "stim": 1, "radio": 1}, "drums": 2, "boss": "boss_walker"},
    {"mix": mix(11, breacher=1, drone=1.6, sniper=1, grenadier=0.8), "loot": {"medkit": 4, "vest": 1, "radio": 1}, "drums": 3, "boss": "boss_siege"},
    {"mix": mix(12, shield=1.2, grenadier=1, flamer=1, medic=1, sniper=0.8), "loot": {"medkit": 4, "vest": 1, "stim": 1, "radio": 1}, "drums": 2, "boss": "boss_gunship"},
    {"mix": mix(12, breacher=1, shield=1, flamer=0.8, grenadier=1, dog=1.4, medic=1), "loot": {"medkit": 5, "vest": 1, "radio": 1}, "drums": 2, "boss": "boss_exo"},
    {"mix": mix(11, sniper=1.6, drone=1.4, dog=1.4, shield=1, medic=1), "loot": {"medkit": 5, "vest": 1, "stim": 1, "radio": 1}, "drums": 2, "boss": "boss_walker"},
    {"mix": mix(11, flamer=1.4, breacher=1.4, grenadier=1.2, drone=1, sniper=1, medic=0.8), "loot": {"medkit": 5, "vest": 2, "radio": 1}, "drums": 4, "boss": "boss_siege"},
]


def cast_boss(level: dict, boss: str | None) -> dict:
    """The last fight's tank (or the boss put there before) gives its place to this level's boss; a fight without one gets him too."""
    if not boss:
        return level
    *before, last = level["fights"]
    big = [i for i, g in enumerate(last["groups"]) if g["unit"] in ("tank", *BOSSES)]
    groups = [{**g, "unit": boss} if i in big[:1] else g for i, g in enumerate(last["groups"]) if i not in big[1:]]
    if not big:
        _, y0, x1, y1 = last["zone"]
        far = max(last["groups"], key=lambda g: g["at"][0])
        groups = [*groups, {"unit": boss, "at": [round(min(x1 - 3, far["at"][0]), 2), round((y0 + y1) / 2 if boss == "boss_gunship" else far["at"][1], 2)]}]
    return {**level, "fights": [*before, {**last, "groups": groups}]}


def main() -> None:
    path = Path(sys.argv[1]) / "game.json"
    game = json.loads(path.read_text(encoding="utf-8"))
    game["weapons"] = {**game["weapons"], **FINDS, **THEIRS}
    units = {**KINDS, **BOSSES}
    game["units"]["player"] = {**game["units"]["player"], "hp": 125}  # more ways to die now, a little more to lose
    game["units"]["ally"] = {**game["units"]["ally"], "hp": 150}
    game["units"] = {**game["units"], **{k: {**u, **({"char": f"soldier_{u['char']}"} if "char" in u else {})} for k, u in units.items()}}
    game["chars"] = {**game["chars"], **{f"soldier_{c}": f"kits/web/chars/soldier_{c}.json" for c in CHARS}}
    levels = [{k: v for k, v in game.items() if k != "levels"}, *game["levels"]]
    out = []
    for level, plan in zip(levels, LEVELS, strict=False):
        out.append({**cast_boss(level, plan["boss"]), "mix": plan["mix"], "loot": plan["loot"], "drums": plan["drums"], "arsenal": ARSENAL})
    first, *later = out
    path.write_text(json.dumps({**first, "levels": [*later, *levels[len(out):]]}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(units)} new kinds, {len(FINDS)} new guns to find, {len(out)} levels cast")


if __name__ == "__main__":
    main()
