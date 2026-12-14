"""HY-Motion's joints (SMPL-H) by their Mixamo names. Pure: hymotion_worker hands the table to Blender."""
from __future__ import annotations

SIDES = {"L_": "Left", "R_": "Right"}
LIMBS = {
    "Hip": "UpLeg", "Knee": "Leg", "Ankle": "Foot", "Foot": "ToeBase",
    "Collar": "Shoulder", "Shoulder": "Arm", "Elbow": "ForeArm", "Wrist": "Hand",
}
FINGERS = {"Index": "Index", "Middle": "Middle", "Ring": "Ring", "Pinky": "Pinky", "Thumb": "Thumb"}
CENTRE = {"Pelvis": "Hips", "Spine1": "Spine", "Spine2": "Spine1", "Spine3": "Spine2", "Neck": "Neck", "Head": "Head"}

def mixamo(name: str) -> str | None:
    """The Mixamo bone (without "mixamorig:") for one SMPL-H joint, or None."""
    if name in CENTRE:
        return CENTRE[name]
    side = SIDES.get(name[:2])
    if not side:
        return None
    part = name[2:]
    if part in LIMBS:
        return side + LIMBS[part]
    for finger, m in FINGERS.items():
        if part.startswith(finger) and part[len(finger):].isdigit():
            return f"{side}Hand{m}{part[len(finger):]}"
    return None

JOINTS = ["Pelvis", "Spine1", "Spine2", "Spine3", "Neck", "Head"] + [
    f"{s}{p}" for s in SIDES for p in [*LIMBS, *(f"{f}{i}" for f in FINGERS for i in (1, 2, 3))]
]

def table() -> dict[str, str]:
    """Every SMPL-H joint HY-Motion writes -> its Mixamo bone."""
    return {j: m for j in JOINTS if (m := mixamo(j))}
