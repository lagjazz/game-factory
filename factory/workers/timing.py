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
PRESETS = {  # 60 Hz frames, in the range of a classic shoto's normals
    "light": {"startup": 4, "active": 3, "hold": 2, "recovery": 8},
    "medium": {"startup": 7, "active": 3, "hold": 3, "recovery": 14},
    "heavy": {"startup": 10, "active": 4, "hold": 4, "recovery": 20},
    "sweep": {"startup": 8, "active": 3, "hold": 3, "recovery": 24},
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
    src: list[float] = []
    src += [a * k / s for k in range(s)]
    src += [a + (b - a) * k / act for k in range(act)]
    src += [b + (home - b) * k / h for k in range(h)] if h else []
    src += [home + (n - 1 - home) * k / r for k in range(r + 1)]
    return src, [s, s + act]
