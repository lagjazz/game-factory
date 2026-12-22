"""SEALBREAKER chapter two 《点睛》: five stretches from sunrise to lamplight -> PROJECT/game.json.

usage: python tools/sealbreaker_two.py CHAPTER_ONE_DIR PROJECT_DIR      (heroes, gang and music come from chapter one)

    x -6..76     水巷石桥  the canal lane and its bridge (tools/sealbreaker_water.py)
    x 76..142    晒灯场    the lantern makers' yard: racks of paper fish, stilt walkers
    x 142..226   乌篷船队  a bridge of boats, water on both sides, polemen
    x 226..296   祠堂戏台  the ancestral hall's stage, masks and the lion
    x 296..372   龙灯广场  the square by the river at dusk, the dragon and its mistress
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent)]
import sealbreaker_water as w  # noqa: E402
from sealbreaker_street import FOES, MEN, MOVESETS, PACE, WOMEN, _n, _s, _throw, soften, tough  # noqa: E402
from sealbreaker_story2 import SCENES  # noqa: E402
from sealbreaker_water import hz, props, rnd, town  # noqa: E402

DATA = Path("/mnt/ai/game-factory-data/arpg")
Z = w.LEVEL_Z
END = 372
YARD, BOATS, HALL, SQUARE = 76, 142, 226, 296
DECK = (148, 224)
RIVER = (5.2, 17.0)  # y of the last stretch's river


def lt(name: str, x: float, y: float, z: float = 0, yaw: float = 0, merge: bool = True, **more) -> None:
    kind = "buildings" if merge else "props"
    props.append({"model": f"lib:{kind}/lt_{name}.glb", "at": [round(x, 2), round(y, 2), z], "yaw": round(yaw, 1), **({"merge": True} if merge else {}), **more})


def smash(name: str, x: float, y: float, r: float, h: float, hp: int, colour: str, drop: str | None = None, scale: float = 1.0) -> None:
    town(name, x, y, scale=scale, **{"break": {"hp": hp, "r": r, "h": h, "color": colour, **({"drop": drop} if drop else {})}})


def clutter(spots: list[tuple[float, float, str, str | None]]) -> None:
    kinds = {"vat": ("vat01", 0.42, 0.75, 34, "#4a2f28"), "bucket": ("bucket01", 0.26, 0.5, 14, "#8a6238"), "carrier": ("carrier", 0.3, 0.8, 18, "#7a3626")}
    for x, y, kind, drop in spots:
        n, r, h, hp, colour = kinds[kind]
        smash(n, x, y, r, h, hp, colour, drop)


class People:
    """Who stands about: no twin near his twin."""

    def __init__(self) -> None:
        self.deck = [p for p in MEN + WOMEN if not p.startswith("business")]
        rnd.shuffle(self.deck)
        self.rows: list[dict] = []

    def put(self, x: float, y: float, yaw: float, do: str, back: float, **more) -> None:
        self.rows.append({"who": self.deck[len(self.rows) % len(self.deck)], "at": [round(x, 2), round(y, 2)], "yaw": round(yaw), "do": do, "back": round(back, 2), **more})


def yard(alive: list[dict], who: People) -> None:
    """Racks of drying fish and lotuses, the makers at their tables, bamboo in heaps."""
    models = [("lt_fish_carp", 0.62), ("lt_fish_jade", 0.6), ("lt_lamp_lotus", 0.46)]
    for i, x in enumerate(range(YARD + 9, BOATS - 4, 7)):
        y = 8.6 + (i % 2) * 1.5
        lt("rack", x, y)
        for z, dy, step, off in ((3.35, 0.0, 1.25, 0.0), (2.35, -0.16, 1.25, 0.6)):
            for k in range(5):
                model, size = models[(i * 2 + k + (z > 3)) % 3]
                alive.append({"kind": "hung", "model": model, "at": [round(x - 2.7 + off + k * step, 2), round(y + dy, 2), z], "size": round(size * rnd.uniform(0.85, 1.12), 2),
                              "yaw": round(90 + rnd.uniform(-35, 35)) if "fish" in model else round(rnd.uniform(-30, 30))})
    for i, x in enumerate((86, 97, 109, 120, 132)):
        town("table", x, 6.5, yaw=0)
        town("chair03_stool", x - 1.5, 6.4, scale=1.3)
        for k, n in enumerate(("teapot", "steamer01", "flowerpot02")):
            town(n, x - 0.7 + 0.6 * k, 6.5, 0.76, scale=0.8)
        who.put(x - 0.5, 7.25, -90 + rnd.uniform(-15, 15), "stand", 7.6)
        who.put(x + 0.7, 7.3, -90 + rnd.uniform(-20, 20), "talk", 7.6)
        lt("bamboo", x + 4.6, 6.1 + (i % 2) * 0.4, yaw=rnd.uniform(-14, 14))
        props.append({"model": "lib:props/lt_lamp_rabbit.glb", "at": [x + 2.6, 6.2, 0], "yaw": rnd.uniform(-50, 50), "cast": False})
    for x0, x1, y in ((84, 100, 5.7), (103, 120, 5.9), (122, 138, 5.7)):
        alive.append({"kind": "lanterns", "at": [x0, y, 5.0], "to": [x1, y, 5.0], "n": 8, "sag": 0.6})
    for x, y in ((90, -1.6), (116, 0.8)):
        alive.append({"kind": "pigeons", "at": [x, y], "n": 8})
    clutter([(84.5, 4.5, "vat", None), (93.5, -3.7, "bucket", None), (102.5, 4.6, "carrier", "bun"), (113, -3.8, "vat", None), (118.6, 4.6, "vat", "bun"), (129, 4.5, "bucket", None), (135.5, -3.6, "carrier", None)])
    x = YARD + 12
    while x < BOATS - 6:
        who.put(x, 11.6, -90 + rnd.uniform(-30, 30), "watch", 12.4)
        x += rnd.uniform(5, 8)


def boats(alive: list[dict], who: People) -> None:
    """Sampans planked over from bank to bank, awninged boats moored along both sides."""
    for i, x in enumerate(range(DECK[0] + 1, DECK[1] - 2, 6)):
        lt("deck_a" if i % 2 else "deck_b", x + 2, 0)
    for i, x in enumerate(range(DECK[0] + 6, DECK[1] - 4, 11)):
        hz("boat", x + rnd.uniform(-1, 1), 6.3 + (i % 2) * 2.6, Z, 176 * (i % 2) + rnd.uniform(-5, 5), float=True)
    for i, x in enumerate((156, 183, 209)):
        hz("boat", x, -6.6 - (i % 2) * 0.8, Z, rnd.uniform(-6, 6), float=True)
    for y in (-14, -10, -6, 6, 10):  # the two landings' walls
        hz("quay", DECK[0] - 1, y, yaw=90)
        hz("quay", DECK[1] + 1, y, yaw=-90)
    x = DECK[0] - 1.0
    while x < DECK[1] + 1:
        hz("quay_steps" if int(x) % 24 < 4 else "quay", x + 2, 12.6)
        x += 4
    for x in range(DECK[0] + 2, DECK[1], 12):
        alive.append({"kind": "lanterns", "at": [x, 3.6, 3.3], "to": [x + 10, 3.6, 3.3], "n": 5, "sag": 0.35})
        for px in (x, x + 10):  # the masts that hold it
            lt("mast", px, 3.65)
    clutter([(158.5, 2.3, "bucket", None), (166, -2.4, "carrier", "bun"), (181, 2.3, "vat", None), (193, -2.3, "bucket", None), (199, 2.3, "carrier", "bun"), (215, -2.3, "vat", None)])
    x = DECK[0] + 2.0
    while x < DECK[1]:  # the far bank looks on
        who.put(x, 13.6, -90 + rnd.uniform(-20, 20), "watch", 14.3)
        who.put(x + 1.1, 13.7, -90 + rnd.uniform(-40, 40), rnd.choice(["talk", "watch"]), 14.3)
        x += rnd.uniform(5, 7.5)


def hall(alive: list[dict], who: People) -> list[list[float]]:
    """The stage and its crowd, red columns, the slatted roof that cuts the sun into bars. Returns the roof's slats."""
    cx = 262
    lt("stage", cx, 9.0)
    for x in (235, 246.5, 277.5, 289):
        lt("column", x, 6.9)
    alive.append({"kind": "sign", "at": [cx, 8.9, 5.0], "text": "百戏台", "size": [3.4, 0.62], "bg": "#15181a", "ink": "#e8c062", "yaw": 0})
    for x, y in ((253.4, 7.6), (270.6, 7.6)):
        props.append({"model": "lib:props/lt_drum.glb", "at": [x, y, 0], "yaw": 0})
    props.append({"model": "lib:props/lt_gong.glb", "at": [255.6, 7.8, 0], "yaw": 12})
    for x0, x1 in ((229, 251), (273, 295)):
        for r, y in enumerate((7.8, 8.8)):
            x = x0 + r * 0.4
            while x < x1:
                who.put(x + rnd.uniform(-0.12, 0.12), y + rnd.uniform(-0.1, 0.1), -90 + rnd.uniform(-22, 22) + (12 if x < cx else -12), "watch", 10.6)
                x += 1.18
        for x in range(int(x0) + 1, int(x1) - 1, 3):
            town("chair03_stool", x, 6.6, yaw=rnd.uniform(-8, 8), scale=1.7)
    for x0, x1 in ((230, 246), (278, 294)):
        alive.append({"kind": "lanterns", "at": [x0, 6.6, 4.7], "to": [x1, 6.6, 4.7], "n": 7, "sag": 0.5})
    for x in (241, 283):
        alive.append({"kind": "crackers", "at": [x, 6.4, 3.4], "n": 28})
    clutter([(233, -3.7, "vat", None), (243, 5.2, "carrier", "bun"), (252, -3.8, "bucket", None), (268, 5.2, "vat", None), (281, -3.7, "carrier", "bun"), (290, 5.1, "vat", None)])
    slats = [[round(HALL + 5 + k * 1.55, 2), -15.0, 8.4, round(HALL + 5.62 + k * 1.55, 2), -4.6, 8.55] for k in range(38)]
    return slats


