"""SEALBREAKER chapter two 《点睛》, stretch one 水巷石桥: a Huizhou canal lane just after sunrise -> PROJECT/game.json.

usage: python tools/sealbreaker_water.py CHAPTER_ONE_DIR PROJECT_DIR      (heroes, gang and music come from chapter one)

From the camera (south) to the back: the lane (y -3.6..3), the canal (3.2..10.8, 1.1 m down), the far quay and its
white houses (from 13). At x 34 a side canal crosses the lane under an arched bridge. Pieces: tools/water_town_blender.py.
"""
from __future__ import annotations

import json
import random
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent)]
from sealbreaker_street import FOES, MEN, MOVESETS, PACE, RECOVER, WOMEN, soften, tough

rnd = random.Random(41)
END = 76
NEAR, BANK, FRONT = 3.2, 10.8, 13.0  # y of the near edge, the far edge, the house fronts
LEVEL_Z = -1.1
BRIDGE = {"at": [34, 0], "half": 6.5, "width": 6.2, "rise": 1.8}
CUT = (30.2, 37.8)  # the side canal under it
props: list[dict] = []


def hz(name: str, x: float, y: float, z: float = 0, yaw: float = 0, **more) -> None:
    kind = "props" if name in ("boat", "willow_a", "willow_b") else "buildings"
    props.append({"model": f"lib:{kind}/hz_{name}.glb", "at": [round(x, 2), round(y, 2), z], "yaw": round(yaw, 1), **({} if name == "boat" else {"merge": True}), **more})


SMALL = ("teapot", "steamer01", "steamer02", "bucket01", "bucket02", "chair03_stool", "firewood02")  # shadows nobody would miss


def town(name: str, x: float, y: float, z: float = 0, yaw: float | None = None, scale: float = 1.0, **more) -> None:
    props.append({"model": f"lib:props/town_{name}.glb", "at": [round(x, 2), round(y, 2), round(z, 2)],
                  "yaw": round(rnd.uniform(0, 360) if yaw is None else yaw, 1), "scale": scale, **({"cast": False} if name in SMALL or y > BANK else {}), **more})


GAPS: list[float] = []  # x of the openings in the far row
STALLS = (3.2, 20.5, 46.5, 58.5)  # x of the stalls by the water; the walk goes round them
WIDTH = {"shop_a": 8.4, "home_a": 7.0, "balcony": 9.0, "moon_gate": 7.0, "home_b": 9.2, "shop_b": 7.2}


def houses() -> list[tuple[str, float]]:
    """The far bank's row, open here and there on the mist, and two more rows far behind it, only roofs in the haze."""
    row, x, i = [], -34.0, 0
    order = ["home_b", "shop_a", "home_a", "balcony", "moon_gate", "", "shop_b", "home_b", "balcony", "moon_gate", "", "shop_a", "home_a", "moon_gate", "", "shop_b"]
    while x < END + 34:
        n = order[i % len(order)]
        i += 1
        if not n:
            GAPS.append(x + 2.2)
            x += 4.4
            continue
        hz(n, x + WIDTH[n] / 2, FRONT)
        row.append((n, x + WIDTH[n] / 2))
        x += WIDTH[n] - 0.02
    for y, scale, step, names in ((37, 1.25, 17.0, ("home_a", "home_b", "home_a")), (60, 1.7, 31.0, ("home_b", "home_a"))):
        x, i = -52.0, 0
        while x < END + 52:
            hz(names[i % len(names)], x + rnd.uniform(-1.5, 1.5), y + rnd.uniform(-1.5, 1.5), scale=round(scale * rnd.uniform(0.9, 1.12), 2), cast=False)
            x += step
            i += 1
    return row


