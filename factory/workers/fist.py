"""A closed fist and a straight wrist for a bare-handed fighter. Plain numpy, so it is tested outside Blender;
char_blender.py imports it.

Clips from different sources leave the fingers however their actor had them: a generated punch lands with an open,
flat hand and the wrist bent back (a slap), and the forearm roll that comes with it reads as an elbow turned the wrong
way. A fighter's fingers are therefore set, in every clip but the open-handed ones, to a fist worked out from the rest
pose: each joint bends toward the palm about its own axis. The wrist keeps its roll about the forearm and drops its
bend, so the fist lands in line with the arm.
"""
from __future__ import annotations

import numpy as np

# degrees at the three joints of each finger
ANGLES = {
    "Index": (80, 100, 70), "Middle": (85, 100, 70), "Ring": (88, 100, 70), "Pinky": (90, 100, 70),
    "Thumb": (50, 45, 40),
}
# per thumb joint, how much of its bend is toward the palm (1) rather than across it, over the fingers (0): the base
# swings over the index and middle fingers, as a real fist holds it, instead of sticking out below the hand
THUMB_MIX = (0.3, 1.0, 1.0)


def _unit(v) -> np.ndarray:
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def palm_normal(hand, middle, thumb, right: bool = False) -> np.ndarray:
    """The way the palm faces, from the heads of the hand, the middle finger's base and the thumb's base.
    A right hand is the mirror of a left one, and a cross product does not mirror, so the side flips it."""
    f = _unit(np.subtract(middle, hand))
    t = np.subtract(thumb, hand)
    t = _unit(t - f * (t @ f))  # across the hand, toward the thumb
    n = np.cross(f, t)
    return _unit(-n if right else n)


def curl_axis(direction, normal) -> np.ndarray:
    """The axis a finger bone along direction turns about (right-handed, positive angle) to close into the palm."""
    return _unit(np.cross(_unit(direction), _unit(normal)))


def thumb_axis(direction, normal, mix: float) -> np.ndarray:
    """The axis a thumb bone turns about: mix of the curl into the palm, the rest a swing across it."""
    d = _unit(direction)
    return curl_axis(d, normal) * mix + np.cross(_unit(normal), d) * (1 - mix)


def twist(q) -> tuple[float, float, float, float]:
    """A pose bone's rotation (w, x, y, z, about its own axes, the bone along y) with only its roll about the bone
    kept: a straight wrist that still turns with the forearm."""
    w, _, y, _ = (float(v) for v in q)
    n = np.hypot(w, y)
    return (1.0, 0.0, 0.0, 0.0) if n < 1e-9 else (w / n, 0.0, y / n, 0.0)


def elbow_turn(shoulder, elbow, wrist, outward, lo: float = -15.0, hi: float = 20.0) -> float:
    """Radians to turn the upper arm about the shoulder-wrist line (right-handed) so the elbow points down, within
    lo..hi degrees of straight down (positive: out, away from the body). The fist stays where it is; a punch whose
    elbow flares out to the side, or folds in across the chest, reads as an arm put on backwards. 0 when the elbow is
    already in the band or the arm is nearly straight (no elbow to point)."""
    s, e, w = (np.asarray(v, float) for v in (shoulder, elbow, wrist))
    ax = _unit(w - s)
    off = (e - s) - ax * ((e - s) @ ax)
    if np.linalg.norm(off) < 0.02:
        return 0.0
    down = np.array([0.0, 0.0, -1.0]) - ax * -ax[2]
    out = np.asarray(outward, float) - ax * (np.asarray(outward, float) @ ax)
    if np.linalg.norm(down) < 1e-6 or np.linalg.norm(out) < 1e-6:
        return 0.0  # punching straight up or down: no "down" to point at
    down, out = _unit(down), _unit(out)
    theta = np.degrees(np.arctan2(off @ out, off @ down))
    target = min(max(theta, lo), hi)
    sign = 1.0 if ax @ np.cross(down, out) > 0 else -1.0
    return float(np.radians(target - theta) * sign)
