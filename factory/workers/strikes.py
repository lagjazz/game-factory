"""Where the blows are in a bare-handed fighting clip. Plain numpy, so it is tested outside Blender; char_blender.py
imports it (the way gun_blender.py imports gun_frame.py).

A blow is a fist, elbow, knee or foot going OUT from where it rests in the guard. Plain speed is not enough: in a
one-two the hand coming back moves as fast as the one going out, and the blows run together.
"""
from __future__ import annotations

import math

import numpy as np

LIMBS = {  # striking points: (Mixamo bone, where along it: 0 head .. 1 tail)
    "lfist": ("LeftHand", 0.6), "rfist": ("RightHand", 0.6), "lelbow": ("LeftForeArm", 0.0), "relbow": ("RightForeArm", 0.0),
    "lfoot": ("LeftToeBase", 0.0), "rfoot": ("RightToeBase", 0.0), "lknee": ("LeftLeg", 0.0), "rknee": ("RightLeg", 0.0),
}
ROOTS = {  # where each limb reaches out from: a punch straightens the arm from the shoulder, a kick the leg from the hip
    "lfist": "LeftArm", "rfist": "RightArm", "lelbow": "Spine2", "relbow": "Spine2",
    "lfoot": "LeftUpLeg", "rfoot": "RightUpLeg", "lknee": "Hips", "rknee": "Hips",
}
MIN_SPEED = 1.2  # m/s outward: slower than this is a shift of weight, not a blow
SHARE = 0.45  # a blow is a run of frames at least this share of the clip's fastest
MERGE_S = 0.05  # runs closer than this are one blow


def _smooth(x: np.ndarray, n: int) -> np.ndarray:
    return np.convolve(np.pad(x, n // 2, mode="edge"), np.ones(n) / n, "valid")


Track = dict[str, list[list[float]]]


def _reach(limbs: Track, roots: Track | None) -> np.ndarray:
    """limbs x frames: how far each limb is out: from its root (shoulder, hip) when given, else from its guard pose."""
    t = np.array([limbs[k] for k in limbs], dtype=float)  # limbs x frames x 3
    if roots:
        return np.linalg.norm(t - np.array([roots[k] for k in limbs], dtype=float), axis=2)
    return np.linalg.norm(t - t[:, : min(3, t.shape[1])].mean(axis=1, keepdims=True), axis=2)


def outward(limbs: Track, fps: float, roots: Track | None = None) -> tuple[np.ndarray, np.ndarray]:
    """Per frame: how fast the fastest limb reaches out (m/s, never below 0), and which limb."""
    dist = _reach(limbs, roots)
    rate = np.clip(np.diff(dist, axis=1, prepend=dist[:, :1]), 0, None) * fps
    return rate.max(0), rate.argmax(0)


def _speed_about(limbs: Track, fps: float, hips: list[list[float]]) -> np.ndarray:
    """Per frame: the fastest of the limbs moving relative to the hips (m/s), whichever way."""
    t = np.array([limbs[k] for k in limbs], dtype=float) - np.array(hips, dtype=float)[None]
    return (np.linalg.norm(np.diff(t, axis=1, prepend=t[:, :1]), axis=2) * fps).max(0)


def _to_furthest(limbs: Track, wins: list[list[int]]) -> list[list[int]]:
    """Each run ends where the limb is furthest from its guard: the blow lands there, the rest is the way back.
    A run that only brings the limb back is no blow."""
    dist = _reach(limbs, None).max(0)
    out = []
    for a, b in wins:
        top = a + int(np.argmax(dist[a:b]))
        if dist[top] > dist[a] + 0.05:
            out.append([a, top + 1])
    return out


def find_blows(limbs: Track, fps: float, speed: float = 1.0, roots: Track | None = None,
               relative_to: list[list[float]] | None = None) -> list[list[int]]:
    """[first, last+1] frame pairs of each blow, in time order. relative_to (the hips' track): the limbs were named
    by the clip, and a blow is any fast run of them about the body (a roundhouse swings a leg that never straightens)."""
    rate = _speed_about(limbs, fps, relative_to) if relative_to is not None else outward(limbs, fps, roots)[0]
    if len(rate) < 3:
        return []
    v = _smooth(rate * speed, 3)
    top = float(v.max())
    if top < MIN_SPEED:
        return []
    on = v > SHARE * top
    runs: list[list[int]] = []
    for i, flag in enumerate(on):
        if flag and (i == 0 or not on[i - 1]):
            runs.append([i, i])
        if flag:
            runs[-1][1] = i + 1
    merged: list[list[int]] = []
    for w in runs:
        if merged and w[0] - merged[-1][1] < MERGE_S * fps * speed:
            merged[-1][1] = w[1]
        else:
            merged.append(w)
    return _to_furthest(limbs, merged) if relative_to is not None else merged


def flurry(blows: list[list[int]], n: int) -> list[list[int]]:
    """A flurry of n punches so quick that find_blows sees one long run: that run cut into n equal blows, each with a
    third of its share left empty so the game counts them apart."""
    a, b = max(blows, key=lambda w: w[1] - w[0])
    step = (b - a) / n
    if step < 3:
        raise ValueError(f"{n} blows do not fit in {b - a} frames")
    return [[round(a + i * step), round(a + i * step + step * 2 / 3)] for i in range(n)]


def striker(limbs: Track, a: int, b: int, roots: Track | None = None) -> str:
    """The limb that reaches out furthest between frames a and b: the one that lands the blow."""
    dist = _reach(limbs, roots)
    gain = [float(d[a : b + 1].max() - d[a]) if b >= a else 0.0 for d in dist]
    return list(limbs)[int(np.argmax(gain))]


def describe(limbs: Track, a: int, b: int, fps: float, speed: float = 1.0, roots: Track | None = None) -> dict:
    """One blow for the game: its window in seconds, the limb, how far from the body axis it reaches, how low it gets."""
    k = striker(limbs, a, b, roots)
    seg = limbs[k][a : min(b, len(limbs[k]) - 1) + 1]
    return {"window": [round(a / fps / speed, 3), round(b / fps / speed, 3)], "limb": k,
            "reach": round(max(math.hypot(p[0], p[1]) for p in seg), 2), "low": round(min(p[2] for p in seg), 2)}


FRONT_MIN = 0.5  # m: a foot that never gets this far out in front makes no blow


def front_blows(track: list[list[float]], share: float = 0.5) -> list[list[int]]:
    """[first, last+1] frames of each pass of a circling limb in front of the body (character space, +x forward):
    a hurricane kick's foot goes round and round at one speed, so find_blows sees one long blow; here each time it
    sweeps through the front, at least `share` of its furthest reach forward, is a blow of its own."""
    x = np.array([p[0] for p in track], dtype=float)
    top = float(np.hypot(np.array([p[0] for p in track]), np.array([p[1] for p in track])).max()) if track else 0.0
    if top < FRONT_MIN:
        return []
    on = x > share * top
    runs: list[list[int]] = []
    for i, flag in enumerate(on):
        if flag and (i == 0 or not on[i - 1]):
            runs.append([i, i + 1])
        elif flag:
            runs[-1][1] = i + 1
    return runs