def square(alive: list[dict], who: People) -> list[dict]:
    """The river at dusk, candles by hundreds, the arch, the town turned out. Returns the lamps."""
    lt("gate", SQUARE + 6, 8.0 - 3.6, yaw=0)
    x = SQUARE + 4.0
    while x < END + 34:
        hz("quay_steps" if int(x) % 20 < 4 else "quay", x + 2, RIVER[1])
        hz("quay", x + 2, RIVER[0], yaw=180)
        x += 4
    for y in (8, 12, 16):
        hz("quay", SQUARE + 4, y, yaw=90)
    for x, y, yaw in ((314, 9.2, 4), (334, 13.6, 177), (352, 8.6, -4), (368, 13, 2)):
        hz("boat", x, y, Z, yaw, float=True)
    for x in (322, 344, 366):
        hz("willow_a", x, RIVER[1] + 0.8, yaw=rnd.uniform(0, 360), scale=1.15)
    lamps = []
    for i, x in enumerate(range(SQUARE + 6, END + 4, 8)):  # paper lamps on the kerb, red strings on poles between
        town("stonelamp", x, 4.75, yaw=0, scale=0.85)
        lamps.append({"at": [x, 4.4, 1.5], "color": "#ffb257", "power": 9})
        if i % 2 == 0:
            alive.append({"kind": "lanterns", "at": [x, 4.9, 3.9], "to": [x + 16, 4.9, 3.9], "n": 9, "sag": 0.55})
    for x in (310, 328, 350, 366):
        alive.append({"kind": "crackers", "at": [x, 4.6, 3.3], "n": 30})
    x = SQUARE + 9.0
    while x < END:
        for y in (17.9, 18.6):
            who.put(x + rnd.uniform(-0.3, 0.3), y, -90 + rnd.uniform(-20, 20), "watch", 19.0)
            x += 0.9
        x += rnd.uniform(1.5, 3)
    clutter([(306, -3.7, "vat", None), (317, 3.6, "carrier", "bun"), (331, -3.8, "vat", None), (340, 3.7, "bucket", "bun"), (357, -3.7, "vat", "bun")])
    return lamps


