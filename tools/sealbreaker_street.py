"""SEALBREAKER chapter one, 九龙寨城 late in the afternoon: writes PROJECT/game.json from the walls and stalls of
arpg/tools/kowloon_side.py and everything that makes the street live: house fronts painted by building, signs, washing,
lanterns, people, pigeons, sunbeams, the gang (seven styles, twelve looks), the story and its score.

usage: python tools/sealbreaker_street.py PROJECT_DIR
"""
from __future__ import annotations

import json
import random
import sys
from pathlib import Path

DATA = Path("/mnt/ai/game-factory-data/arpg")
sys.path[:0] = [str(Path(__file__).resolve().parent), str(DATA / "tools")]
import kowloon_side as side
from sealbreaker_story import ONE as SCENES

rnd = random.Random(23)
# the back line of each stretch (x from, x to, y of the fronts) and how near the wall people stand
STRETCH = [(-6, 62, 6.3), (62, 114, 13.7), (114, 152, 4.3), (152, 198, 11.7), (198, 238, 11.7)]
PLASTER = ["#f0c987", "#e59a70", "#a9d0bd", "#f3e6c8", "#d97b5e", "#9cbdd6", "#efc05f", "#e6b0a8", "#c6cd94"]
TRIM = ["#d06a52", "#6fae9f", "#c48a55", "#7fa0c4", "#e0ad5c"]


def back_at(x: float) -> float:
    return next(y for a, b, y in STRETCH if a <= x <= b)