def banks() -> None:
    x = -34.0
    while x < END + 34:
        hz("quay_steps" if int(x) % 28 in (2, 3, 4, 5) else "quay", x + 2, BANK)
        if not CUT[0] - 3.2 < x + 2 < CUT[1] + 3.2:
            hz("quay", x + 2, NEAR, yaw=180)
        x += 4
    for y in (-6.0, -10.0, -14.0):  # the side canal's walls, this side of the bridge
        hz("quay", CUT[0], y, yaw=90)
        hz("quay", CUT[1], y, yaw=-90)
    hz("bridge", *BRIDGE["at"])


def water() -> None:
    for x, y, yaw in ((6, 5.6, 4), (21, 8.4, 178), (45.5, 5.9, -5), (56, 8.7, 3), (68, 5.7, 176)):
        hz("boat", x, y, LEVEL_Z, yaw, float=True)
    for x in GAPS:  # a lane between two houses, a tree at the end of it
        hz("willow_b", x, 24, yaw=rnd.uniform(0, 360), scale=1.5)
    for i, x in enumerate((-9, 13.5, 28.2, 49.5, 63, 79)):
        hz("willow_a" if i % 2 else "willow_b", x, BANK + 0.75, yaw=rnd.uniform(0, 360), scale=round(rnd.uniform(0.95, 1.2), 2))
    for x in (-3.5, 41.8, 73.5):  # three on this side, where nobody fights under them
        hz("willow_a", x, 2.9, yaw=rnd.uniform(0, 360), scale=1.05)


def wares() -> None:
    """What stands along the lane: by the water's edge, clear of the fight, some of it to smash."""
    def smash(name: str, x: float, y: float, r: float, h: float, hp: int, colour: str, drop: str | None = None, scale: float = 1.0) -> None:
        town(name, x, y, scale=scale, **{"break": {"hp": hp, "r": r, "h": h, "color": colour, **({"drop": drop} if drop else {})}})

    for x in STALLS:  # a stall under a paper umbrella
        town("umbrella", x, 2.35, yaw=rnd.uniform(0, 360), scale=0.92)
        town("table", x, 2.3, yaw=0, scale=0.85)
        for k, n in enumerate(("steamer02", "steamer01", "teapot")):
            town(n, x - 0.55 + k * 0.5, 2.3, 0.65)
        town("chair03_stool", x - 1.35, 2.2, yaw=rnd.uniform(-30, 30), scale=1.25)
        town("bucket02", x + 1.3, 2.5)
    for x, y, drop in ((9.5, 2.3, None), (10.3, 2.6, "bun"), (17.0, -3.0, None), (24.2, 2.4, None), (43.6, 2.4, "bun"), (52.8, -3.0, None), (53.7, -3.2, None), (62.0, 2.5, None), (70.0, 2.4, "bun")):
        smash("vat01", x, y, 0.42, 0.75, 34, "#4a2f28", drop)
    for x, y in ((8.4, 2.6), (25.4, 2.6), (51.7, 2.5), (61.0, 2.6), (69.0, 2.7), (16.2, -3.2)):
        smash("bucket01", x, y, 0.26, 0.5, 14, "#8a6238")
    for x, y in ((14.0, 2.5), (55.6, 2.5), (66.2, 2.5)):
        smash("carrier", x, y, 0.3, 0.8, 18, "#7a3626", scale=1.1)
    for x in (27.0, 41.0):
        for y in (-3.05, 3.05):
            town("stonelion", x, y, yaw=180 if x < 34 else 0, scale=0.62)
    for x in STALLS:
        town("stonelamp", x - 2.3, 2.7, yaw=0, scale=0.8)
    for x in (-24, -11, 7, 19, 38, 52, 66, 82):  # the far bank's own clutter
        town("firewood02", x, FRONT - 0.5, yaw=0)
        town("vat01", x + 1.8, FRONT - 0.6, scale=0.8)
        town("chair02", x + 4.4, FRONT - 0.7, yaw=rnd.uniform(-30, 30))


