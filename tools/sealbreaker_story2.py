"""SEALBREAKER chapter two, 《点睛》 (Dotting the Eyes): its cutscenes. The girl who tells it is 小满, Uncle Tie's
granddaughter: the Hand of Gold makes her tie the dragon lantern that will carry the stolen seals. By old custom a
dragon lantern lives once its eyes are painted, and its mistress will not let anyone paint them.

Lines as in sealbreaker_story.py.
"""
from __future__ import annotations

from sealbreaker_story import H, VOICES, face, over, shot
from sealbreaker_story import spoken as say_all

MAN = {"who": "narrator", "voice_as": "xiaoman"}
NPC = {"who": "npc"}
LOW = shot("hero", (-1.9, -2.4, 0.75), (1.6, 0.2, 0.95), fov=32)  # over the hero at one on his knees
ANSWER = shot("hero", (1.5, -1.1, 1.5), (0, 0, 1.56), fov=23)

SCENES: dict[str, list[dict]] = {
    "start": [
        {**MAN, "say": "爷爷教过我，收伞的时候，要在伞角上，折一下。", "panel": "c2_lantern", "cue": ["music:title", "memory"]},
        {**MAN, "say": "这样他一看，就知道，伞是我收的。"},
        {**MAN, "say": "他们让我扎灯。我就在每一盏灯上，都折了一个角。", "panel": "c2_workshop"},
        {**MAN, "say": "水往下走。总会有人看见的。"},
        {"who": "narrator", "say": "", "panel": "", "cue": ["now", "music:street"], "title": "点睛|破印 · 第二章", "wait": 4.4,
         "shot": shot("hero", (10, -9.5, 6.5), (6, 6, 1.6), to=(1.5, -6.4, 2.2), look_to=(1.2, 2.0, 1.4), fov=34, sec=5)},
        {**NPC, "as": "洗衣的阿婆", "say": "后生，别往前走了。今天是上元，凤家班收灯。", "voice_as": "granny", "shot": shot("hero", (-1.6, -1.6, 1.6), (2.6, 2.6, 1.3), fov=28), "act": {"hero": "act_stand"}},
        {**H, "say": "这盏灯上，折了一个角。是谁扎的？", "shot": shot("hero", (1.6, -1.9, 1.5), (0, 0, 1.5), fov=25)},
        {**NPC, "as": "洗衣的阿婆", "say": "灯场里那个小姑娘。手巧得很。就是……从来不说话。", "voice_as": "granny", "shot": shot("hero", (-2.4, 1.2, 1.5), (-1.2, 6.6, -0.9), to=(-1.8, 1.7, 1.2), look_to=(-0.9, 6.4, -1.0), fov=30, sec=6)},
    ],
    "meet:0": [
        {"who": "boat_a", "as": "撑船的阿水", "say": "水路旱路，都是凤家班的。看灯，晚上再来。", "voice_as": "boat", "shot": over(6)},
        {**H, "say": "我不看灯。我找扎灯的人。", "shot": ANSWER},
    ],
    "meet:2": [
        {"who": "mask", "as": "鱼行把头", "say": "这条河里捞上来的人，都不记得路了。你呢？", "voice_as": "bram", "shot": face("mask", near=2.2, low=1.3)},
        {**H, "say": "我记得。", "shot": shot("hero", (1.3, -0.9, 1.5), (0, 0, 1.58), fov=22)},
    ],
    "after:2": [
        {**NPC, "as": "鱼行把头", "say": "人在灯场……她扎的那条龙，没有眼睛。", "voice_as": "bram", "shot": LOW},
        {**H, "say": "为什么没有眼睛？", "shot": ANSWER, "act": {"hero": "act_stand"}},
        {**NPC, "as": "鱼行把头", "say": "班主不许点。她说，谁点了，谁就走不了。", "voice_as": "bram", "shot": LOW},
    ],
    "meet:3": [
        {"who": "stilt", "as": "高跷客", "say": "站得高，看得远。大老远，就看见你背着一把破伞。", "voice_as": "bao", "shot": shot("hero", (-1.6, -1.8, 1.0), (4.5, 0, 2.3), fov=30)},
        {**H, "say": "那你看好脚下。", "shot": ANSWER},
    ],
    "after:4": [
        {**NPC, "as": "扎灯的老师傅", "say": "你来晚了。昨天夜里，她就给带上船了。", "voice_as": "wing", "shot": shot("hero", (-1.4, -1.8, 1.7), (1.8, 3.6, 1.2), fov=28), "act": {"hero": "act_look"}},
        {**NPC, "as": "扎灯的老师傅", "say": "桌上就剩这个。我们扎灯，不用这种竹子。", "voice_as": "wing"},
        {**H, "say": "……这是伞骨。", "shot": shot("hero", (1.7, -1.3, 1.25), (0, 0, 1.45), to=(1.35, -1.0, 1.3), fov=25, sec=5), "act": {"hero": "act_sad"}},
        {**MAN, "say": "扎一条龙，要三百六十根竹篾。少一根，它就站不起来。"},
        {**MAN, "say": "我少放了一根。", "shot": shot("hero", (4.0, -6.0, 3.0), (1.0, 6.0, 2.4), to=(2.5, -7.0, 2.2), look_to=(0, 5, 2.4), fov=34, sec=6)},
    ],
    "meet:5": [
        {"who": "pole", "as": "撑篙船夫", "say": "船是连着的。你掉下去，没有人会停下来捞你。", "voice_as": "boat", "shot": over(5.5)},
        {**H, "say": "那就都别停。", "shot": ANSWER},
    ],
    "after:6": [
        {**NPC, "as": "撑船的阿水", "say": "戏台……班主带她去看最后一出戏。看完，就开船。", "voice_as": "boat", "shot": LOW, "act": {"hero": "act_stand"}},
    ],
    "meet:7": [
        {"who": "nuo_red", "as": "傩面 · 开山", "say": "戴上这张脸，就不是自己了。做过什么，都不用记得。", "voice_as": "glove", "shot": face("nuo_red", near=2.2, low=1.3)},
        {**H, "say": "摘下来，你就记得了。", "shot": shot("hero", (1.4, -1.0, 1.5), (0, 0, 1.58), fov=22)},
    ],
    "after:7": [
        {**NPC, "as": "傩面 · 开山", "say": "面具底下……还是我自己啊。", "voice_as": "glove", "shot": LOW, "act": {"hero": "act_stand"}},
    ],
    "meet:8": [
        {**NPC, "as": "台上的鼓手", "say": "锣鼓响！狮子醒！采青喽——！", "voice_as": "wing", "cue": "music:boss", "shot": shot("lion", (-4.6, -4.2, 1.0), (0, 0, 1.2), to=(-3.0, -3.0, 1.5), fov=30, sec=3), "act": {"hero": "act_stand"}},
    ],
    "after:8": [
        {**NPC, "as": "舞狮头的", "say": "班主的男人，二十年前，死在金手会的船上。他们跟她说……是你师父害的。", "voice_as": "bram", "shot": LOW},
        {**H, "say": "她信了？", "shot": ANSWER, "act": {"hero": "act_stand"}},
        {**NPC, "as": "舞狮头的", "say": "一个人，总得信点什么，才过得下去。", "voice_as": "bram", "shot": LOW},
    ],
    "after:9": [
        {**MAN, "say": "天黑了。灯一盏一盏地亮。", "shot": shot("hero", (6, -5.5, 2.6), (2, 8, 1.0), to=(2.0, -6.5, 2.0), look_to=(1.0, 6, 1.6), fov=34, sec=8), "act": {"hero": "act_look"}},
        {**MAN, "say": "我听见了脚步声。不是爷爷的。"},
        {**MAN, "say": "可是那把伞，是爷爷的。"},
    ],
    "meet:10": [
        {"who": "mistress", "as": "", "say": "", "wait": 3.0, "cue": "music:finale", "shot": shot("mistress", (-6.5, -5.5, 1.0), (0, 2.5, 2.6), to=(-3.4, -3.0, 1.4), look_to=(0, 0, 1.5), fov=32, sec=3.6)},
        {"who": "mistress", "as": "凤三娘", "say": "你带着铁老头的伞。", "voice_as": "mistress", "shot": face("mistress", near=2.0, low=1.3, to=1.7, eyes=1.5)},
        {**H, "say": "他让我来，带一个人回家。", "shot": ANSWER},
        {"who": "mistress", "as": "凤三娘", "say": "回家。……我男人也说过，看完灯，就回家。", "voice_as": "mistress", "shot": face("mistress", near=1.6, low=1.5, eyes=1.5)},
        {**H, "say": "害他的，是金手会。你心里知道。", "shot": shot("hero", (1.2, -0.9, 1.5), (0, 0, 1.58), fov=21)},
        {"who": "mistress", "as": "凤三娘", "say": "所以这条龙，不能点眼睛。点了，它就看见，这二十年，我都做了些什么。", "voice_as": "mistress", "shot": shot("mistress", (-2.6, -4.6, 1.2), (0, 3.0, 2.8), to=(-1.8, -3.0, 1.5), look_to=(0, 0, 1.6), fov=30, sec=8)},
        {"who": "mistress", "as": "凤三娘", "say": "来吧。让它听着。", "voice_as": "mistress", "shot": shot("mistress", (-6.5, -4.6, 1.3), (-1.6, 0, 1.3), to=(-5.6, -6.2, 1.5), fov=30, sec=4)},
    ],
    "after:10": [
        {**NPC, "as": "凤三娘", "say": "灯……灭了没有？", "voice_as": "mistress", "cue": "music:title", "shot": shot("hero", (-1.4, -1.7, 1.7), (1.4, 0.2, 0.9), fov=27)},
        {**H, "say": "没有。一盏都没有灭。", "shot": shot("hero", (1.4, -1.1, 1.3), (0, 0, 1.55), fov=23), "act": {"hero": "act_stand"}},
        {**NPC, "as": "小满", "say": "班主。我少放的那根竹篾，在这里。", "voice_as": "xiaoman", "shot": shot("hero", (3.0, -4.5, 1.2), (0.8, 4.0, 1.8), to=(2.2, -5.4, 1.6), fov=32, sec=6)},
        {**NPC, "as": "小满", "say": "点上吧。让它看看，我们。", "voice_as": "xiaoman"},
        {**MAN, "say": "那天晚上，龙睁开了眼睛。", "panel": "c2_eyes"},
        {**MAN, "say": "它看着我们，看了很久。谁也没有怪。"},
        {**MAN, "say": "后来我把那把伞，修好了。", "panel": "c2_boat"},
        {**MAN, "say": "这一回，换我撑着，走在前面。", "wait": 5.0, "title": "第二章 完|下一章 · 出海"},
    ],
}

