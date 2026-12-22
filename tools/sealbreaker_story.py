"""SEALBREAKER chapter one, 《还伞》 (The Umbrella Returned): its cutscenes, as a film's shot list.

The street mends umbrellas and keeps promises. Twenty years ago Uncle Tie held his umbrella over a child nobody came
for. Last night the boxing school's gate was opened from inside. The old voice that tells the story is the man at the
end of the street; nobody says so until he speaks.

A line (kits/web/brawler/scenes.js): who, as, say, by {hero: words}, shot (cinema.js; metres from whom it is on: x east,
y north, z up), act, panel, cue, title. V holds who speaks each part and how, for tools/sealbreaker_voices.py.
"""
from __future__ import annotations

TIE_VO = {"who": "narrator", "voice_as": "tie_vo"}
H = {"who": "jin", "as": "金"}
GRANNY = {"who": "npc", "as": "卖包子的四婆", "voice_as": "granny"}


def shot(on, frm, look=(0, 0, 1.4), to=None, look_to=None, fov=30, sec=5) -> dict:
    s = {"on": on, "from": list(frm), "look": list(look), "fov": fov, "sec": sec}
    if to:
        s["to"] = list(to)
    if look_to:
        s["lookTo"] = list(look_to)
    return s


# over the hero's shoulder at someone x metres east of him, and that one's face
def over(x: float) -> dict:
    return shot("hero", (-1.5, -1.1, 1.75), (x, 0.1, 1.45), fov=26)


def face(key: str, side: int = -1, near: float = 1.9, low: float = 1.5, to: float | None = None, eyes: float = 1.52) -> dict:
    """A close shot of a fighter from in front and a little to one side; side -1: he faces west."""
    return shot(key, (side * near, -near * 0.62, low), (0, 0, eyes), to=(side * (to or near), -(to or near) * 0.55, low) if to else None, fov=25, sec=6)


