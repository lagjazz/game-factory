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
