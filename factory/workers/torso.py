"""Turning a clip's upper body (plain numpy, used by char_blender.py): how much of the turn each frame gets.

A clip's torso can be twisted about the vertical (a straight punch that lands off to one side is brought onto the
body's line) or leaned sideways (a high kick leans away from the kicking leg). The turn eases in over the wind-up,
holds through the blows and eases back out over the recovery, so idle and guard poses at either end are untouched.
"""
from __future__ import annotations

import numpy as np


def _span(window) -> tuple[int, int]:
    if window and isinstance(window[0], (list, tuple)):
        return int(window[0][0]), int(window[-1][1])
    return int(window[0]), int(window[1])


def envelope(n: int, window) -> np.ndarray:
    """Weights 0..1 for n frames: smooth rise to the first blow, 1 through the last, smooth fall to the end."""
    if n < 1:
        raise ValueError("a clip needs frames")
    a, b = _span(window)
    if not 0 <= a <= b < n:
        raise ValueError(f"blow window {window} does not fit {n} frames")
    t = np.arange(n, dtype=float)
    rise = np.ones(n) if a == 0 else np.clip(t / a, 0, 1)
    fall = np.ones(n) if b == n - 1 else np.clip((n - 1 - t) / (n - 1 - b), 0, 1)
    w = np.minimum(rise, fall)
    return w * w * (3 - 2 * w)  # smoothstep


def shares(n: int) -> list[float]:
    """The turn split evenly over n spine bones, so the back bends as a curve, not at one joint."""
    if n < 1:
        raise ValueError("no spine bones")
    return [1.0 / n] * n
