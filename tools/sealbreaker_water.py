"""SEALBREAKER chapter two 《点睛》, stretch one 水巷石桥: a Huizhou canal lane just after sunrise. The pieces every stretch
is laid with (hz, town), and this one's houses, banks, boats, wares and people; tools/sealbreaker_two.py puts the chapter
together.

From the camera (south) to the back: the lane (y -3.6..3), the canal (3.2..10.8, 1.1 m down), the far quay and its
white houses (from 13). At x 34 a side canal crosses the lane under an arched bridge. Pieces: tools/water_town_blender.py.
"""
from __future__ import annotations

import random
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent)]
from sealbreaker_street import MEN, WOMEN

rnd = random.Random(41)
END = 76  # x where this stretch gives way to the lantern yard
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


STALLS = (3.2, 20.5, 46.5, 58.5)  # x of the stalls by the water; the walk goes round them
WIDTH = {"shop_a": 8.4, "home_a": 7.0, "balcony": 9.0, "moon_gate": 7.0, "home_b": 9.2, "shop_b": 7.2}


def houses(x0: float, x1: float, front: float = FRONT, behind: bool = True) -> list[tuple[str, float]]:
    """The far bank's row, open here and there on the mist, and two more rows far behind it, only roofs in the haze."""
    row, x, i = [], x0, int(abs(x0)) % 5
    order = ["home_b", "shop_a", "home_a", "balcony", "moon_gate", "", "shop_b", "home_b", "balcony", "moon_gate", "", "shop_a", "home_a", "moon_gate", "", "shop_b"]
    while x < x1:
        n = order[i % len(order)]
        i += 1
        if not n:
            hz("willow_b", x + 2.2, front + 11, yaw=rnd.uniform(0, 360), scale=1.5)  # a lane, a tree at the end of it
            x += 4.4
            continue
        hz(n, x + WIDTH[n] / 2, front)
        row.append((n, x + WIDTH[n] / 2))
        x += WIDTH[n] - 0.02
    for y, scale, step, names in () if not behind else ((37, 1.25, 17.0, ("home_a", "home_b", "home_a")), (60, 1.7, 31.0, ("home_b", "home_a"))):
        x, i = x0 - 18, 0
        while x < x1 + 18:
            hz(names[i % len(names)], x + rnd.uniform(-1.5, 1.5), y + rnd.uniform(-1.5, 1.5), scale=round(scale * rnd.uniform(0.9, 1.12), 2), cast=False)
            x += step
            i += 1
    return row


def banks(x0: float, x1: float, cut: bool = True) -> None:
    x = x0
    while x < x1:
        hz("quay_steps" if int(x) % 28 in (2, 3, 4, 5) else "quay", x + 2, BANK)
        if not cut or not CUT[0] - 3.2 < x + 2 < CUT[1] + 3.2:
            hz("quay", x + 2, NEAR, yaw=180)
        x += 4
    if not cut:
        return
    for y in (-6.0, -10.0, -14.0):  # the side canal's walls, this side of the bridge
        hz("quay", CUT[0], y, yaw=90)
        hz("quay", CUT[1], y, yaw=-90)
    hz("bridge", *BRIDGE["at"])


def water() -> None:
    for x, y, yaw in ((6, 5.6, 4), (21, 8.4, 178), (45.5, 5.9, -5), (56, 8.7, 3), (68, 5.7, 176)):
        hz("boat", x, y, LEVEL_Z, yaw, float=True)
    for i, x in enumerate((-9, 13.5, 28.2, 49.5, 63)):
        hz("willow_a" if i % 2 else "willow_b", x, BANK + 0.75, yaw=rnd.uniform(0, 360), scale=round(rnd.uniform(0.95, 1.2), 2))
    for x in (-3.5, 41.8, 72.5):  # three on this side, where nobody fights under them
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
    for x in (-24, -11, 7, 19, 38, 52, 66):  # the far bank's own clutter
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
    while x < END:  # the far bank: neighbours in twos, and one looking over the water
        put(x, 12.0, 0, "talk", 12.5)
        put(x + 1.0, 12.1, 180, "talk", 12.5)
        put(x + 3.4, 11.5, -90 + rnd.uniform(-20, 20), "watch", 12.5)
        x += rnd.uniform(6.5, 9)
    for x0, x1, y in ((-6, 22, 11.6), (62, 30, 11.8), (44, 74, 11.5)):
        put(x0, y, 0, "walk", 12.4, path=[[x0, y], [x1, y]])
    for x in (4.6, 21.8, 47.8, 59.8):  # at the stalls on this side
        put(x, 2.55, -100, "stand", 2.75)
    return rows


def walk() -> list[dict]:
    """The lane, with a bay out to the water's edge between one stall and the next, and the bridge."""
    rows = [{"rect": [-6, -3.6, 27.6, 1.5]}, {"rect": [26.4, -2.75, 41.6, 2.75]}, {"rect": [40.4, -3.6, END, 1.5]}]
    for a, b in ((-6, 27.6), (40.4, END)):
        edges = [a, *(e for s in STALLS if a < s < b for e in (s - 2.6, s + 1.7)), b]
        rows += [{"rect": [round(p, 2), -3.6, round(q, 2), 3.0]} for p, q in zip(edges[::2], edges[1::2])]
    return rows
