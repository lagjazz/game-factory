"""Unreal Mannequin bone names (UE4 and UE5 "Manny"/"Quinn", also used by many Unity and Fab packs) -> Mixamo names.
Plain Python: Blender imports this too (ue_mixamo_blender.py).

Bones Mixamo has no name for (root, twist and corrective bones, metacarpals, ik_*, UE5's spine_02/spine_04/neck_02)
keep their names: they follow their parents and their skin weights stay as the artist made them.
"""
from __future__ import annotations

import re

_LIMB = {"clavicle": "Shoulder", "upperarm": "Arm", "lowerarm": "ForeArm", "hand": "Hand",
         "thigh": "UpLeg", "calf": "Leg", "foot": "Foot", "ball": "ToeBase"}
_FINGER = {"thumb": "Thumb", "index": "Index", "middle": "Middle", "ring": "Ring", "pinky": "Pinky"}
_SIDE = {"l": "Left", "r": "Right"}
NEEDED = ("pelvis", "spine_01", "head", "upperarm_l", "upperarm_r", "hand_l", "hand_r", "thigh_l", "thigh_r", "foot_l", "foot_r")


class NotUnrealSkeleton(ValueError):
    """The bones are not the Unreal Mannequin's; the message names what is missing."""


def _bare(name: str) -> str:
    """Bone name without a namespace or Blender's .001 suffix, lower case."""
    return re.sub(r"\.\d+$", "", name.split(":")[-1]).lower()


def ue_to_mixamo(names: list[str]) -> dict[str, str]:
    """{bone name as given: Mixamo name} for every bone that has a Mixamo counterpart."""
    bare = {_bare(n): n for n in names}
    missing = [n for n in NEEDED if n not in bare]
    if missing:
        raise NotUnrealSkeleton(f"not an Unreal Mannequin skeleton: no {', '.join(missing)}")
    ue5 = "spine_05" in bare
    spine = {"spine_01": "Spine", "spine_03": "Spine1", "spine_05": "Spine2"} if ue5 else {"spine_01": "Spine", "spine_02": "Spine1", "spine_03": "Spine2"}
    fixed = {"pelvis": "Hips", "neck_01": "Neck", "head": "Head", **spine}
    out: dict[str, str] = {}
    for b, original in bare.items():
        if b in fixed:
            out[original] = fixed[b]
            continue
        m = re.fullmatch(r"([a-z]+)_([lr])", b)
        if m and m.group(1) in _LIMB:
            out[original] = _SIDE[m.group(2)] + _LIMB[m.group(1)]
            continue
        m = re.fullmatch(r"([a-z]+)_0([123])_([lr])", b)
        if m and m.group(1) in _FINGER:
            out[original] = f"{_SIDE[m.group(3)]}Hand{_FINGER[m.group(1)]}{m.group(2)}"
    return out