def paint(props: list[dict]) -> None:
    """Each building (about three bays) its own plaster; shutters and shop fronts a darker colour of their own."""
    for p in props:
        name = p["model"]
        if "kw_" not in name or any(k in name for k in ("junk", "clutter", "decal", "window_fill", "laundry", "ac_unit", "sign_")):
            continue
        house = int((p["at"][0] + 400) // 10.8)
        colours = TRIM if any(k in name for k in ("rolling_door", "storefront", "trim", "awning")) else PLASTER
        p["tint"] = colours[(house * 7 + (house // 3)) % len(colours)]


SIGNS = [("大牌檔", "#7c1d16", "#f7dc93"), ("金记茶餐厅", "#0f4f47", "#f3e3b5"), ("永昌药行", "#f0dfb4", "#8a1d14"), ("跌打", "#8a1d14", "#f7dc93"),
         ("牙科", "#e9e4d2", "#1f4e79"), ("鱼蛋粉面", "#c94f1d", "#fff2cf"), ("福生裁缝", "#23395b", "#f0dfb4"), ("凉茶", "#1c5c3a", "#f7e6b0"),
         ("麻雀", "#5a1f4a", "#f7dc93"), ("当", "#1d1a18", "#d9402c"), ("烧腊", "#a31f14", "#ffe08a"), ("理发", "#e9e4d2", "#a31f14"),
         ("猪肉荣", "#8a1d14", "#ffffff"), ("修伞", "#1b2a33", "#e9d9a8"), ("冰室", "#2f7f86", "#fff6dc"), ("五金", "#2b2f38", "#e7b13f")]


def living() -> list[dict]:
    rows: list[dict] = []
    n = 0
    for a, b, y in STRETCH:  # boards hung out from the fronts, turned a little to whoever comes up the street
        x = a + 3
        while x < b - 2:
            text, bg, ink = SIGNS[n % len(SIGNS)]
            tall = n % 3 != 1
            h = min(2.9, 0.78 * len(text)) if tall else 0.85
            w = 0.85 if tall else min(3.2, 0.8 * len(text))
            rows.append({"kind": "sign", "at": [round(x, 2), round(y - 1.15, 2), round(rnd.uniform(4.6, 6.4) if tall else rnd.uniform(3.9, 4.5), 2)], "text": text,
                         "size": [w, h], "bg": bg, "ink": ink, "yaw": rnd.choice([-24, -16, 14, 22])})
            n += 1
            x += rnd.uniform(4.2, 7.0)
    for a, b, y in STRETCH:  # washing between the windows, a storey and two up
        x = a + 1
        while x < b - 5:
            z = rnd.choice([5.6, 7.2, 8.4])
            rows.append({"kind": "washing", "at": [round(x, 2), round(y - 0.75, 2), z], "to": [round(x + rnd.uniform(3.4, 5), 2), round(y - 0.75, 2), z + rnd.uniform(-0.2, 0.2)], "n": rnd.randint(4, 6)})
            x += rnd.uniform(6, 10)
    for x0, x1, y, z in ((4, 26, 3.6, 5.4), (34, 58, 3.6, 5.4), (64, 88, 4.6, 5.6), (88, 112, 4.6, 5.6), (156, 176, 5.6, 5.6), (176, 197, 5.6, 5.6), (200, 219, 5.6, 5.8), (219, 237, 5.6, 5.8)):
        rows.append({"kind": "lanterns", "at": [x0, y, z], "to": [x1, y, z], "n": 9, "sag": 0.7})
    for x, y, k in ((12, -2.6, 8), (47, 1.4, 9), (70, -1.5, 9), (118, -0.5, 6), (158, 3.0, 10), (194, -2.0, 8), (201, 2.0, 8)):
        rows.append({"kind": "pigeons", "at": [x, y], "n": k})
    for i, x in enumerate(range(8, 236, 17)):
        rows.append({"kind": "fan", "at": [x + 0.5, round(back_at(x) - 0.32, 2), 3.5 + (i % 2) * 3.0]})
    for x in (23, 60.5, 112.5, 134, 178, 203, 236):
        rows.append({"kind": "crackers", "at": [x, round(back_at(x) - 1.9 if x < 62 or 114 < x < 152 else 4.4, 2), 3.0], "n": 28})
    return rows


# who is about: (models, what they do). A hundred and some souls from thirty-five models, no twin near his twin
MEN = ["casual27_m", "casual28_m", "casual29_m", "casual23_m", "casual24_m", "casual25_m", "casual26_m", "casual22_m", "casual16_m", "casual08_m", "casual31_m",
       "casual12_m", "business01_m", "business02_m", "man_33", "man_44", "man_66"]
WOMEN = ["granny01", "granny02", "business02_f", "business03_f", "casual02_f", "casual04_f", "casual09_f", "casual18_f", "casual23_f", "casual25_f", "casual26_f", "sportive06_f"]
KIDS = ["child01_m", "child02_m"]


def people() -> list[dict]:
    rows: list[dict] = []
    deck: list[str] = []

    def draw(kid: bool = False) -> str:
        nonlocal deck
        if kid:
            return rnd.choice(KIDS)
        if not deck:
            deck = MEN + WOMEN
            rnd.shuffle(deck)
        return deck.pop()

    def put(x: float, y: float, yaw: float, do: str, back: float, who: str | None = None, **more) -> None:
        rows.append({"who": who or draw(), "at": [round(x, 2), round(y, 2)], "yaw": round(yaw), "do": do, "back": round(back, 2), **more})

    put(4.6, 4.45, -115, "stand", 5.5, "granny01")  # 四婆 at her bun stall, where the story begins
    for a, b, wall in STRETCH[:2]:  # the dai pai dong and the market: at the stalls, in twos, talking
        x = a + 9.5
        while x < b - 2:
            y = wall - rnd.uniform(1.6, 2.2) if wall < 7 else rnd.choice([wall - 1.6, 9.2])
            put(x, y, rnd.uniform(-20, 20), "talk", wall - 0.7)
            put(x + 1.1, y + rnd.uniform(-0.2, 0.2), 180 + rnd.uniform(-20, 20), "talk", wall - 0.7)
            if rnd.random() < 0.55:
                put(x + rnd.uniform(2.2, 3.2), wall - 1.2, -90 + rnd.uniform(-30, 30), "stand", wall - 0.7)
            x += rnd.uniform(4.0, 5.6)
    for x0, x1, y in ((8, 24, 3.1), (52, 34, 3.4), (44, 60, 2.8), (66, 84, 6.6), (110, 90, 7.4), (76, 96, 5.8), (120, 132, 2.9), (150, 138, 2.7), (160, 178, 7.2)):  # on their way
        put(x0, y, 0, "walk", back_at(max(min(x0, x1), -5)) - 0.8, path=[[x0, y], [x1, y]])
    for x in (15, 16.1, 17):  # children after the pigeons
        put(x, 3.3 + rnd.uniform(-0.3, 0.3), rnd.uniform(-160, -20), "stand", 5.4, draw(True))
    for x in range(118, 150, 5):  # the lanes: a door here, a door there
        put(x + rnd.uniform(-1, 1), 3.55, -90 + rnd.uniform(-40, 40), rnd.choice(["stand", "talk"]), 3.75)
    for x in range(156, 196, 4):  # neighbours along the school's back wall, come to see
        put(x + rnd.uniform(-0.8, 0.8), rnd.uniform(8.9, 9.6), -90 + rnd.uniform(-25, 25), "watch", 10.6)
    for i in range(34):  # the pit's crowd: two ranks round the back, shoulder to shoulder
        x = 200.5 + (i % 17) * 2.15 + (i // 17) * 1.0
        put(x + rnd.uniform(-0.3, 0.3), 9.5 + (i // 17) * 0.95 + rnd.uniform(-0.15, 0.15), -90 + rnd.uniform(-20, 20), "watch", 11.0, draw(i % 11 == 5))
    return rows


def light() -> dict:
    """Roofs across the near side, out of the picture, with gaps: pools of sun along the street, a beam in each."""
    shade, beams = [], []
    x = -16.0
    while x < 238:
        w = rnd.uniform(5.0, 7.5)
        shade.append([round(x, 1), -13.5, 7.6, round(x + w, 1), -8.6, 12.5])
        gap = rnd.uniform(8.0, 12.0)
        beams.append([round(x + w + gap / 2 + 9.5, 1), rnd.uniform(-1.2, 1.6), round(gap * 0.42, 1), round(rnd.uniform(0.7, 1.15), 2)])
        x += w + gap
    return {"shade": shade, "shafts": beams}


def _n(clip: str, inp: str, damage: float, tier: str, guard: str, on_hit: str, **more) -> dict:
    return {"clip": clip, "input": inp, "kind": "normal", "damage": damage, "tier": tier, "guard": guard, "on_hit": on_hit, **more}


def _s(clip: str, inp: str, damage: float, tier: str, guard: str, on_hit: str, name: str, **more) -> dict:
    return {"clip": clip, "input": inp, "kind": "special", "damage": damage, "tier": tier, "guard": guard, "on_hit": on_hit, "chip": 0.2, "name": name, **more}


def _throw(damage: float) -> dict:
    return {"clip": "throw", "input": "LP+LK", "kind": "throw", "damage": damage, "tier": "medium", "guard": "unblockable", "on_hit": "knockdown"}


CHAIN = ["normal"]
MOVESETS = {
    "sb_runner": {"jab": _n("jab", "LP", 22, "light", "high", "stun", cancel=CHAIN), "low_kick": _n("low_kick", "LK", 26, "light", "low", "stun"),
                  "slide": _s("slide", "[4]6K", 60, "medium", "low", "knockdown", "Gutter Slide 铲地", travel=2.6),
                  "fly": _s("fly", "236K", 64, "medium", "overhead", "stun", "Flying Sandal 飞拖鞋", travel=1.8), "throw": _throw(60)},
    "sb_boxer": {"jab": _n("jab", "LP", 26, "light", "high", "stun", cancel=CHAIN), "cross": _n("cross", "HP", 58, "medium", "high", "stun", cancel=CHAIN),
                 "hook": _n("hook", "LK", 48, "medium", "mid", "stun", cancel=CHAIN), "upper": _n("upper", "2HP", 78, "heavy", "mid", "launch"),
                 "dash_punch": _s("dash_punch", "[4]6P", 80, "heavy", "high", "knockdown", "Straight Through 直冲拳", travel=2.8), "throw": _throw(80)},
    "sb_masked": {"elbow": _n("elbow", "LP", 40, "medium", "high", "stun"), "knee": _n("knee", "LK", 46, "medium", "mid", "stun"),
                  "overhand": _n("overhand", "HP", 82, "heavy", "overhead", "stun"), "pound": _n("pound", "2HP", 100, "heavy", "overhead", "knockdown"),
                  "shoulder": _s("shoulder", "[4]6P", 95, "heavy", "mid", "knockdown", "Shutter Breaker 撞闸", travel=3.0), "throw": _throw(120)},
    "sb_sport": {"jab": _n("jab", "LP", 24, "light", "high", "stun", cancel=CHAIN), "turn_kick": _n("turn_kick", "HK", 70, "medium", "high", "spin"),
                 "back_kick": _n("back_kick", "LK", 56, "medium", "mid", "stun", push=1.3), "sweep": _n("sweep", "2HK", 66, "medium", "low", "knockdown"),
                 "handspin": _s("handspin", "214K", 84, "heavy", "high", "knockdown", "Handstand Wheel 倒立风车", travel=1.6), "throw": _throw(80)},
    "sb_fem": {"snap": _n("snap", "LK", 34, "light", "mid", "stun", cancel=CHAIN), "high": _n("high", "HK", 74, "medium", "high", "spin"),
               "axe": _n("axe", "HP", 80, "heavy", "overhead", "stun"), "sweep": _n("sweep", "2HK", 64, "medium", "low", "knockdown"),
               "flip": _s("flip", "623K", 82, "heavy", "mid", "launch", "Moon Over Roofs 翻月", rise=0.5), "whirl": _s("whirl", "214K", 86, "heavy", "high", "knockdown", "Red Parasol 红伞旋", travel=1.6),
               "throw": _throw(80)},
    "sb_suit": {"backfist": _n("backfist", "LP", 34, "light", "high", "stun", cancel=CHAIN), "reach": _n("reach", "LK", 48, "medium", "mid", "stun", cancel=CHAIN),
                "low_kick": _n("low_kick", "2LK", 34, "light", "low", "stun", cancel=CHAIN), "lunge": _n("lunge", "HP", 88, "heavy", "high", "stun", push=1.3),
                "palms": _s("palms", "236P", 105, "heavy", "mid", "knockdown", "Closing the Books 封账掌", travel=0.9), "throw": _throw(110)},
    "sb_butcher": {"backhand": _n("backhand", "LP", 70, "medium", "high", "stun"), "swing": _n("swing", "HP", 110, "heavy", "high", "knockdown", push=1.6),
                   "chop": _n("chop", "HK", 120, "heavy", "overhead", "stun"), "quake": _s("quake", "2HP", 130, "heavy", "low", "knockdown", "Chopping Block 剁案"),
                   "charge": _s("charge", "[4]6P", 115, "heavy", "mid", "knockdown", "Side of Beef 半边牛", travel=3.2), "throw": _throw(150)},
}


def _foe(char: str, name: str, moves: str, hp: int, walk: float, run: float, stun: int, skill: float, aggro: float, **more) -> dict:
    return {"char": char, "name": name, "hp": hp, "walk": walk, "run": run, "stun": stun, "moves": moves, "ai": {"skill": skill, "aggro": aggro}, "palette": "plain", **more}


FOES = {
    "runner_a": _foe("brawler_sb_runner_teal", "飞仔明", "sb_runner", 95, 2.6, 5.6, 28, 0.12, 0.8),
    "runner_b": _foe("brawler_sb_runner_red", "飞仔红", "sb_runner", 100, 2.6, 5.4, 28, 0.12, 0.75),
    "boxer_a": _foe("brawler_sb_boxer_mustard", "收数的阿豹", "sb_boxer", 230, 2.3, 4.8, 55, 0.28, 0.62),
    "boxer_b": _foe("brawler_sb_boxer_green", "陪练佬", "sb_boxer", 190, 2.3, 4.8, 50, 0.24, 0.58),
    "masked": _foe("brawler_sb_masked_black", "蒙面虎", "sb_masked", 290, 1.9, 4.4, 80, 0.26, 0.6),
    "sport_a": _foe("brawler_sb_sport_green", "风车辉", "sb_sport", 190, 2.4, 5.2, 50, 0.28, 0.62),
    "sport_b": _foe("brawler_sb_sport_orange", "风车仔", "sb_sport", 175, 2.4, 5.2, 48, 0.25, 0.62),
    "fem_a": _foe("brawler_sb_fem_crimson", "红伞妹", "sb_fem", 190, 2.6, 5.4, 50, 0.3, 0.62),
    "fem_b": _foe("brawler_sb_fem_violet", "紫霞", "sb_fem", 180, 2.6, 5.4, 48, 0.28, 0.6),
    "suit_a": _foe("brawler_sb_suit_black", "白手套", "sb_suit", 280, 2.2, 4.8, 75, 0.4, 0.52),
    "suit_b": _foe("brawler_sb_suit_wine", "账房六", "sb_suit", 240, 2.2, 4.8, 65, 0.34, 0.54),
    "butcher": _foe("brawler_sb_butcher", "屠夫荣", "sb_butcher", 760, 1.6, 3.6, 200, 0.38, 0.55, boss=True, title="两斤排骨", palette="molten"),
}


def posts(x: float, n: int) -> list[list[float]]:
    return [[round(x + 5 + (i % 3) * 1.7 + (i // 3) * 2.2, 2), round([-2.2, 0.7, 2.6][i % 3] + (i // 3) * 0.7, 2)] for i in range(n)]


def group(name: str, x: float, y: float, who: dict[str, int], r: float = 9, **more) -> dict:
    n = sum(who.values()) + (1 if "boss" in more else 0)
    return {"name": name, "at": [x, y], "r": r, "from": posts(x, n), "enemies": [{"fighter": k, "count": c} for k, c in who.items()], "boon": True, **more}


ENCOUNTERS = [
    group("收数的人", 26, 0, {"boxer_a": 1, "runner_a": 2, "runner_b": 1}),
    group("猪肉荣", 86, 1, {"sport_a": 1, "fem_a": 1}, r=10, boss="butcher"),
    group("堂口", 131, 0, {"suit_a": 1, "suit_b": 1, "masked": 1, "fem_b": 1, "boxer_b": 1}, r=8),
    {"name": "铸铁蛮牛", "at": [172, 1], "r": 10, "from": [[180, 1]], "boss": "bram", "boon": True},
    {"name": "死镰", "at": [206, 1], "r": 9, "from": [[213, 1]], "boss": "kade", "boon": True},
    {"name": "还伞", "at": [227, 1], "r": 10, "from": [[234, 1]], "boss": "tie", "music": "finale"},
]
GAS = [(31.5, 2.6), (93, -2.4), (97.5, 4.6), (138.5, -2.2), (166, 5.2), (184, -3.6), (218, 6.0)]
MUSIC = {"title": ["title_4", "title_1"], "street": ["street_1", "street_4", "street_2"], "fight": ["fight_4", "fight_2", "fight_1"],
         "boss": ["boss_2", "boss_3", "boss_4"], "finale": ["finale_3", "finale_4", "finale_1"]}
NEW_TIE = {"act_old": "old_idle", "act_kneel": "kneel"}
HERO_ACTS = ("act_stand", "act_look", "act_sad", "act_angry")


def hero_moves(sets: dict) -> None:
    """The heroes' new clips need their own numbers: the slide for a sweep, lunges that carry the body in."""
    jin, yan = sets["jin"], sets["yan"]
    jin["hook"].update(travel=0.55, push=1.3)
    jin["roundhouse"].update(travel=0.35)
    jin["low_upper"].update(travel=0.5, strike_r=0.3)
    jin["sweep"].update(clip="slide", travel=1.0)
    jin["crane_rise"].update(strike_r=0.42, travel=0.6)
    jin["gale_wheel"].update(travel=1.5)
    jin["gale_wheel"]["ex"].update(travel=2.2)
    jin["tide_rush"].update(travel=1.6)
    jin["tide_final"].update(travel=1.2)
    yan["sweep"].update(travel=1.0)
    yan["swallow_dive"].update(travel=1.9)
    yan["swallow_dive"]["ex"].update(travel=2.6)
    yan["scissor_wind"].update(travel=1.4, strike_r=0.34)
    yan["scissor_wind"]["ex"].update(travel=2.0)
    yan["cross"].update(travel=0.5, strike_r=0.3)
    yan["crescent"].update(travel=0.35)
    # fists, feet and throws win the fight; rushes, balls and supers only help. She lands fewer blows in a row than he
    # does, so each counts for more (numbers, not factors: this file is read back)
    for moves, sheet in ((jin, JIN_HITS), (yan, YAN_HITS)):
        for k, d in sheet.items():
            moves[k].update(damage=d)
            if "projectile" in moves[k]:
                moves[k]["projectile"]["damage"] = d
    jin["tide_palm"]["projectile"]["by_button"]["HP"]["damage"] = 66


JIN_HITS = {"jab": 44, "hook": 122, "front_kick": 60, "roundhouse": 130, "low_jab": 38, "low_upper": 112, "low_kick": 46, "sweep": 104, "jump_kick": 84, "jump_strike": 80,
            "tide_palm": 58, "crane_rise": 112, "gale_wheel": 88, "tide_rush": 25, "tide_final": 200, "ebb_toss": 185}
YAN_HITS = {"jab": 48, "cross": 118, "side_kick": 68, "crescent": 136, "low_jab": 38, "low_upper": 114, "low_kick": 46, "sweep": 106, "jump_kick": 90,
            "feather_dart": 52, "swallow_dive": 84, "rising_feather": 116, "scissor_wind": 98, "feathers": 42, "feathers_end": 200, "wing_toss": 175}


PACE = 0.9  # the whole fight a tenth slower: every blow can be seen
TOUGHER = 1.55  # the gang's health against the sheet: a fight worth its scene, not over in ten seconds
SOFTER = 0.7  # the gang's blows against the sheet above: many foes at once, the fun is in throwing them about
RECOVER = 0.4  # a share of health back after each fight


def soften(sets: dict, by: float = SOFTER) -> dict:
    return {name: {k: {**m, "damage": round(m["damage"] * by)} for k, m in moves.items()} for name, moves in sets.items()}


def tough(fighters: dict) -> dict:
    return {k: {**f, "hp": round(f["hp"] * (TOUGHER if not f.get("boss") else 1.35)), "stun": round(f["stun"] * 1.3)} for k, f in fighters.items()}


def main() -> None:
    path = Path(sys.argv[1]) / "game.json"
    game = json.loads(path.read_text(encoding="utf-8"))
    arena = side.build()
    for x, y in GAS:
        side.gen("gas_cylinder", x, y, yaw=rnd.uniform(0, 360), scale=0.85)
        side.k.props[-1]["break"] = {"hp": 22, "r": 0.28, "h": 1.0, "color": "#c0392b", "boom": {"r": 2.7, "damage": 170}}
        side.k.props[-1].pop("cast", None)
    # the near row of market stalls stood between the low camera and the fight
    arena["props"][:] = [p for p in arena["props"] if not (p["at"][1] < -5.2 and any(k in p["model"] for k in ("food_cart", "steamers", "wok_burner", "cardboard", "bottle_crate")))]
    # neon tubes say nothing by day, and each one costs several draws
    arena["props"][:] = [p for p in arena["props"] if "kw_sign_neon" not in p["model"]]
    paint(arena["props"])
    doors = [p["at"] for p in arena["props"] if "rolling_door_open" in p["model"] and p["yaw"] == 90]
    pics = ["tea", "herbs", "roast", "umbrella", "hardware", "barber"]
    shops = [{"kind": "shop", "at": [d[0], round(d[1] + 0.3, 2), 0.0], "pic": pics[(i * 5 + i // 6) % 6]} for i, d in enumerate(sorted(doors))]
    carts = [p["at"] for p in arena["props"] if p["model"].endswith("food_cart.glb")]
    arena.update(seen=16, lighting="sunset", wet="puddles", storm=True, crowd=people(), camera={"distance": 8.1, "pitch": 15, "lift": 1.7},
                 alive=living() + [{"kind": "wok", "at": [round(x + 0.1, 2), round(y - 0.1, 2), 1.02]} for x, y, *_ in carts[::2]]
                 + [{"kind": "cat", "at": [round(x + 0.62, 2), round(y - 0.3, 2), 1.03], "scale": 0.62} for x, y, *_ in carts[1::3]] + shops,
                 shops={p.stem: str(p) for p in sorted((DATA / "shops").glob("*.png"))}, **light())
    arena["arms"] = {"spots": [[14, -3.4], [29, 2.6], [40, -3.2], [55, 2.4], [70, -3.4], [84, 5.5], [95, -2.6], [108, 4.0], [124, -2.2], [141, 2.0], [161, -3.4], [178, 5.0], [192, -3.0]],
                     "kinds": ["pole", "bench", "umbrella"], "chance": 0.6}
    level = side.side_level()
    level.update(name="九龙寨城", chapter="第一章", encounters=ENCOUNTERS, scenes=SCENES, recover=RECOVER)
    keep = {k: v for k, v in game["fighters"].items() if k in ("jin", "yan", "bram", "kade", "tie")}
    keep["yan"].update(hp=1450)
    for k, hp in (("bram", 1500), ("kade", 1450)):
        keep[k].update(hp=max(hp, keep[k]["hp"]))
    keep["tie"].update(name="铁叔", title="修伞人", hp=1600, phases=[{"below": 0.5, "hazard": {"every": 165, "warn": 66, "r": 1.4, "damage": 55}}])
    keep["jin"].update(name="金 Jin", title="潮掌")
    keep["yan"].update(name="燕翎 Yan", title="千羽")
    keep["bram"].update(name="布拉姆", title="铸铁蛮牛")
    keep["kade"].update(name="凯德", title="死镰")
    hero_moves(game["movesets"])
    chars = {k: v for k, v in game["chars"].items() if k in {f["char"] for f in keep.values()}}
    game.update(title="Sealbreaker 破印", subtitle="第一章 · 还伞", arena=arena, level=level, fighters={**keep, **tough(FOES)}, pace=PACE,
                movesets={**{k: v for k, v in game["movesets"].items() if k != "thug"}, **soften(MOVESETS)},
                chars={**chars, **{f["char"]: f"kits/web/chars/{f['char']}.json" for f in FOES.values()}},
                music={cue: [str(DATA / "music_sb" / f"{t}.mp3") for t in takes] for cue, takes in MUSIC.items()},
                panels={p.stem: str(p) for p in sorted((DATA / "panels").glob("*.png"))})
    game["sounds"] = {**{k: v for k, v in game.get("sounds", {}).items() if k != "music"}, "ambience": "street_life"}
    path.write_text(json.dumps(game, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(arena['props'])} props, {len(arena['crowd'])} people, {len(arena['alive'])} living things, {len(FOES)} foes")


if __name__ == "__main__":
    main()
