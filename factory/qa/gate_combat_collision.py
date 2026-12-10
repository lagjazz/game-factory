"""Universal 3-Layer Combat Collision Math & Gate 4-Collision Verifier (Godot / UE5 / Three.js).

Provides exact 3D geometric primitives:
  1. segment_segment_closest_points(a0, a1, b0, b1) -> (dist, pt_a, pt_b, midpoint)
  2. segment_capsule_distance(a0, a1, cap_bot, cap_top, cap_radius) -> (surface_dist, contact_pt)
  3. evaluate_combat_collision_gate(trace_log) -> deterministic PASS/FAIL report
"""
from __future__ import annotations

import math
from typing import Sequence

Vec3 = tuple[float, float, float]


def _sub(a: Vec3, b: Vec3) -> Vec3:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _add(a: Vec3, b: Vec3) -> Vec3:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _mul(a: Vec3, s: float) -> Vec3:
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a: Vec3, b: Vec3) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _len(a: Vec3) -> float:
    return math.sqrt(_dot(a, a))


def segment_segment_closest_points(
    p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3
) -> tuple[float, Vec3, Vec3, Vec3]:
    """Exact 3D shortest distance and closest points between segments [p1, q1] and [p2, q2]."""
    d1 = _sub(q1, p1)
    d2 = _sub(q2, p2)
    r = _sub(p1, p2)
    a = _dot(d1, d1)
    e = _dot(d2, d2)
    f = _dot(d2, r)

    eps = 1e-9
    if a <= eps and e <= eps:
        s, t = 0.0, 0.0
    elif a <= eps:
        s = 0.0
        t = max(0.0, min(1.0, f / e))
    else:
        c = _dot(d1, r)
        if e <= eps:
            t = 0.0
            s = max(0.0, min(1.0, -c / a))
        else:
            b = _dot(d1, d2)
            denom = a * e - b * b
            s = max(0.0, min(1.0, (b * f - c * e) / denom)) if denom > eps else 0.0
            t = (b * s + f) / e
            if t < 0.0:
                t = 0.0
                s = max(0.0, min(1.0, -c / a))
            elif t > 1.0:
                t = 1.0
                s = max(0.0, min(1.0, (b - c) / a))

    c1 = _add(p1, _mul(d1, s))
    c2 = _add(p2, _mul(d2, t))
    dist = _len(_sub(c1, c2))
    mid = _mul(_add(c1, c2), 0.5)
    return dist, c1, c2, mid


def segment_capsule_distance(
    blade_base: Vec3,
    blade_tip: Vec3,
    cap_bot: Vec3,
    cap_top: Vec3,
    cap_radius: float,
) -> tuple[float, Vec3]:
    """Return signed surface distance (<= 0 means contact) and exact 3D contact point on blade."""
    dist, pt_blade, _pt_axis, _mid = segment_segment_closest_points(blade_base, blade_tip, cap_bot, cap_top)
    return dist - cap_radius, pt_blade


def evaluate_combat_collision_gate(
    min_actor_separation_m: float,
    min_allowed_separation_m: float = 0.65,
    weapon_hits_detected: int = 0,
    weapon_clashes_detected: int = 0,
    hitstop_triggered: bool = False,
    knockback_triggered: bool = False,
    prop_colliders_present: bool = True,
) -> dict:
    """Gate 4-Collision — Hard verification that all 3 anti-clipping layers are active."""
    checks = [
        {
            "name": "body_capsule_separation",
            "passed": min_actor_separation_m >= min_allowed_separation_m,
            "severity": "ERROR",
            "detail": f"min_actor_sep={min_actor_separation_m:.3f}m (min={min_allowed_separation_m:.2f}m)",
        },
        {
            "name": "prop_collision_enabled",
            "passed": prop_colliders_present,
            "severity": "ERROR",
            "detail": f"prop_colliders_present={prop_colliders_present}",
        },
        {
            "name": "swept_weapon_vs_body_contact",
            "passed": weapon_hits_detected > 0 and hitstop_triggered and knockback_triggered,
            "severity": "ERROR",
            "detail": f"hits={weapon_hits_detected}, hitstop={hitstop_triggered}, knockback={knockback_triggered}",
        },
        {
            "name": "weapon_vs_weapon_clash_parry",
            "passed": weapon_clashes_detected > 0,
            "severity": "WARN",
            "detail": f"clashes={weapon_clashes_detected}",
        },
    ]
    hard_fail = any((not c["passed"]) and c["severity"] == "ERROR" for c in checks)
    return {
        "status": "FAIL" if hard_fail else "PASS",
        "passed": not hard_fail,
        "checks": checks,
    }
