"""Can the hero walk a chapter's route from end to end? The runtime (kits/web/brawler/level.js clampWalk) keeps a body
MARGIN inside each piece of ground, so two pieces that overlap by less than twice that have an unseen wall between."""
from __future__ import annotations

import math
from itertools import pairwise
from typing import Any

MARGIN = 0.4  # kits/web/brawler/sim.js separate()
STEP = 0.05


def _in_lane(pts: list[list[float]], width: float, x: float, y: float) -> bool:
    for (ax, ay), (bx, by) in pairwise(pts):
        dx, dy = bx - ax, by - ay
        t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / ((dx * dx + dy * dy) or 1)))
        if math.hypot(x - ax - dx * t, y - ay - dy * t) <= width / 2 - MARGIN:
            return True
    return False


def _inside(piece: dict[str, Any], route: list[list[float]], x: float, y: float) -> bool:
    if piece.get("route"):
        return _in_lane(route, piece["width"], x, y)
    if "path" in piece:
        return _in_lane(piece["path"], piece["width"], x, y)
    if "circle" in piece:
        return math.hypot(x - piece["circle"][0], y - piece["circle"][1]) <= piece["r"] - MARGIN
    x0, y0, x1, y1 = piece["rect"]
    return min(x0, x1) + MARGIN <= x <= max(x0, x1) - MARGIN and min(y0, y1) + MARGIN <= y <= max(y0, y1) - MARGIN


def route_break(level: dict[str, Any]) -> list[float] | None:
    """The first point [x, y] of the route no body can stand on, or None if it is open all the way."""
    route = level["route"]
    walk = level.get("walk", [{"route": True, "width": 8}])
    for (ax, ay), (bx, by) in pairwise(route):
        n = max(1, math.ceil(math.hypot(bx - ax, by - ay) / STEP))
        for i in range(n + 1):
            x, y = ax + (bx - ax) * i / n, ay + (by - ay) * i / n
            if not any(_inside(p, route, x, y) for p in walk):
                return [round(x, 2), round(y, 2)]
    return None
