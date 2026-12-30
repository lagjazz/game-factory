"""Two checks of a mesh for char_blender, without Blender so that they can be tested."""
from __future__ import annotations

import numpy as np

SLACK = 0.02  # of the mesh's largest side: thinning may round a corner outward by this much


def pull_back(new: np.ndarray, old: np.ndarray) -> tuple[np.ndarray, int]:
    """(vertices, how many were moved). Blender's decimation now and then throws one vertex metres away; the figure
    was then measured with it, and came out half its size and off the ground. Each goes to the nearest old vertex."""
    lo, hi = old.min(0), old.max(0)
    slack = SLACK * float((hi - lo).max())
    far = np.flatnonzero(((new < lo - slack) | (new > hi + slack)).any(1))
    out = new.copy()
    for i in far:
        out[i] = old[np.argmin(((old - new[i]) ** 2).sum(1))]
    return out, len(far)


def check_upright(size: np.ndarray, name: str) -> None:
    """A weapon stands along Z, its grip at the bottom. A lying one was stretched to its length by its thickness."""
    if size[2] < 0.5 * size.max():
        raise ValueError(f"weapon {name} lies along {'XYZ'[int(np.argmax(size))]}: it must stand along Z, grip at the bottom")