SIGNS = [("茶", "#f0dfb4", "#7c1d16"), ("徽墨", "#1d1a18", "#e9d9a8"), ("豆腐", "#f0e6cc", "#23395b"), ("船行", "#23395b", "#f0dfb4"), ("灯", "#8a1d14", "#f7dc93"), ("酒", "#f0dfb4", "#1d1a18")]


def living(row: list[tuple[str, float]]) -> list[dict]:
    out: list[dict] = []
    for i, (n, x) in enumerate(q for q in row if q[0] in ("shop_a", "shop_b", "balcony")):
        text, bg, ink = SIGNS[i % len(SIGNS)]
        out.append({"kind": "sign", "at": [round(x - 2.4, 2), FRONT - 1.5, 2.6], "text": text, "size": [0.62, 0.72 * max(1.5, len(text))], "bg": bg, "ink": ink, "yaw": rnd.choice([-18, 14])})
        out.append({"kind": "lanterns", "at": [round(x - 3, 2), FRONT - 1.25, 2.95], "to": [round(x + 3, 2), FRONT - 1.25, 2.95], "n": 4, "sag": 0.18})
    for n, x in row:
        if n in ("home_a", "home_b") and rnd.random() < 0.75:
            out.append({"kind": "washing", "at": [round(x - 2.6, 2), FRONT - 0.9, 3.6], "to": [round(x + 1.2, 2), FRONT - 0.9, 3.7], "n": 4})
    for x, y, n in ((11, -1.6, 8), (48, -1.0, 9), (67, 0.6, 7)):
        out.append({"kind": "pigeons", "at": [x, y], "n": n})
    out.append({"kind": "cat", "at": [30.4, 11.6, 0.0], "scale": 0.8})
    return out


def people() -> list[dict]:
    deck = [w for w in MEN + WOMEN if not w.startswith("business")]
    rnd.shuffle(deck)
    rows: list[dict] = []

    def put(x: float, y: float, yaw: float, do: str, back: float, **more) -> None:
        rows.append({"who": deck[len(rows) % len(deck)], "at": [round(x, 2), round(y, 2)], "yaw": round(yaw), "do": do, "back": round(back, 2), **more})

    x = -14.0
    while x < END + 12:  # the far bank: neighbours in twos, and one looking over the water
        put(x, 12.0, 0, "talk", 12.5)
        put(x + 1.0, 12.1, 180, "talk", 12.5)
        put(x + 3.4, 11.5, -90 + rnd.uniform(-20, 20), "watch", 12.5)
        x += rnd.uniform(6.5, 9)
    for x0, x1, y in ((-6, 22, 11.6), (62, 30, 11.8), (44, 78, 11.5)):
        put(x0, y, 0, "walk", 12.4, path=[[x0, y], [x1, y]])
    for x in (4.6, 21.8, 47.8, 59.8):  # at the stalls on this side
        put(x, 2.55, -100, "stand", 2.75)
    return rows