# ---- who fights ------------------------------------------------------------------------------------------------------

NUO = {**MOVESETS["sb_suit"], "whirl": _s("dual_whirl", "214P", 96, "heavy", "mid", "knockdown", "Twin Moons 双月", travel=1.6, armed=True)}
LION = {"bite": _n("overhand", "HP", 92, "heavy", "overhead", "stun", push=1.4), "paw": _n("elbow", "LP", 54, "medium", "high", "stun"), "stamp": _n("knee", "LK", 58, "medium", "mid", "stun"),
        "shake": _s("pound", "2HP", 120, "heavy", "low", "knockdown", "Thunder on the Drum 擂鼓", strike_r=0.5),
        "pounce": _s("shoulder", "[4]6P", 118, "heavy", "mid", "knockdown", "Over the Plum Poles 跃桩", travel=3.6, strike_r=0.45), "throw": _throw(120)}
MISTRESS = {"snap": _n("snap", "LK", 44, "light", "mid", "stun", cancel=["normal"]), "high": _n("high", "HK", 84, "medium", "high", "spin"), "sweep": _n("sweep", "2HK", 74, "medium", "low", "knockdown"),
            "flurry": _s("spear_flurry", "236P", 112, "heavy", "mid", "knockdown", "Rain on Paper 雨打纸灯", travel=1.6, armed=True),
            "moon": _s("spear_moon", "623P", 118, "heavy", "overhead", "knockdown", "Moon in the River 捞月", travel=1.2, armed=True),
            "reed": _s("spear_sweep", "214P", 98, "heavy", "low", "knockdown", "Reeds Bow 扫芦", travel=1.0, armed=True), "throw": _throw(130)}
