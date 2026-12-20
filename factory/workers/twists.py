"""Twist bones at the shoulders and hips. Plain numpy, so it is tested outside Blender; char_blender.py imports it.

A Mixamo rig has one bone for the whole upper arm and one for the whole thigh. When a clip rolls the limb about its
own axis (a hook turns the upper arm in, a roundhouse turns the thigh out) the skin at the shoulder or the hip turns
with the far end while the body beside it does not, and it wrings like a towel. Each upper arm and thigh therefore gets
a twist bone (a child at its root, the way Unreal's mannequin has them) that owns the skin at the joint and none of it
at the elbow or knee (share), and turns back HALF of the limb's roll (counter): at the joint the skin rolls half as far.
"""
from __future__ import annotations

import numpy as np

HALF = 0.5  # share of the roll the twist bone takes back
LIMBS = {"Arm": ("ForeArm", "UpperArmTwist"), "UpLeg": ("Leg", "ThighTwist")}  # limb: (the bone after it, its twist bone)


def share(t: float) -> float:
    """The twist bone's share of the limb's skin at t (0 at the joint, 1 at the far end): smooth from all to none."""
    t = min(1.0, max(0.0, float(t)))
    return 1.0 - t * t * (3 - 2 * t)


def roll(q) -> float:
    """A local rotation's turn about the bone's own axis (Y), in radians: the twist of a swing-twist split."""
    w, _, y, _ = (float(v) for v in q)
    if abs(w) < 1e-12 and abs(y) < 1e-12:
        return 0.0
    a = 2 * np.arctan2(y, w)
    return float((a + np.pi) % (2 * np.pi) - np.pi)


def counter(q, k: float = HALF) -> tuple[float, float, float, float]:
    """The twist bone's local rotation for a limb turned by q: k of its roll, back the other way."""
    h = -k * roll(q) / 2
    return (float(np.cos(h)), 0.0, float(np.sin(h)), 0.0)
