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


def evaluate_sequence_integrity_gate(
    clip_durations: dict[str, float],
    peak_contacts: dict[str, float],
    anim_sections: list[dict],
    position_keys: list[tuple[float, float]],
) -> dict:
    """Gate 4-Sequence — Rejects truncated swings, idle/guard foot-sliding, and behind-back hitstop freezes.

    anim_sections: [{"t0": float, "t1": float, "clip": str, "rate": float, "offset": float}, ...]
    position_keys: [(t_sec, world_x_cm), ...] sorted by time
    """
    checks: list[dict] = []

    def _x_at(t: float) -> float:
        if not position_keys:
            return 0.0
        if t <= position_keys[0][0]:
            return position_keys[0][1]
        for i in range(len(position_keys) - 1):
            t0, x0 = position_keys[i]
            t1, x1 = position_keys[i + 1]
            if t0 <= t <= t1 and t1 > t0:
                return x0 + (x1 - x0) * ((t - t0) / (t1 - t0))
        return position_keys[-1][1]

    # Rule A: No foot-sliding during idle/guard
    max_idle_slide = 0.0
    for s in anim_sections:
        if s["clip"] in ("idle", "guard"):
            slide = abs(_x_at(s["t1"]) - _x_at(s["t0"]))
            max_idle_slide = max(max_idle_slide, slide)
    checks.append({
        "name": "no_idle_guard_foot_sliding",
        "passed": max_idle_slide <= 6.0,
        "severity": "ERROR",
        "detail": f"max_slide_during_idle_guard={max_idle_slide:.1f}cm (max=6.0cm)",
    })

    # Rule B: Hitstop freezes must align with Blender-measured forward peak_contact_sec (within +-0.15s)
    bad_hitstops = []
    for s in anim_sections:
        if abs(s.get("rate", 1.0)) <= 0.08 and s["clip"] in peak_contacts:
            err = abs(s.get("offset", 0.0) - peak_contacts[s["clip"]])
            if err > 0.15:
                bad_hitstops.append(f"{s['clip']}@{s.get('offset',0):.2f}s vs peak {peak_contacts[s['clip']]:.2f}s")
    checks.append({
        "name": "hitstop_at_forward_peak_contact",
        "passed": len(bad_hitstops) == 0,
        "severity": "ERROR",
        "detail": "all aligned" if not bad_hitstops else f"misaligned: {', '.join(bad_hitstops)}",
    })

    # Rule C: Follow-through sections after hitstop must complete >= 85% of clip duration (no abrupt truncation)
    truncated = []
    for s in anim_sections:
        if s["clip"] in ("attack", "heavy") and s.get("rate", 1.0) >= 0.5 and s.get("offset", 0.0) > 0.0:
            dur = clip_durations.get(s["clip"], 0.0)
            reached = s["offset"] + (s["t1"] - s["t0"]) * s["rate"]
            if dur > 0.1 and reached < dur * 0.85:
                truncated.append(f"{s['clip']} reached {reached:.2f}s/{dur:.2f}s")
    checks.append({
        "name": "no_truncated_attack_followthrough",
        "passed": len(truncated) == 0,
        "severity": "ERROR",
        "detail": "all complete" if not truncated else f"truncated: {', '.join(truncated)}",
    })

    hard_fail = any(not c["passed"] for c in checks)
    return {"status": "FAIL" if hard_fail else "PASS", "passed": not hard_fail, "checks": checks}