CAST = {  # key: (whose sheet, name, what is its own)
    "boat_a": ("boxer_b", "撑船的阿水", {}), "boat_b": ("runner_a", "摇橹仔", {}), "carry": ("sport_b", "挑担的", {}),
    "mask": ("masked", "鱼行把头", {"hp": 640, "stun": 150, "boss": True, "title": "水上的规矩", "palette": "molten"}),
    "stilt": ("runner_b", "高跷客", {"stilts": 0.85, "arm": "pole", "hp": 150, "walk": 1.9, "run": 3.4}),
    "stilt_f": ("fem_b", "高跷娘子", {"stilts": 0.85, "hp": 165, "walk": 2.0, "run": 3.6}),
    "pole": ("boxer_a", "撑篙船夫", {"arm": "bamboo", "hp": 180}),
    "nuo_red": ("suit_a", "傩面 · 开山", {"char": "brawler_sb_nuo", "moves": "sb_nuo", "wear": "mask_red", "arm": "blades", "hp": 215}),
    "nuo_black": ("suit_b", "傩面 · 判官", {"char": "brawler_sb_nuo", "moves": "sb_nuo", "wear": "mask_black", "arm": "blades", "hp": 205}),
    "lion": ("masked", "醒狮", {"moves": "sb_lion", "wear": "lion", "hp": 1050, "stun": 230, "boss": True, "title": "采青", "palette": "molten", "walk": 2.2, "run": 5.0}),
    "mistress": ("fem_a", "凤三娘", {"char": "brawler_sb_mistress", "moves": "sb_mistress", "arm": "spear", "hp": 1650, "stun": 260, "boss": True, "title": "龙灯班主", "palette": "ember",
                                    "ai": {"skill": 0.55, "aggro": 0.62}, "walk": 2.4, "run": 5.4,
                                    "phases": [{"below": 0.75, "hazard": {"kind": "dragon", "every": 520, "warn": 75, "r": 0.95, "damage": 62}},
                                               {"below": 0.4, "hazard": {"kind": "dragon", "every": 330, "warn": 62, "r": 1.05, "damage": 74}}]}),
}


