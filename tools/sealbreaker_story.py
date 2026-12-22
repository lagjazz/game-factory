"""SEALBREAKER's cutscenes, both chapters: painted pictures, wide views of the street, and next to no words.

Nobody speaks. An earlier version had sixty voiced lines a chapter and film shots of the heroes' faces; the game's models
have no expression and the voices no truth, and a street brawl does not want speeches. What happened is now shown by
things: a door drawn open from inside with an umbrella left by it, a dead man's shoes set straight, a child's shoes on an
umbrella mender's bench. A caption is a plain fact of a few characters, or there is none.

A line (kits/web/brawler/scenes.js): panel (a picture, "" lets the street back in), say (CAPTION characters at most), wait (seconds),
shot (cinema.js; metres from whom it is on: x east, y north, z up; never nearer to a body than FAR), act, cue, title.
"""
from __future__ import annotations

FAR = 6.0  # metres the camera keeps from any fighter in a scene
CAPTION = 12  # characters


def picture(name: str, say: str = "", wait: float = 4.4, **more) -> dict:
    return {"who": "narrator", "say": say, "panel": name, "wait": wait, **more}


def view(on, frm, look=(0, 0, 1.4), to=None, look_to=None, fov=34, wait=4.4, **more) -> dict:
    shot = {"on": on, "from": list(frm), "look": list(look), "fov": fov, "sec": wait + 0.6}
    if to:
        shot["to"] = list(to)
    if look_to:
        shot["lookTo"] = list(look_to)
    return {"who": "narrator", "say": "", "panel": "", "wait": wait, "shot": shot, **more}


ONE: dict[str, list[dict]] = {  # 《还伞》
    "start": [
        picture("p1_rain", "二十年前", 5.0, cue=["music:title", "memory"]),
        picture("p2_school", wait=4.2),
        picture("p3_night", "昨夜", 4.6),
        view("hero", (9, -9, 7.5), (6, 2, 2.6), to=(2.4, -8.2, 2.6), look_to=(1.2, 0.6, 1.4), cue=["now", "music:street"], title="还伞|破印 · 第一章"),
    ],
    # the master of the school was not taken by force: somebody he knew opened to them, and left his umbrella
    "after:1": [picture("p7_bolt", "门，是从里面开的", 5.0, cue="music:title")],
    "after:3": [picture("p4_shoes", wait=5.0, cue="music:title")],
    # why: they have the child
    "after:4": [picture("p8_stall", wait=5.4, cue="music:title")],
    "meet:5": [view("tie", (-10, -8, 4.2), (0, 0, 1.3), to=(-7.2, -6.0, 2.2), look_to=(-1.0, 0, 1.3), fov=32, wait=4.0, cue="music:finale", act={"tie": "act_stand", "hero": "act_stand"})],
    "after:5": [
        view("hero", (-2.5, -9.5, 5.6), (0.8, 0, 1.0), to=(-1.8, -7.6, 2.6), wait=4.6, cue=["rain", "music:title"], place={"tie": [1.6, 0.2]}, act={"tie": "act_kneel", "hero": "act_stand"}),
        picture("p5_return", wait=5.4),
        picture("p6_boat", wait=5.4, title="第一章 完|下一章 · 点睛"),
    ],
}

TWO: dict[str, list[dict]] = {  # 《点睛》
    "start": [
        picture("c2_workshop", wait=5.0, cue=["music:title", "memory"]),
        # every lantern she makes has one corner folded, the way her grandfather folds an umbrella
        picture("c2_lantern", wait=5.0),
        view("hero", (10, -9.5, 6.5), (6, 6, 1.6), to=(2.4, -8.0, 2.6), look_to=(1.2, 2.0, 1.4), cue=["now", "music:street"], title="点睛|破印 · 第二章"),
    ],
    # night falls: the lanterns, one after another
    "after:9": [view("hero", (7, -8.0, 3.4), (2, 8, 1.0), to=(3.0, -8.4, 2.6), look_to=(1.0, 6, 1.6), wait=6.0)],
    "meet:10": [
        picture("c2_mask", wait=5.2, cue="music:finale"),
        view("mistress", (-8.5, -7.5, 1.6), (0, 2.5, 2.8), to=(-7.0, -6.0, 2.0), look_to=(0, 0, 1.7), fov=32, wait=3.8, act={"hero": "act_stand"}),
    ],
    "after:10": [
        view("hero", (-2.2, -9.0, 4.0), (0.8, 2.0, 1.2), to=(-1.6, -7.6, 2.8), wait=4.2, cue="music:title", place={"mistress": [1.6, 0.2]}, act={"mistress": "act_kneel", "hero": "act_stand"}),
        picture("c2_eyes", wait=6.4),
        picture("c2_boat", wait=6.0, title="第二章 完|下一章 · 出海"),
    ],
}
