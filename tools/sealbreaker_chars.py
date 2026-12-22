"""The Iron Lotus gang of SEALBREAKER: kits/web/chars/brawler_sb_*.json, one style of fighting per kind of foe.

usage: python tools/sealbreaker_chars.py       (rewrites the specs; bake one with gf web-char)
A foe shares the guard, hurt and fall motions of brawler_thug_b.json and has its own stance, gait and blows.
"""
from __future__ import annotations

import json
from pathlib import Path

CHARS = Path(__file__).resolve().parent.parent / "kits/web/chars"
KB, MT, UP = "lib:anims/fighting_animset_pro/KB_{}.fbx", "lib:anims/ue_martial/{}.fbx", "lib:anims/ue_punch/A_{}.fbx"
MX, FR = "lib:anims/mixamo_fight/{}.fbx", "lib:anims/ue_rpg_fighter/Frank_RPG_Fighter_{}_IP.fbx"
ST = "lib:anims/ue_stylish_fighter/Attacks/Fighter_{}.fbx"
COMMON = ("walk", "walk_back", "crouch", "jump", "dodge", "block", "block_low", "block_hit", "hurt", "hurt_mid", "hurt_heavy", "hurt_left",
          "hurt_right", "hurt_low", "knockdown", "launched", "getup", "dizzy", "death", "win")


def blow(pack: str, name: str, limb: str | None = None, timing=None, **more) -> dict:
    row = {"fbx": pack.format(name), "attack": True, **more}
    if limb:
        row["limb"] = limb
    if timing:
        row["timing"] = timing if isinstance(timing, str) else dict(zip(("startup", "active", "hold", "recovery"), timing))
    return row


# frames at 60 Hz: start-up, the blow, held at full stretch, back. Foes start slower than the hero, so one can see it
QUICK, STEADY, BIG, HUGE = (11, 3, 6, 16), (16, 4, 8, 20), (22, 5, 11, 24), (32, 6, 15, 32)

STYLES: dict[str, dict] = {
    # a street kid: light, hops about, slides in at the ankles
    "runner": {"idle": MX.format("bouncing_fight_idle"), "run": MT.format("Run_Front"),
               "jab": blow(FR, "Combo03_1", "rfist", QUICK), "low_kick": blow(MT, "attacks_Lower_kick1", "rfoot", QUICK),
               "slide": blow(FR, "RunningAtk", "lfoot"), "fly": blow(MX, "flying_kick", "lfoot", flying=True, level=True, trim=[0.28, 0.62]),
               "throw": blow(KB, "m_ElbowRound_R", "relbow")},
    # a boxer: hands only, in twos and threes
    "boxer": {"idle": MX.format("box_idle"), "run": MT.format("Run_Front"),
              "jab": blow(UP, "jab_01", "rfist", QUICK, elbows="down"), "cross": blow(UP, "rightcross", "rfist", STEADY),
              "hook": blow(KB, "m_Hook_LR_combo", None), "upper": blow(UP, "uppercut_01", None, BIG),
              "dash_punch": blow(ST, "DashPunch", "rfist"), "throw": blow(KB, "m_ElbowRound_R", "relbow")},
    # the masked bruiser: elbows, knees and a shoulder charge
    "masked": {"idle": KB.format("Idle_4"), "run": MT.format("Run_Front"),
               "elbow": blow(KB, "m_ElbowRound_L", "lelbow"), "overhand": blow(KB, "m_Overhand_R", "rfist", BIG),
               "knee": blow(KB, "m_KneeRight", "rknee"), "shoulder": blow(KB, "m_Hook_R"),
               "pound": blow(ST, "GroundPound", "lfist", HUGE), "throw": blow(KB, "m_ElbowRound_R", "relbow")},
    # the spinner: handstands and turning kicks
    "sport": {"idle": MT.format("idle02"), "run": MT.format("Run_Front"),
              "jab": blow(KB, "p_MidJab_R", "rfist", QUICK), "turn_kick": blow(FR, "Attack05", "rfoot", STEADY),
              "back_kick": blow(FR, "Combo02_3", "rfoot"), "sweep": blow(KB, "crouch_p_LowKickRound_R", "rfoot"),
              "handspin": blow(FR, "Combo06_1", "lfoot", flying=True), "throw": blow(KB, "m_ElbowRound_R", "relbow")},
    # the high kicker
    "fem": {"idle": MX.format("fighting_idle"), "run": MT.format("Run_Front"),
            "snap": blow(ST, "ComboA_5", "lfoot", QUICK), "axe": blow(KB, "AxeKick", None, BIG),
            "high": blow(KB, "m_RoundhouseKickRight", "rfoot", STEADY), "sweep": blow(KB, "crouch_p_LowKickRound_R", "rfoot"),
            "flip": blow(ST, "BackflipKick", "lfoot", flying=True), "whirl": blow(FR, "Skill04", "lfoot", flying=True),
            "throw": blow(KB, "m_ElbowRound_R", "relbow")},
    # the tong's man in a waistcoat: upright, open hands, one step and a palm
    "suit": {"idle": MT.format("idle01"), "run": MT.format("Run_Front"),
             "backfist": blow(FR, "Combo02_1", "lfist", QUICK), "reach": blow(ST, "ComboA_2", "rfist", STEADY, hands="open"),
             "lunge": blow(FR, "Attack01", "rfist", BIG), "palms": blow(FR, "Skill03", "rfist", BIG, hands="open"),
             "low_kick": blow(MT, "attacks_Lower_kick1", "rfoot", QUICK), "throw": blow(KB, "m_ElbowRound_R", "relbow")},
    # the butcher: slow, huge, and nothing small stops him
    "butcher": {"idle": KB.format("Idle_2"), "run": "lib:anims/mobility_pro_mocap/In-Place/MOB1_M1_Jog_F_IP.fbx",
                "chop": blow(UP, "overhead_r", "rfist", HUGE), "swing": blow(UP, "heavyRight", "rfist", HUGE),
                "backhand": blow(KB, "m_Backswing_R", "rfist", BIG), "quake": blow(ST, "GroundPound", "lfist", HUGE),
                "charge": blow(KB, "m_Hook_R"), "throw": blow(KB, "m_ElbowRound_R", "relbow")},
}
# with something in the hands (kits/web/brawler/arms.js): what lies in the street, a spear, a pair of blades. "armed": how
# far each hand rolls onto the grip, measured on each pack
SP, OS, DU = "lib:anims/ue_rpg_spear/Frank_RPG_Spear_{}.fbx", "lib:anims/ue_oriental_spear/OrientalSpear_Anim_{}.fbx", "lib:anims/ue_rpg_dual/Frank_RPG_Dual_{}.fbx"
FRANK, ORIENT, PAIR = [-85, 0], [-64, 42], [-85, 85]
ARMED = {"arm_idle": {"fbx": OS.format("idle"), "loop": True, "armed": ORIENT}, "arm_walk": {"fbx": SP.format("Walk"), "loop": True, "armed": FRANK},
         "arm_run": {"fbx": SP.format("Equip_Run01"), "loop": True, "armed": FRANK}, "arm_swing": blow(SP, "Attack01", armed=FRANK), "arm_smash": blow(SP, "Attack05", armed=FRANK)}