def posts(x: float, n: int) -> list[list[float]]:
    return [[round(x + 4.5 + (i % 3) * 1.6 + (i // 3) * 2.0, 2), [-1.8, 0.6, 2.0][i % 3]] for i in range(n)]


def walk() -> list[dict]:
    """The lane, with a bay out to the water's edge between one stall and the next, and the bridge."""
    rows = [{"rect": [-6, -3.6, 27.6, 1.5]}, {"rect": [26.4, -2.75, 41.6, 2.75]}, {"rect": [40.4, -3.6, END, 1.5]}]
    for a, b in ((-6, 27.6), (40.4, END)):
        edges = [a, *(e for s in STALLS if a < s < b for e in (s - 2.6, s + 1.7)), b]
        rows += [{"rect": [round(p, 2), -3.6, round(q, 2), 3.0]} for p, q in zip(edges[::2], edges[1::2])]
    return rows


def level() -> dict:
    def group(name: str, x: float, who: dict[str, int], r: float, frm: list | None = None, **more) -> dict:
        n = sum(who.values()) + (1 if "boss" in more else 0)
        return {"name": name, "at": [x, 0], "r": r, "from": frm or posts(x, n), "enemies": [{"fighter": k, "count": c} for k, c in who.items()], "boon": "boss" not in more, **more}

    return {
        "name": "水巷石桥", "chapter": "第二章", "start": [0, 0], "route": [[-2, 0], [END - 3, 0]], "margin": 40, "recover": RECOVER,
        "walk": walk(),
        "bridges": [BRIDGE],
        "water": [{"rect": [-60, NEAR, END + 60, BANK], "z": LEVEL_Z}, {"rect": [CUT[0], -30, CUT[1], NEAR], "z": LEVEL_Z}],
        "encounters": [
            group("撑船的", 12, {"boat_a": 1, "boat_b": 2}, 8),
            group("拦桥", 32, {"boat_a": 1, "carry": 2, "boat_b": 1}, 7, [[34, 0.4], [35.8, -1.4], [36.4, 1.6], [38.4, 0]]),
            group("鱼行的人", 58, {"boat_a": 1, "carry": 1, "boat_b": 1}, 9, boss="mask"),
        ],
    }


# the gang's looks and moves from chapter one until the village has its own (stilt walkers, polemen: the next stretches)
CAST = {"boat_a": ("boxer_b", "撑船的阿水"), "boat_b": ("runner_a", "摇橹仔"), "carry": ("sport_b", "挑担的"), "mask": ("masked", "鱼行把头")}


def main() -> None:
    first, out = Path(sys.argv[1]), Path(sys.argv[2])
    game = json.loads((first / "game.json").read_text(encoding="utf-8"))
    row = houses()
    banks()
    water()
    wares()
    arena = {"style": "street", "lighting": "mist", "floor": "concrete_floor_worn_001", "bounds": [10, 8], "yard": [12, 12], "wet": "flagstones", "rain": 0,
             "camera": {"distance": 8.8, "pitch": 14.5, "lift": 2.2}, "props": props, "lights": [], "steam": [[round(x - 0.3, 2), 2.3, 0.85] for x in STALLS], "alive": living(row), "crowd": people(),
             "arms": {"spots": [[7.5, 1.9], [15.5, -2.6], [24.0, 1.7], [31.5, -1.9], [36.8, 1.8], [44.2, -2.4], [50.5, 1.8], [56.0, -2.7], [63.5, 1.9], [69.0, -2.4]],
                      "kinds": ["pole", "bamboo", "bench", "umbrella"], "chance": 0.6},
             "river": {"x": [-22, END + 22], "y": [NEAR + 0.9, BANK - 0.9], "n": 26},
             "shafts": [[x, y, w, s] for x, y, w, s in ((9, 1, 3, .55), (24, -1, 2.6, .45), (45, 1.4, 3.2, .55), (61, 0, 3, .5))]}
    fighters = {k: v for k, v in game["fighters"].items() if k in ("jin", "yan")}
    for key, (src, name) in CAST.items():
        fighters[key] = {**FOES[src], "name": name}
    fighters["mask"].update(hp=640, stun=150, boss=True, title="水上的规矩", palette="molten")
    fighters.update(tough({k: fighters[k] for k in CAST}))
    sets = {f["moves"] for f in fighters.values()}
    movesets = {k: v for k, v in {**game["movesets"], **soften(MOVESETS)}.items() if k in sets}
    chars = {**{k: v for k, v in game["chars"].items() if k in {f["char"] for f in fighters.values()}}, **{f["char"]: f"kits/web/chars/{f['char']}.json" for k, f in fighters.items() if k in CAST}}
    game.update(subtitle="第二章 · 点睛", arena=arena, level=level(), fighters=fighters, movesets=movesets, chars=chars, pace=PACE)
    game.pop("panels", None)
    out.mkdir(parents=True, exist_ok=True)
    (out / "game.json").write_text(json.dumps(game, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(props)} props, {len(arena['crowd'])} people, {len(arena['alive'])} living things")


if __name__ == "__main__":
    main()
