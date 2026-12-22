"""Fighting-game timing for a baked strike. Plain numpy-free Python, so it is tested outside Blender; char_blender.py
imports it.

A motion-capture strike moves at the speed the actor moved. A fighting game's strike does not: it has a few frames of
startup, snaps out in the active frames, holds at full extension for a beat (the pose you read), then recovers.
A clip's "timing" names a preset or gives those four counts in 60 Hz frames, the way frame data is written; the bake
resamples the clip so the wind-up fills the startup, the blow the active frames, and the rest the recovery.
"""
from __future__ import annotations

from typing import Any

PHASES = ("startup", "active", "hold", "recovery")
PRESETS = {  # 60 Hz frames, about half as long again as a classic shoto's normals: a 3D body needs longer to be read
    "light": {"startup": 6, "active": 3, "hold": 4, "recovery": 12},
    "medium": {"startup": 9, "active": 4, "hold": 6, "recovery": 17},
    "heavy": {"startup": 13, "active": 5, "hold": 8, "recovery": 23},
    "sweep": {"startup": 11, "active": 4, "hold": 7, "recovery": 27},
}
HOLD_DRIFT = 0.5  # source frames the limb creeps on during the hold, so it is out but not frozen dead


def frames(timing: str | dict[str, Any]) -> dict[str, int]:
    """The four phase lengths in 60 Hz frames, from a preset name or a dict of them."""
    if isinstance(timing, str):
        if timing not in PRESETS:
            raise ValueError(f"timing {timing!r}: use one of {', '.join(PRESETS)} or a dict of {', '.join(PHASES)}")
        return dict(PRESETS[timing])
    if not isinstance(timing, dict) or set(timing) != set(PHASES):
        raise ValueError(f"timing {timing!r}: give all of {', '.join(PHASES)} (60 Hz frames)")
    if any(not isinstance(v, (int, float)) or v < 0 for v in timing.values()):
        raise ValueError(f"timing {timing!r}: frame counts are numbers >= 0")
    return {k: int(round(timing[k])) for k in PHASES}


def back(reach: list[float], b: int) -> int:
    """The frame where the limb really starts home: after its furthest point from b on, the first frame it has come a
    quarter of the way back to where the clip ends (the end of the clip if it never does)."""
    n = len(reach)
    peak_at = max(range(b, n), key=lambda k: reach[k])
    peak, home = reach[peak_at], reach[-1]
    if peak <= home:
        return n - 1
    line = peak - 0.25 * (peak - home)
    return next((k for k in range(peak_at, n) if reach[k] < line), n - 1)


def plan(n: int, a: int, b: int, timing: dict[str, int], fps: float, back: int | None = None) -> tuple[list[float], list[int]]:
    """Source frame (fractional) for each output frame of a clip of n frames whose blow runs a..b, and the blow's
    window in output frames. Startup, active and recovery get at least one output frame each. back: where the limb
    starts home (see back()); the source's time spent out, b..back, passes in the hold."""
    if not 0 <= a < b <= n - 1:
        raise ValueError(f"blow {a}..{b} is not inside a clip of {n} frames")
    at = lambda k, least: max(least, int(round(timing[k] * fps / 60)))  # noqa: E731
    s, act, h, r = at("startup", 1), at("active", 1), at("hold", 0), at("recovery", 1)
    home = min(max(b, back), n - 1) if back is not None else b + min(HOLD_DRIFT, n - 1 - b)
    knots = [(0.0, 0.0), (float(s), float(a)), (float(s + act), float(b))]
    knots += [(float(s + act + h), float(home))] if h else []
    knots += [(float(s + act + h + r), float(n - 1))]
    return _flow(knots, s + act + h + r + 1), [s, s + act]


def _flow(knots: list[tuple[float, float]], frames: int) -> list[float]:
    """Source time for each output frame through the knots, its speed changing without a jolt and never running back
    (a monotone cubic: Fritsch and Carlson). Straight lines between the phases made the body change speed in one frame
    at every seam: wind-up, strike and way back read as three separate things."""
    x, y = [k[0] for k in knots], [k[1] for k in knots]
    slope = [(y[i + 1] - y[i]) / (x[i + 1] - x[i]) for i in range(len(x) - 1)]
    m = [slope[0]]
    for i in range(1, len(slope)):
        p, q = slope[i - 1], slope[i]
        w0, w1 = x[i] - x[i - 1], x[i + 1] - x[i]
        m.append(0.0 if p * q <= 0 else 3 * (w0 + w1) / ((2 * w1 + w0) / p + (w1 + 2 * w0) / q))
    m.append(slope[-1] * 0.35)  # settles into the guard instead of stopping dead in it
    out, i = [], 0
    for f in range(frames):
        while i < len(slope) - 1 and f >= x[i + 1]:
            i += 1
        w = x[i + 1] - x[i]
        t = (f - x[i]) / w
        out.append(y[i] * (1 + 2 * t) * (1 - t) ** 2 + m[i] * w * t * (1 - t) ** 2 + y[i + 1] * t * t * (3 - 2 * t) + m[i + 1] * w * t * t * (t - 1))
    return [min(max(v, 0.0), y[-1]) for v in out]
