"""Rigify deform bone names -> Mixamo bone names. Plain Python: Blender imports this too (rigify_mixamo_blender.py)."""
from __future__ import annotations

import re

MIXAMO_PARENT: dict[str, str | None] = {
    "Hips": None,
    "Spine": "Hips",
    "Spine1": "Spine",
    "Spine2": "Spine1",
    "Neck": "Spine2",
    "Head": "Neck",
}
for _s in ("Left", "Right"):
    MIXAMO_PARENT |= {
        f"{_s}Shoulder": "Spine2",
        f"{_s}Arm": f"{_s}Shoulder",
        f"{_s}ForeArm": f"{_s}Arm",
        f"{_s}Hand": f"{_s}ForeArm",
        f"{_s}UpLeg": "Hips",
        f"{_s}Leg": f"{_s}UpLeg",
        f"{_s}Foot": f"{_s}Leg",
        f"{_s}ToeBase": f"{_s}Foot",
    }
    for _f in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
        for _i in (1, 2, 3):
            MIXAMO_PARENT[f"{_s}Hand{_f}{_i}"] = f"{_s}Hand" if _i == 1 else f"{_s}Hand{_f}{_i - 1}"

_SPINE = {"": "Hips", "001": "Spine", "002": "Spine1", "003": "Spine2", "004": "Neck", "005": "Neck", "006": "Head"}
_LIMB = {"shoulder": "Shoulder", "upper_arm": "Arm", "forearm": "ForeArm", "hand": "Hand", "palm": "Hand",
         "thigh": "UpLeg", "shin": "Leg", "foot": "Foot", "heel": "Foot", "toe": "ToeBase",
         "pelvis": "@Hips", "breast": "@Spine2"}
_FINGER = {"thumb": "Thumb", "f_index": "Index", "f_middle": "Middle", "f_ring": "Ring", "f_pinky": "Pinky"}
_SIDE = {"L": "Left", "R": "Right"}


def mixamo_for(rigify: str) -> str | None:
    """The Mixamo bone a Rigify deform bone (DEF-...) belongs to, or None: then its weights go to its parent's."""
    if not rigify.startswith("DEF-"):
        return None
    name = rigify[4:]
    m = re.fullmatch(r"spine(?:\.(\d{3}))?", name)
    if m:
        return _SPINE.get(m.group(1) or "")
    m = re.fullmatch(r"(thumb|f_index|f_middle|f_ring|f_pinky)\.0(\d)\.([LR])", name)
    if m:
        return f"{_SIDE[m.group(3)]}Hand{_FINGER[m.group(1)]}{m.group(2)}"
    m = re.fullmatch(r"([a-z_]+?)(?:\.\d\d)?\.([LR])(?:\.\d{3})?", name)
    if m and m.group(1) in _LIMB:
        part = _LIMB[m.group(1)]
        return part[1:] if part.startswith("@") else f"{_SIDE[m.group(2)]}{part}"
    return None


def chains(deform: list[str]) -> dict[str, tuple[str, str]]:
    """For each Mixamo bone: the first and the last Rigify piece it is made of (its head and its tail).

    Only the bones that lie along the limb count: pelvis, breast, palm and heel lend their weights but not their shape.
    """
    side_parts = re.compile(r"DEF-(pelvis|breast|palm|heel)")
    out: dict[str, list[str]] = {}
    for name in sorted(deform):
        target = mixamo_for(name)
        if target is None or side_parts.match(name):
            continue
        out.setdefault(target, []).append(name)
    return {k: (v[0], v[-1]) for k, v in out.items()}