FALLEN = {"after:2": "mask", "after:6": "boat_a", "after:7": "nuo_red", "after:8": "lion", "after:10": "mistress"}  # who speaks from the knees


def _stage() -> None:
    """As in chapter one: easy before a fight, the loser on his knees after it. One with a weapon in his hands keeps his guard."""
    for key, lines in SCENES.items():
        first = lines[0]
        if key.startswith("meet"):
            who = {"hero" if x["who"] == "jin" else x["who"] for x in lines} - {"narrator", "npc", "nuo_red", "pole", "stilt"}
            first["act"] = {**{w: "act_stand" for w in sorted(who)}, **first.get("act", {})}
        if key in FALLEN:
            first["place"] = {FALLEN[key]: [1.6, 0.2]}
            first["act"] = {FALLEN[key]: "act_kneel", "hero": "act_stand", **first.get("act", {})}


_stage()

VOICES2 = {**VOICES,
           "xiaoman": ("Vivian", "十七岁的女孩，声音轻而干净，说得很慢，像在讲一件藏了很久的事，温柔，有一点点笑意"),
           "mistress": ("Serena", "四十多岁的戏班女班主，嗓音低哑沉稳，见过世面，语速慢，话里有恨，也有累"),
           "boat": ("Dylan", "三十多岁的船夫，嗓门大，粗声粗气，不耐烦")}


def spoken() -> list[dict]:
    return say_all(SCENES, VOICES2)