SCENES: dict[str, list[dict]] = {
    "start": [
        {**TIE_VO, "say": "那年，雨下得很大。", "panel": "p1_rain", "cue": ["music:title", "memory"]},
        {**TIE_VO, "say": "拳馆门口蹲着一个孩子。不哭，也不走。"},
        {**TIE_VO, "say": "我把伞给了他。他问我，什么时候还。", "by": {"yan": "我把伞给了她。她问我，什么时候还。"}},
        {**TIE_VO, "say": "我说——等你长得，比伞还高。"},
        {**TIE_VO, "say": "", "panel": "p2_school", "wait": 3.2},
        {**TIE_VO, "say": "二十年，就这么过去了。"},
        {**TIE_VO, "say": "", "panel": "p3_night", "wait": 3.0},
        {"who": "narrator", "say": "", "panel": "", "cue": ["now", "music:street"], "title": "还伞|破印 · 第一章", "wait": 4.4,
         "shot": shot("hero", (9, -9, 7.5), (6, 2, 2.6), to=(1.5, -6.2, 2.1), look_to=(1.2, 0.6, 1.4), fov=34, sec=5)},
        {**GRANNY, "say": "这么早？……馆里的门，还开着呢。", "shot": shot("hero", (-1.7, -1.5, 1.6), (2.2, 3.4, 1.35), fov=28), "act": {"hero": "act_stand"}},
        {**H, "say": "昨晚的事，您听见了？", "shot": shot("hero", (1.5, -1.9, 1.55), (0, 0, 1.5), fov=25)},
        {**GRANNY, "say": "整条街都听见了。没有人敢点灯。", "shot": shot("hero", (0.2, -0.6, 1.6), (3.0, 4.2, 1.3), fov=22)},
        {**GRANNY, "say": "包子拿着，趁热。你师父……也是这个点来买的。"},
        {**H, "say": "铁叔的伞摊，今天怎么没开？", "shot": shot("hero", (1.7, -1.4, 1.5), (0, 0, 1.5), to=(1.35, -1.1, 1.5), fov=25, sec=5), "act": {"hero": "act_look"}},
        {**GRANNY, "say": "二十年，头一回。", "shot": shot("hero", (-3.5, -4.2, 1.2), (0, 0.6, 1.4), to=(-4.6, -5.6, 1.4), fov=32, sec=5)},
    ],
    "meet:0": [
        {"who": "boxer_a", "as": "收数的阿豹", "say": "拳馆没了，这条街归我们管。规矩很简单——交钱。", "voice_as": "bao", "shot": over(6)},
        {**H, "say": "谁告诉你，拳馆没了？", "shot": shot("hero", (1.7, -1.2, 1.4), (0, 0, 1.55), fov=24)},
        {"who": "boxer_a", "as": "收数的阿豹", "say": "就剩你一个，也算拳馆？", "voice_as": "bao", "shot": face("boxer_a")},
        {**H, "say": "一个，够了。", "shot": shot("hero", (1.3, -0.9, 1.5), (0, 0, 1.6), to=(1.0, -0.7, 1.52), fov=23, sec=3)},
    ],
    "after:0": [
        {"who": "npc", "as": "阿豹", "say": "别打了！我们只管收钱……门，不是我们撞开的！", "voice_as": "bao", "shot": shot("hero", (-1.8, -2.4, 0.7), (1.6, 0.2, 0.9), fov=32)},
        {**H, "say": "那是谁撞的？", "shot": shot("hero", (1.7, -1.3, 1.3), (0, 0, 1.55), fov=25), "act": {"hero": "act_stand"}},
        {"who": "npc", "as": "阿豹", "say": "没有人撞。……门，是从里面开的。", "voice_as": "bao", "shot": shot("hero", (2.4, -2.0, 1.4), (0, 0, 1.5), to=(1.2, -0.9, 1.55), fov=24, sec=5)},
    ],
    "meet:1": [
        {"who": "butcher", "as": "屠夫荣", "say": "你师父每个月来我这儿，买两斤排骨。从来不还价。", "voice_as": "wing", "shot": face("butcher", near=2.6, low=1.3, eyes=1.72)},
        {**H, "say": "荣叔。那你还站在那边。", "shot": over(5), "act": {"hero": "act_stand"}},
        {"who": "butcher", "as": "屠夫荣", "say": "他们知道我三个孩子，在哪间学校念书。", "voice_as": "wing", "shot": face("butcher", near=2.1, low=1.7, to=1.8, eyes=1.78)},
        {"who": "butcher", "as": "屠夫荣", "say": "……对不住了。", "voice_as": "wing"},
    ],
    "after:1": [
        {"who": "npc", "as": "屠夫荣", "say": "打得好……我回去，也好交代了。", "voice_as": "wing", "shot": shot("hero", (-2.0, -2.6, 0.8), (1.4, 0.2, 1.0), fov=32)},
        {"who": "npc", "as": "屠夫荣", "say": "昨晚我收摊，看见开门的人。手里，拿着把伞。", "voice_as": "wing"},
        {**H, "say": "昨晚没有下雨。", "shot": shot("hero", (1.6, -1.2, 1.5), (0, 0, 1.55), to=(1.1, -0.8, 1.55), fov=24, sec=5), "act": {"hero": "act_stand"}},
        {"who": "npc", "as": "屠夫荣", "say": "是啊。没有下雨。", "voice_as": "wing", "shot": shot("hero", (0.5, -4.8, 1.0), (0, 0, 1.5), to=(0.5, -6.5, 1.6), fov=32, sec=5)},
    ],
    "meet:2": [
        {"who": "suit_a", "as": "白手套", "say": "前面是堂口。年轻人，现在回头，还赶得上吃早饭。", "voice_as": "glove", "shot": face("suit_a", near=2.1)},
        {**H, "say": "我吃过了。", "shot": shot("hero", (1.5, -1.0, 1.5), (0, 0, 1.58), fov=23)},
    ],
    "after:2": [
        {**TIE_VO, "say": "伞骨断了，可以接。伞面破了，可以补。", "shot": shot("hero", (3.6, -3.0, 2.6), (0.6, 0.6, 1.5), to=(2.4, -4.0, 1.5), look_to=(0, 0, 1.4), fov=30, sec=8), "act": {"hero": "act_look"}},
        {**TIE_VO, "say": "人要是走错了一步……拿什么补呢。"},
    ],
    "meet:3": [
        {"who": "bram", "as": "布拉姆", "say": "你师父，一拳都没有还。知道为什么吗？", "voice_as": "bram", "shot": face("bram", near=2.3, low=1.1), "act": {"bram": "act_laugh"}},
        {**H, "say": "……", "shot": shot("hero", (1.4, -1.0, 1.5), (0, 0, 1.58), fov=22), "wait": 1.6},
        {"who": "bram", "as": "布拉姆", "say": "因为站在他对面的，是跟他喝了二十年茶的人。", "voice_as": "bram", "shot": face("bram", near=1.7, low=1.6, to=1.4)},
        {**H, "say": "让开。", "shot": shot("hero", (1.2, -0.8, 1.5), (0, 0, 1.6), fov=21)},
    ],
    "after:3": [
        {"who": "npc", "as": "布拉姆", "say": "那老头……封完了印，也不走。他蹲下来，把你师父的鞋，摆正了。", "voice_as": "bram", "panel": "p4_shoes", "cue": "music:title"},
        {"who": "npc", "as": "布拉姆", "say": "摆得，整整齐齐。", "voice_as": "bram"},
        {**H, "say": "", "panel": "", "wait": 2.2, "shot": shot("hero", (1.5, -1.1, 1.45), (0, 0, 1.5), to=(1.0, -0.7, 1.5), fov=22, sec=4), "act": {"hero": "act_sad"}},
    ],
    "meet:4": [
        {"who": "kade", "as": "凯德", "say": "金手会出的价，是你的命。那老头出的价，是放你走。", "voice_as": "kade", "shot": face("kade", near=2.2)},
        {**H, "say": "他拿什么付？", "shot": over(6), "act": {"hero": "act_stand"}},
        {"who": "kade", "as": "凯德", "say": "一把旧伞。他说，是他最值钱的东西。", "voice_as": "kade", "shot": face("kade", near=1.7, to=1.4), "act": {"kade": "act_shrug"}},
        {"who": "kade", "as": "凯德", "say": "可惜，我不用伞。", "voice_as": "kade"},
    ],
    "after:4": [
        {"who": "npc", "as": "凯德", "say": "去吧……他就在后面。等了你，一整夜。", "voice_as": "kade", "shot": shot("hero", (-2.2, -2.2, 0.8), (2.0, 0.3, 1.2), to=(-2.8, -2.0, 1.8), look_to=(6, 0.6, 1.4), fov=30, sec=6)},
    ],
    "meet:5": [
        {"who": "tie", "as": "", "say": "", "wait": 2.8, "cue": "music:finale", "shot": shot("tie", (-7, -5.5, 3.0), (0, 0, 1.1), to=(-3.4, -2.8, 1.3), look_to=(0, 0, 1.2), fov=30, sec=3.5), "act": {"tie": ""}},
        {"who": "tie", "as": "铁叔", "say": "长这么高了。", "voice_as": "tie", "act": {"tie": "act_stand"}, "shot": face("tie", near=1.8, low=1.5, to=1.5)},
        {**H, "say": "……是你开的门。", "shot": shot("hero", (1.4, -1.0, 1.5), (0, 0, 1.58), fov=22), "act": {"hero": "act_stand"}},
        {"who": "tie", "as": "铁叔", "say": "是我。", "voice_as": "tie", "shot": face("tie", near=1.6)},
        {**H, "say": "师父拿你当兄弟！", "shot": shot("hero", (1.1, -0.8, 1.5), (0, 0, 1.6), fov=21), "act": {"hero": "act_angry"}},
        {"who": "tie", "as": "铁叔", "say": "所以，他没有还手。", "voice_as": "tie", "shot": face("tie", near=1.5, to=1.25)},
        {"who": "tie", "as": "铁叔", "say": "他们带走了小满。我跟自己说……不过是，开一扇门。", "voice_as": "tie"},
        {"who": "tie", "as": "铁叔", "say": "来。让我看看，那孩子，比伞高了没有。", "voice_as": "tie", "shot": shot("tie", (-6.5, -4.6, 1.3), (-1.6, 0, 1.3), to=(-5.6, -6.2, 1.5), fov=30, sec=5)},
    ],
    "after:5": [
        {"who": "narrator", "say": "", "wait": 3.0, "cue": ["rain", "music:title"], "act": {"tie": "act_kneel", "hero": "act_stand"},
         "shot": shot("hero", (-1.5, -5.5, 4.2), (0.8, 0, 1.0), to=(-1.2, -4.2, 1.6), fov=30, sec=4)},
        {"who": "npc", "as": "铁叔", "say": "打得好。……腰，终于沉下去了。", "voice_as": "tie", "shot": shot("hero", (-1.3, -1.6, 1.7), (1.3, 0.2, 0.9), fov=27)},
        {**H, "say": "小满在哪里？", "shot": shot("hero", (1.4, -1.1, 1.2), (0, 0, 1.55), fov=23)},
        {"who": "npc", "as": "铁叔", "say": "徽州。上元灯会，金手会的船。……你要去？", "voice_as": "tie", "shot": shot("hero", (-0.9, -1.4, 1.7), (1.4, 0.2, 0.9), fov=25)},
        {**H, "say": "这把伞，还没修好。等我把她带回来——您接着修。", "shot": shot("hero", (1.2, -0.9, 1.35), (0, 0, 1.55), to=(1.0, -0.75, 1.45), fov=22, sec=6)},
        {**TIE_VO, "say": "那天，也下着雨。", "panel": "p5_return"},
        {**TIE_VO, "say": "这一回，是那个孩子，替我撑的伞。"},
        {**TIE_VO, "say": "", "panel": "p6_boat", "wait": 5.0, "title": "第一章 完|下一章 · 上元"},
    ],
}

