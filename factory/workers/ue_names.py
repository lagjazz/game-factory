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


# NVIDIA Kimodo's SOMA skeleton (its BVH export): its Leg is Mixamo's UpLeg and its Shin Mixamo's Leg, its spine has
# three bones under the hips as Mixamo's does. Root, Neck2, the ends, the jaw, the eyes and the fourth finger joints
# have no Mixamo counterpart and keep their names.
_SOMA_FIXED = {"Hips": "Hips", "Spine1": "Spine", "Spine2": "Spine1", "Chest": "Spine2", "Neck1": "Neck", "Head": "Head"}
_SOMA_LIMB = {"Shoulder": "Shoulder", "Arm": "Arm", "ForeArm": "ForeArm", "Hand": "Hand",
              "Leg": "UpLeg", "Shin": "Leg", "Foot": "Foot", "ToeBase": "ToeBase"}


def _is_soma(bare: set[str]) -> bool:
    return {"hips", "chest", "leftshin", "rightshin"} <= bare


def soma_to_mixamo(names: list[str]) -> dict[str, str]:
    """{bone name as given: Mixamo name} for a SOMA skeleton."""
    out: dict[str, str] = {}
    for original in names:
        b = re.sub(r"\.\d+$", "", original.split(":")[-1])
        if b in _SOMA_FIXED:
            out[original] = _SOMA_FIXED[b]
            continue
        m = re.fullmatch(r"(Left|Right)(Shoulder|Arm|ForeArm|Hand|Leg|Shin|Foot|ToeBase)", b)
        if m:
            out[original] = m.group(1) + _SOMA_LIMB[m.group(2)]
            continue
        m = re.fullmatch(r"(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])", b)
        if m:
            out[original] = b
    return out


# Autodesk HumanIK (MotionBuilder, many sold characters): Mixamo's own names behind a character prefix, "Character1_Hips"
_HIK = re.compile(r"(?:.*[_:])?(Hips|Spine[12]?|Neck|Head|(?:Left|Right)(?:Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|ToeBase)"
                  r"|(?:Left|Right)Hand(?:Thumb|Index|Middle|Ring|Pinky)[123])")


def _is_humanik(names: list[str]) -> bool:
    return any(re.fullmatch(r"(?:.*[_:])?Hips", n) for n in names) and any(n.endswith("LeftUpLeg") for n in names)


def humanik_to_mixamo(names: list[str]) -> dict[str, str]:
    """{bone name as given: Mixamo name} for a HumanIK skeleton; the fourth finger joints are ends and keep theirs."""
    out: dict[str, str] = {}
    for original in names:
        m = _HIK.fullmatch(re.sub(r"\.\d+$", "", original))
        if m:
            out[original] = m.group(1)
    return out


# AdvancedSkeleton (Maya; "Brutal Butcher" and other sold creatures): Root_M, Hip_R, Shoulder_L, IndexFinger1_R
_ADV_FIXED = {"Root_M": "Hips", "Spine1_M": "Spine", "Spine1Part2_M": "Spine1", "Chest_M": "Spine2", "Neck_M": "Neck", "Head_M": "Head"}
_ADV_LIMB = {"Scapula": "Shoulder", "Shoulder": "Arm", "Elbow": "ForeArm", "Wrist": "Hand",
             "Hip": "UpLeg", "Knee": "Leg", "Ankle": "Foot", "Toes": "ToeBase"}


def _is_advanced(bare: set[str]) -> bool:
    return {"root_m", "chest_m", "hip_r", "wrist_l"} <= bare


def advanced_to_mixamo(names: list[str]) -> dict[str, str]:
    """{bone name as given: Mixamo name} for a Maya AdvancedSkeleton rig; its Part, End and prop bones keep theirs."""
    out: dict[str, str] = {}
    for original in names:
        b = re.sub(r"\.\d+$", "", original.split(":")[-1])
        if b in _ADV_FIXED:
            out[original] = _ADV_FIXED[b]
            continue
        m = re.fullmatch(r"([A-Za-z]+)_([LR])", b)
        if m and m.group(1) in _ADV_LIMB:
            out[original] = _SIDE[m.group(2).lower()] + _ADV_LIMB[m.group(1)]
            continue
        m = re.fullmatch(r"(Thumb|Index|Middle|Ring|Pinky)Finger([123])_([LR])", b)
        if m:
            out[original] = f"{_SIDE[m.group(3).lower()]}Hand{m.group(1)}{m.group(2)}"
    return out


# 3ds Max Biped ("Bip01 L UpperArm"; the Population System people): two finger joints and a nub, clavicles off the neck
_BIP_FIXED = {"Pelvis": "Hips", "Spine": "Spine", "Spine1": "Spine1", "Spine2": "Spine2", "Neck": "Neck", "Head": "Head"}
_BIP_LIMB = {"Clavicle": "Shoulder", "UpperArm": "Arm", "Forearm": "ForeArm", "Hand": "Hand", "Thigh": "UpLeg", "Calf": "Leg", "Foot": "Foot", "Toe0": "ToeBase"}
_BIP_FINGER = ("Thumb", "Index", "Middle", "Ring", "Pinky")


def _is_biped(names: list[str]) -> bool:
    return any(re.fullmatch(r"Bip\d+ Pelvis(\.\d+)?", n) for n in names)


def biped_to_mixamo(names: list[str]) -> dict[str, str]:
    """{bone name as given: Mixamo name} for a 3ds Max Biped."""
    out: dict[str, str] = {}
    for original in names:
        m = re.fullmatch(r"Bip\d+ (?:([LR]) )?(\w+?)(?:\.\d+)?", original)
        if not m:
            continue
        side, part = m.groups()
        if side is None:
            if part in _BIP_FIXED:
                out[original] = _BIP_FIXED[part]
            continue
        f = re.fullmatch(r"Finger([0-4])([12]?)", part)
        if part in _BIP_LIMB:
            out[original] = _SIDE[side.lower()] + _BIP_LIMB[part]
        elif f:
            out[original] = f"{_SIDE[side.lower()]}Hand{_BIP_FINGER[int(f[1])]}{int(f[2] or 0) + 1}"
    return out


def to_mixamo(names: list[str]) -> dict[str, str]:
    """Mixamo names for an Unreal Mannequin, a Kimodo SOMA, a HumanIK, a 3ds Max Biped or an AdvancedSkeleton rig, whichever this is."""
    if _is_biped(names):
        return biped_to_mixamo(names)
    if _is_advanced({_bare(n) for n in names}):
        return advanced_to_mixamo(names)
    if _is_soma({_bare(n) for n in names}):
        return soma_to_mixamo(names)
    if _is_humanik(names):
        return humanik_to_mixamo(names)
    return ue_to_mixamo(names)
