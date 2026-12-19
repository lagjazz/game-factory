"""iClone / Reallusion motion packs (iClone_Animation, Maxion_Animation) for our Mixamo retargeter.

These packs export a 53-bone skeleton with bare Mixamo names, but the bones' rest axes are left at identity: in
armature space every bone points "up", legs and arms included. char_blender.retarget reads a bone's Y axis as the
limb's direction, so such a clip bakes upside down with the arms flung out. tools/anim/iclone_to_mixamo.py imports
the clip with the bones laid along the limbs and writes it out again; this module holds the pure parts.
"""
from __future__ import annotations

import os
import re

_LIMB = ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase")
_FINGER = ("Thumb", "Index", "Middle", "Ring", "Pinky")
BODY = ("Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
        *(s + p for s in ("Left", "Right") for p in _LIMB))
_KNOWN = set(BODY) | {f"{s}Hand{f}{i}" for s in ("Left", "Right") for f in _FINGER for i in (1, 2, 3)}


def mixamo_name(name: str) -> str | None:
    """The Mixamo bone this is ("mixamorig:" prefixes dropped), or None for extras such as Neck1 and end bones."""
    bare = re.sub(r"^mixamorig\d*:", "", name)
    return bare if bare in _KNOWN else None


def missing(names) -> list[str]:
    """Body bones the retargeter needs that the skeleton lacks, in BODY order."""
    have = {mixamo_name(n) for n in names}
    return [b for b in BODY if b not in have]


def is_clip(first: float, last: float) -> bool:
    """A motion, not the pack's character file (Beta.fbx: two frames)."""
    if last < first:
        raise ValueError(f"frame range {first}..{last} runs backwards")
    return last - first >= 2


def out_name(path: str) -> str:
    """Pack folder + file name, so 31/standing_block and 41/standing_block don't overwrite each other."""
    folder = os.path.basename(os.path.dirname(path))
    stem = os.path.splitext(os.path.basename(path))[0]
    return re.sub(r"\s+", "_", f"{folder}_{stem}") + ".fbx"
