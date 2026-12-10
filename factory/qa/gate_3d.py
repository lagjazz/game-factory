"""Deterministic Gate 2-3D & Gate 2-Rig quality evaluator (never relies on LLM self-eval)."""
from __future__ import annotations

from pathlib import Path

from factory.workers.blender_worker import inspect_glb_blender


def evaluate_3d_asset(
    glb_path: Path,
    tri_budget: int = 25000,
    target_height_m: float | None = None,
    require_rig: bool = False,
    require_uv: bool = True,
    is_weapon: bool = False,
) -> dict:
    """Run hard objective QA gates on a 3D GLB asset."""
    metrics = inspect_glb_blender(glb_path)
    checks: list[dict] = []

    def add_check(name: str, passed: bool, detail: str, severity: str = "ERROR"):
        checks.append({"name": name, "passed": passed, "severity": severity, "detail": detail})

    add_check(
        "non_empty_mesh",
        metrics["verts"] > 0 and metrics["tris"] > 0,
        f"verts={metrics['verts']}, tris={metrics['tris']}",
    )
    add_check(
        "tri_budget",
        metrics["tris"] <= tri_budget,
        f"tris={metrics['tris']} / budget={tri_budget}",
    )
    add_check(
        "no_non_manifold_edges",
        metrics["non_manifold_edges"] == 0,
        f"non_manifold_edges={metrics['non_manifold_edges']}",
        severity="WARN",
    )
    if require_uv:
        add_check("has_uv_layer", metrics["has_uv"], f"has_uv={metrics['has_uv']}")
    if target_height_m is not None:
        err = abs(metrics["height_m"] - target_height_m) / max(target_height_m, 1e-6)
        add_check(
            "scale_height_accuracy",
            err <= 0.05,
            f"height={metrics['height_m']}m vs target={target_height_m}m (err={err*100:.1f}%)",
        )
        if is_weapon:
            # Canonical weapon contract: origin (0,0,0) is at the grip handle,
            # pommel extends into -Z (min_z < -0.04m), blade/head extends into +Z (max_z > 40% length).
            max_z = metrics["min_z_m"] + metrics["height_m"]
            add_check(
                "weapon_grip_origin_contract",
                metrics["min_z_m"] <= -0.04 and max_z >= target_height_m * 0.40,
                f"min_z={metrics['min_z_m']}m (pommel), max_z={round(max_z, 4)}m (tip/head); origin must sit inside grip",
            )
        else:
            add_check(
                "ground_pivot_z0",
                abs(metrics["min_z_m"]) <= 0.05,
                f"min_z={metrics['min_z_m']}m",
            )

    if require_rig:
        add_check("has_armature", metrics["armatures"] >= 1, f"armatures={metrics['armatures']}")
        add_check("min_bone_count", metrics["bone_count"] >= 12, f"bones={metrics['bone_count']}")
        add_check(
            "zero_weight_verts",
            metrics["zero_weight_pct"] <= 0.5,
            f"zero_weight_verts={metrics['zero_weight_verts']} ({metrics['zero_weight_pct']}%)",
        )
        add_check(
            "normalized_weights",
            metrics["unnormalized_verts"] == 0,
            f"unnormalized_verts={metrics['unnormalized_verts']}",
            severity="WARN",
        )
        add_check(
            "max_4_influences",
            metrics["over_4_influences_verts"] == 0,
            f"over_4_influences_verts={metrics['over_4_influences_verts']}",
            severity="WARN",
        )

    hard_fail = any((not c["passed"]) and c["severity"] == "ERROR" for c in checks)
    warns = [c for c in checks if (not c["passed"]) and c["severity"] == "WARN"]

    return {
        "status": "FAIL" if hard_fail else ("PASS_WITH_WARNINGS" if warns else "PASS"),
        "checks": checks,
        "metrics": metrics,
    }


