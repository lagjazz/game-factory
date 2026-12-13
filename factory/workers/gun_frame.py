"""Which way a gun model points, from its points alone: the long axis is the barrel; the thinner end is the
muzzle; the side its magazine and grip hang to is down. Plain numpy: Blender imports this too (gun_blender.py).
"""
from __future__ import annotations

import numpy as np

AXES = np.eye(3)


def gun_frame(points: np.ndarray, grip: float = 0.33) -> dict:
    """points: (n, 3). Returns forward and up (unit axes of the model), the muzzle and grip points, the length.

    grip: where the hand holds it, as a share of the length from the stock's end.
    """
    lo, hi = points.min(0), points.max(0)
    size = hi - lo
    long_axis = int(np.argmax(size))
    t = (points[:, long_axis] - lo[long_axis]) / size[long_axis]
    others = [i for i in range(3) if i != long_axis]
    # the two ends: the one whose cross-section is smaller is the muzzle

    def tall(sel: np.ndarray) -> float:
        return float(np.ptp(points[sel][:, others], axis=0).max()) if sel.any() else 0.0

    ahead = 1.0 if tall(t > 0.85) < tall(t < 0.15) else -1.0
    forward = AXES[long_axis] * ahead
    # up: of the two cross axes, the taller one; the barrel line is the middle of the muzzle end
    up_axis = max(others, key=lambda i: size[i])
    muzzle_end = (t > 0.92) if ahead > 0 else (t < 0.08)
    line = points[muzzle_end].mean(0)
    below = line[up_axis] - lo[up_axis]
    above = hi[up_axis] - line[up_axis]
    up = AXES[up_axis] * (1.0 if below > above else -1.0)
    stock_end = lo[long_axis] if ahead > 0 else hi[long_axis]
    grip_point = line.copy()
    grip_point[long_axis] = stock_end + ahead * grip * size[long_axis]
    muzzle = line.copy()
    muzzle[long_axis] = hi[long_axis] if ahead > 0 else lo[long_axis]
    return {"forward": forward, "up": up, "grip": grip_point, "muzzle": muzzle, "length": float(size[long_axis])}
