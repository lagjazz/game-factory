"""3ds Max Biped bone names ("Bip001 R Forearm") onto the Mixamo names our retargeter reads ("RightForeArm").

Unity and Max motion packs (the TKD kick set among them) ship on a Biped skeleton. tools/anim/biped_to_mixamo.py
renames the bones with this and writes the clip out again, so char_blender.retarget takes it like any Mixamo clip.
Twist bones and helpers stay as they are: the retargeter leaves twist bones out.
"""
from __future__ import annotations

import re

_BODY = {
    "Pelvis": "Hips", "Spine": "Spine", "Spine1": "Spine1", "Spine2": "Spine2", "Spine3": "Spine3",
    "Neck": "Neck", "Head": "Head",
}
_LIMB = {
    "Clavicle": "Shoulder", "UpperArm": "Arm", "Forearm": "ForeArm", "Hand": "Hand",
    "Thigh": "UpLeg", "Calf": "Leg", "Foot": "Foot", "Toe0": "ToeBase",
}
_FINGER = ("Thumb", "Index", "Middle", "Ring", "Pinky")
_SIDE = {"L": "Left", "R": "Right"}


def mixamo_name(name: str) -> str | None:
    """The Mixamo name for a Biped bone, or None for twist bones, helpers and anything else."""
    m = re.fullmatch(r"Bip0*1 (?:(?P<side>[LR]) )?(?P<part>\w+)", name)
    if not m:
        return None
    side, part = m["side"], m["part"]
    if side is None:
        return _BODY.get(part)
    if part in _LIMB:
        return _SIDE[side] + _LIMB[part]
    f = re.fullmatch(r"Finger([0-4])([0-2]?)", part)
    if f:
        return f"{_SIDE[side]}Hand{_FINGER[int(f[1])]}{int(f[2] or 0) + 1}"
    return None