FALLEN = {"after:0": "boxer_a", "after:1": "butcher", "after:3": "bram", "after:4": "kade", "after:5": "tie"}  # who speaks from his knees


def _stage() -> None:
    """Nobody talks with his guard up: before a fight the ones who speak stand easy; after it the loser is on his knees
    in front of the hero, where the shots look for him."""
    for key, lines in SCENES.items():
        first = lines[0]
        if key.startswith("meet"):
            who = {"hero" if x["who"] == "jin" else x["who"] for x in lines} - {"narrator", "npc"}
            first["act"] = {**{w: "act_stand" for w in sorted(who)}, **first.get("act", {})}
        if key in FALLEN:
            first["place"] = {FALLEN[key]: [1.6, 0.2]}
            first["act"] = {FALLEN[key]: "act_kneel", "hero": "act_stand", **first.get("act", {})}


_stage()

# who speaks each part (Qwen3-TTS preset speakers) and how. The hero's lines are made once per hero.
VOICES: dict[str, tuple[str, str]] = {
    "tie_vo": ("Uncle_Fu", "一位七十岁老人在回忆往事，声音低沉沙哑，语速很慢，平静里带着悔意，像在自言自语"),
    "tie": ("Uncle_Fu", "七十岁老人，声音低沉沙哑，语速慢，克制，心里有愧，但很温和"),
    "granny": ("Serena", "六十多岁的市井老婆婆，声音略哑，压低声音说话，心疼又害怕，语速慢"),
    "bao": ("Dylan", "街头混混，二十多岁，吊儿郎当，嚣张"),
    "wing": ("Uncle_Fu", "四十多岁的壮汉屠夫，嗓音粗、中气足，直来直去，疲惫，内疚"),
    "glove": ("Aiden", "斯文的帮派管事，声音冷静，礼貌但有威胁"),
    "bram": ("Ryan", "身材巨大的打手，声音粗重低沉，带着嘲弄"),
    "kade": ("Aiden", "冷漠的杀手，声音很低，懒洋洋的，不带感情"),
    "jin": ("Dylan", "二十多岁的年轻武者，声音沉稳克制，话不多，压着怒气"),
    "yan": ("Vivian", "二十多岁的女武者，声音清冷坚定，话不多，压着怒气"),
}
HEROES = ("jin", "yan")


def spoken(scenes: dict = SCENES, voices: dict = VOICES) -> list[dict]:
    """Every line to be voiced: {file, speaker, how, text}."""
    rows = []
    for key, lines in scenes.items():
        for i, line in enumerate(lines):
            text = line.get("say", "")
            if not text or not text.strip("…"):
                continue
            stem = f"{key.replace(':', '_')}_{i:02d}"
            if line["who"] == "jin":
                for hero in HEROES:
                    rows.append({"file": f"{stem}_{hero}", "speaker": voices[hero][0], "how": voices[hero][1], "text": line.get("by", {}).get(hero, text)})
                continue
            who = voices[line["voice_as"]]
            rows.append({"file": stem, "speaker": who[0], "how": who[1], "text": text})
            for hero, words in line.get("by", {}).items():
                rows.append({"file": f"{stem}_{hero}", "speaker": who[0], "how": who[1], "text": words})
    return rows