def evaluate_weapon_grip_gate(
    weapon_grip_world_cm: tuple[float, float, float],
    palm_center_world_cm: tuple[float, float, float],
    blade_dir_world: tuple[float, float, float],
    thumb_dir_world: tuple[float, float, float],
    weapon_length_cm: float,
    expected_length_cm: float,
    max_grip_error_cm: float = 8.0,
    min_thumb_dot: float = 0.30,
    edge_dir_world: tuple[float, float, float] | None = None,
    tiger_mouth_dir_world: tuple[float, float, float] | None = None,
) -> dict:
    """Gate 3.5 — Deterministic math contract for weapon-in-hand attachment across UE5/Godot/Three.js.

    Rejects:
    - Floating weapons or gripping the blade instead of the hilt (`grip_error_cm >= max_grip_error_cm`)
    - Reverse / icepick dagger grips where blade points away from thumb (`thumb_dot < min_thumb_dot`)
    - Oversized giant-weapon scale inheritance bugs (`length_ratio` outside [0.85, 1.15])
    """
    import math

    dx = weapon_grip_world_cm[0] - palm_center_world_cm[0]
    dy = weapon_grip_world_cm[1] - palm_center_world_cm[1]
    dz = weapon_grip_world_cm[2] - palm_center_world_cm[2]
    grip_error_cm = math.sqrt(dx * dx + dy * dy + dz * dz)

    def _norm(v: tuple[float, float, float]) -> tuple[float, float, float]:
        n = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
        return (v[0] / n, v[1] / n, v[2] / n) if n > 1e-6 else (0.0, 0.0, 0.0)

    b = _norm(blade_dir_world)
    t = _norm(thumb_dir_world)
    thumb_dot = b[0] * t[0] + b[1] * t[1] + b[2] * t[2]
    length_ratio = weapon_length_cm / max(expected_length_cm, 1e-6)

    checks = [
        {
            "name": "grip_in_palm_distance",
            "passed": grip_error_cm <= max_grip_error_cm,
            "severity": "ERROR",
            "detail": f"grip_error={grip_error_cm:.2f}cm (max={max_grip_error_cm:.1f}cm)",
        },
        {
            "name": "forward_thumb_grip_alignment",
            "passed": thumb_dot >= min_thumb_dot,
            "severity": "ERROR",
            "detail": f"dot(blade_dir, thumb_dir)={thumb_dot:.3f} (min={min_thumb_dot:.2f}; negative = reverse dagger grip)",
        },
        {
            "name": "physical_weapon_scale_ratio",
            "passed": 0.85 <= length_ratio <= 1.15,
            "severity": "ERROR",
            "detail": f"len={weapon_length_cm:.1f}cm vs expected={expected_length_cm:.1f}cm (ratio={length_ratio:.2f})",
        },
    ]
    if edge_dir_world is not None and tiger_mouth_dir_world is not None:
        e = _norm(edge_dir_world)
        tm = _norm(tiger_mouth_dir_world)
        edge_dot = e[0] * tm[0] + e[1] * tm[1] + e[2] * tm[2]
        checks.append(
            {
                "name": "forward_cutting_edge_alignment",
                "passed": edge_dot >= min_thumb_dot,
                "severity": "ERROR",
                "detail": f"dot(edge_dir, tiger_mouth_dir)={edge_dot:.3f} (min={min_thumb_dot:.2f}; negative = backward-facing axe/blade edge)",
            }
        )
    hard_fail = any(not c["passed"] for c in checks)
    return {
        "status": "FAIL" if hard_fail else "PASS",
        "passed": not hard_fail,
        "grip_error_cm": round(grip_error_cm, 2),
        "thumb_dot": round(thumb_dot, 3),
        "length_ratio": round(length_ratio, 3),
        "checks": checks,
    }


def evaluate_character_grounding_gate(
    lowest_boot_sole_z_cm: float,
    floor_top_z_cm: float,
    max_tolerance_cm: float = 3.0,
) -> dict:
    """Gate 3.5 — Hard grounding assertion for animated characters (rejects floating or sunk boots)."""
    err_cm = lowest_boot_sole_z_cm - floor_top_z_cm
    passed = abs(err_cm) <= max_tolerance_cm
    state = "FLUSH" if passed else ("FLOATING" if err_cm > 0 else "SUNK")
    return {
        "status": "PASS" if passed else "FAIL",
        "passed": passed,
        "state": state,
        "error_cm": round(err_cm, 2),
        "checks": [
            {
                "name": "character_boot_sole_grounding",
                "passed": passed,
                "severity": "ERROR",
                "detail": f"boot_sole_z={lowest_boot_sole_z_cm:.2f}cm vs floor={floor_top_z_cm:.2f}cm (err={err_cm:+.2f}cm, {state})",
            }
        ],
    }