STYLES["nuo"] = {**STYLES["suit"], "dual_idle": {"fbx": DU.format("Idle"), "loop": True, "armed": PAIR}, "dual_walk": {"fbx": DU.format("Walk"), "loop": True, "armed": PAIR},
                 "dual_run": {"fbx": DU.format("Run01"), "loop": True, "armed": PAIR}, "dual_swing": blow(DU, "Combo01_1_IP", armed=PAIR),
                 "dual_smash": blow(DU, "Combo04_3_IP", None, BIG, armed=PAIR), "dual_whirl": blow(DU, "Skill01_WhirlWind_IP", armed=PAIR)}
STYLES["mistress"] = {**STYLES["fem"], "idle": MX.format("fighting_idle"), "run": "lib:anims/ue_action_female/A_Female_Custom_Run.fbx",
                      "walk": "lib:anims/ue_action_female/A_Female_ThirdPersonWalk.fbx",
                      "spear_flurry": blow(SP, "Skill01", armed=FRANK), "arm_smash": blow(OS, "attack05", armed=ORIENT), "spear_moon": blow(OS, "attack12", armed=ORIENT), "spear_sweep": blow(SP, "Combo03_1", None, BIG, armed=FRANK)}
# thrown over the hero's shoulder: the other half of the pair the heroes' "throw" plays (kits/web/brawler/grapple.js)
THROWN = {"thrown": {"fbx": "lib:anims/iclone_throw/16_shoulder_throw__victim.fbx", "trim": [1.667, 4.067], "turn": -90, "flying": True, "speed": 1.5}}
ACTS = {"act_stand": {"fbx": "lib:anims/mixamo_act/stand.fbx", "loop": True}, "act_kneel": {"fbx": "lib:anims/mixamo_act/kneel.fbx", "loop": True}}  # for scenes
OUTFITS = {"runner": {"teal": 1.68, "red": 1.72}, "boxer": {"mustard": 1.8, "green": 1.8}, "masked": {"black": 1.86},
           "sport": {"green": 1.82, "orange": 1.82}, "fem": {"crimson": 1.7, "violet": 1.7}, "suit": {"black": 1.84, "wine": 1.84},
           "butcher": {"": 2.02}, "nuo": {"": 1.84}, "mistress": {"": 1.76}}
BODY = {"nuo": "lib:chars/sb_suit_black.glb"}  # a style that borrows another's model: its face is behind a mask


def main() -> None:
    base = json.loads((CHARS / "brawler_thug_b.json").read_text(encoding="utf-8"))["clips"]
    for style, outfits in OUTFITS.items():
        for look, height in outfits.items():
            name = f"{style}_{look}".strip("_")
            spec = {"name": f"brawler_sb_{name}", "model": BODY.get(style, f"lib:chars/sb_{name}.glb"), "height": height, "faces": 40000, "hold": "fist",
                    "clips": {**{k: base[k] for k in COMMON}, **({} if style == "butcher" else ARMED), **STYLES[style], **THROWN, **ACTS}}
            (CHARS / f"brawler_sb_{name}.json").write_text(json.dumps(spec, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
