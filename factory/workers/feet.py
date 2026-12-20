"""Feet that keep the shape of a shoe. Plain numpy, so it is tested outside Blender; char_blender.py imports it.

A mocap actor in socks points the foot like a dancer once it leaves the floor; on a shod model the same ankle reads as
a broken foot bent into a hoof. Each foot that is off the floor therefore bends at most LIMITS degrees from rest at the
ankle and the toes, about the axis the clip bent it; the limit comes in over LIFT metres of height, so a foot that
lifts off does not snap.
"""
from __future__ import annotations

import numpy as np

LIMITS = {"Foot": 25.0, "ToeBase": 15.0}  # degrees from rest
LIFT = (0.16, 0.30)  # ankle height in metres: planted below the first, free above the second


def limit(q, max_deg: float, w: float = 1.0) -> tuple[float, float, float, float]:
    """A rotation (w, x, y, z) cut to at most max_deg degrees about its own axis, blended by w from the clip's."""
    q = np.asarray(q, float)
    if q[0] < 0:
        q = -q  # the short way round
    ang = 2 * np.degrees(np.arccos(min(1.0, q[0])))
    if ang <= max_deg or w <= 0:
        return tuple(float(v) for v in q)
    s = np.linalg.norm(q[1:])
    axis = q[1:] / s
    deg = ang + (max_deg - ang) * min(1.0, w)
    h = np.radians(deg) / 2
    return (float(np.cos(h)), *(float(v) for v in axis * np.sin(h)))


def weight(height: float) -> float:
    """How much of the limit applies to a foot whose ankle is this high: 0 planted, 1 in the air, smooth between."""
    lo, hi = LIFT
    t = min(1.0, max(0.0, (height - lo) / (hi - lo)))
    return t * t * (3 - 2 * t)