def level() -> dict:
    def group(name: str, x: float, who: dict[str, int], r: float, frm: list | None = None, **more) -> dict:
        n = sum(who.values()) + (1 if "boss" in more else 0)
        spots = frm or [[round(x + 4.5 + (i % 3) * 1.6 + (i // 3) * 2.0, 2), [-1.8, 0.6, 2.0][i % 3]] for i in range(n)]
        return {"name": name, "at": [x, 0], "r": r, "from": spots, "enemies": [{"fighter": k, "count": c} for k, c in who.items()], "boon": more.get("boon", True), **more}

    return {
        "name": "点睛", "chapter": "第二章", "start": [0, 0], "route": [[-2, 0], [END - 4, 0]], "margin": 40, "recover": 0.3, "scenes": SCENES, "voices": str(DATA / "voice_c2"),
        "walk": [*w.walk(), {"rect": [w.END - 1.2, -3.8, DECK[0] + 0.6, 5.0]}, {"rect": [DECK[0] - 0.6, -2.95, DECK[1] + 0.6, 2.95]}, {"rect": [DECK[1] - 0.6, -3.8, END, 5.0]}],
        "bridges": [w.BRIDGE],
        "water": [{"rect": [-60, w.NEAR, YARD + 3, w.BANK], "z": Z}, {"rect": [w.CUT[0], -30, w.CUT[1], w.NEAR], "z": Z},
                  {"rect": [DECK[0] - 1, -44, DECK[1] + 1, 12.6], "z": Z}, {"rect": [SQUARE + 4, RIVER[0], END + 60, RIVER[1]], "z": Z}],
        "encounters": [
            group("撑船的", 12, {"boat_a": 1, "boat_b": 2}, 8),
            group("拦桥", 32, {"boat_a": 1, "carry": 2, "boat_b": 1}, 7, [[34, 0.4], [35.8, -1.4], [36.4, 1.6], [38.4, 0]]),
            group("鱼行的人", 58, {"boat_a": 1, "carry": 1, "boat_b": 1}, 9, boss="mask"),
            group("高跷会", 98, {"stilt": 2, "boat_b": 1}, 9),
            group("踩街", 124, {"stilt_f": 1, "stilt": 1, "carry": 1, "boat_b": 1}, 9),
            group("船帮", 166, {"pole": 2, "boat_b": 1}, 8, [[171, -1.2], [172.5, 1.3], [174.5, 0]]),
            group("连环船", 204, {"pole": 2, "boat_a": 1, "carry": 1}, 8, [[209, 1.2], [210.5, -1.4], [212, 0.4], [214, -0.6]]),
            group("傩戏", 244, {"nuo_red": 1, "nuo_black": 2}, 9),
            group("醒狮", 272, {"boat_b": 2}, 9, [[277, 2.6], [277, -2.4], [280, 0.4]], boss="lion"),
            group("守灯人", 318, {"nuo_red": 1, "pole": 1, "stilt_f": 1}, 9),
            {"name": "点睛", "at": [346, 0], "r": 9, "from": [[353, 0.4]], "boss": "mistress", "music": "finale"},
        ],
    }


def main() -> None:
    first, out = Path(sys.argv[1]), Path(sys.argv[2])
    game = json.loads((first / "game.json").read_text(encoding="utf-8"))
    row = w.houses(-34, YARD + 4)
    w.banks(-34, YARD + 2)
    for y in (5.2, 8.8):
        hz("quay", YARD + 3, y, yaw=-90)
    w.water()
    w.wares()
    alive, who = w.living(row), People()
    who.rows += w.people()
    w.houses(YARD + 5, DECK[0] - 1, 13.6)
    w.houses(DECK[0] - 1, DECK[1] + 2, 14.8)
    w.houses(DECK[1] + 2, SQUARE + 2, 18.0)
    w.houses(SQUARE + 2, END + 34, 19.6)
    yard(alive, who)
    boats(alive, who)
    slats = hall(alive, who)
    lamps = square(alive, who)
    arena = {"style": "street", "lighting": "mist", "floor": "concrete_floor_worn_001", "bounds": [10, 8], "yard": [12, 12], "wet": "flagstones", "rain": 0,
             "camera": {"distance": 8.8, "pitch": 14.5, "lift": 2.2}, "props": props, "lights": lamps, "steam": [[round(x - 0.3, 2), 2.3, 0.85] for x in w.STALLS], "alive": alive, "crowd": who.rows,
             "hours": [{"x": -10, "look": "mist"}, {"x": YARD + 10, "look": "forenoon", "over": 30}, {"x": DECK[0] + 6, "look": "river", "over": 26}, {"x": HALL + 12, "look": "amber", "over": 30}, {"x": SQUARE + 16, "look": "dusk", "over": 34}],
             "arms": {"spots": [[7.5, 1.9], [15.5, -2.6], [24.0, 1.7], [31.5, -1.9], [36.8, 1.8], [44.2, -2.4], [50.5, 1.8], [56.0, -2.7], [63.5, 1.9], [69.0, -2.4], [88, 3.6], [101, -2.8], [111, 3.8], [127, -2.8], [136, 3.4],
                                [155, -2.0], [177, 1.9], [190, -1.9], [217, 1.8], [232, 3.8], [249, -2.9], [259, 3.9], [279, -2.8], [293, 3.6], [309, -2.8], [326, 3.4], [339, -2.9], [358, 3.3]],
                      "kinds": ["pole", "bamboo", "bench", "umbrella"], "chance": 0.55},
             "river": [{"x": [-22, YARD + 2], "y": [w.NEAR + 0.9, w.BANK - 0.9], "n": 20}, {"x": [DECK[0], DECK[1]], "y": [4.2, 11.8], "n": 12}, {"x": [SQUARE + 5, END + 24], "y": [RIVER[0] + 0.7, RIVER[1] - 0.8], "n": 60}],
             "dragon": {"home": [318, 11.0, 3.7], "from": SQUARE + 14},
             "shade": slats, "seen": 26,
             "shafts": [[x, y, k, s] for x, y, k, s in ((9, 1, 3, .55), (24, -1, 2.6, .45), (45, 1.4, 3.2, .55), (61, 0, 3, .5), (94, 0.5, 3, .35), (118, 1, 3, .35), (239, 0.4, 3, .95), (251, 1.6, 2.4, .85), (263, 0.2, 3.4, 1.05), (275, 1.4, 2.6, .9), (287, 0, 3, .9))]}
    fighters = {k: v for k, v in game["fighters"].items() if k in ("jin", "yan")}
    fighters.update(tough({key: {**FOES[src], "name": name, **own} for key, (src, name, own) in CAST.items()}))
    sheets = {**game["movesets"], **soften({**MOVESETS, "sb_nuo": NUO, "sb_lion": LION, "sb_mistress": MISTRESS}, 0.85)}
    game.update(subtitle="第二章 · 点睛", arena=arena, level=level(), fighters=fighters, movesets={k: v for k, v in sheets.items() if k in {f["moves"] for f in fighters.values()}},
                chars={**{k: v for k, v in game["chars"].items() if k in {f["char"] for f in fighters.values()}}, **{f["char"]: f"kits/web/chars/{f['char']}.json" for k, f in fighters.items() if k in CAST}}, pace=PACE)
    game["panels"] = {p.stem: str(p) for p in sorted((DATA / "panels_c2").glob("*.png"))}
    if music := {cue: [str(p) for p in sorted((DATA / "music_c2").glob(f"c2_{cue}_*.mp3"))] for cue in ("title", "street", "fight", "boss", "finale")}:
        game["music"] = {cue: found or game["music"][cue] for cue, found in music.items()}
    out.mkdir(parents=True, exist_ok=True)
    (out / "game.json").write_text(json.dumps(game, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(props)} props, {len(who.rows)} people, {len(alive)} living things, {len(CAST)} foes")


if __name__ == "__main__":
    main()
