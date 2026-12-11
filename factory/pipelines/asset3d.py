"""End-to-end WF-03 (Static 3D) & WF-04 (Rigged 3D) deterministic pipeline orchestrator."""
from __future__ import annotations

import json
import shutil
import time
from pathlib import Path

from factory.config import PATHS
from factory.qa.gate_3d import evaluate_3d_asset
from factory.qa.gate_asset_quality import evaluate_asset_quality
from factory.qa.visual_critic import critique_render
from factory.registry.manifest import AssetRegistry
from factory.workers.blender_worker import (
    bake_high_to_low,
    canonicalize_weapon_glb,
    normalize_glb,
    render_contact_sheet,
)
from factory.workers.compress_worker import compress_for_godot, compress_for_threejs
from factory.workers.generate_worker import generate_3d_from_image
from factory.workers.mesh_worker import (
    decimate_preserve_uv,
    generate_coacd_collider,
    repair_watertight,
    retopo_quadwild,
)
from factory.workers.rig_worker import run_rig


def process_3d_asset(spec: dict, work_root: Path | None = None) -> dict:
    """Execute full deterministic 3D asset pipeline from a validated AssetSpec dict."""
    t0 = time.time()
    asset_id = spec["asset_id"]

    base = work_root or (PATHS.data_root / "staging" / asset_id)
    raw_dir = base / "raw"
    stage_dir = base / "stage"
    runtime_dir = base / "runtime"
    qa_dir = base / "qa"
    for d in (raw_dir, stage_dir, runtime_dir, qa_dir):
        d.mkdir(parents=True, exist_ok=True)

    log: dict = {"asset_id": asset_id, "spec": spec, "steps": {}}

    # 0. Optional Image -> 3D Generation via Category-Routed Generator
    if spec.get("source_mesh"):
        src_mesh = Path(spec["source_mesh"]).resolve()
        if not src_mesh.exists():
            raise FileNotFoundError(f"Source mesh not found: {src_mesh}")
        raw_copy = raw_dir / src_mesh.name
        if not raw_copy.exists():
            shutil.copy2(src_mesh, raw_copy)
    elif spec.get("source_image"):
        ref_img = Path(spec["source_image"]).resolve()
        if not ref_img.exists():
            raise FileNotFoundError(f"Source image not found: {ref_img}")
        raw_copy = raw_dir / f"{asset_id}_generated.glb"
        log["steps"]["generate"] = generate_3d_from_image(
            ref_img,
            raw_copy,
            kind=spec["kind"],
            generator=spec.get("generator", "auto"),
            work_dir=stage_dir / "gen_work",
        )
    else:
        raise ValueError("AssetSpec must provide either source_mesh or source_image")

    cur_mesh = raw_copy

    # 1. Optional Repair
    repair_mode = spec.get("repair_mode", "light_clean")
    if repair_mode != "none":
        repaired = stage_dir / f"{asset_id}_repaired.glb"
        log["steps"]["repair"] = repair_watertight(cur_mesh, repaired, mode=repair_mode)
        cur_mesh = repaired

    # 2. Optional Retopo / Decimate
    retopo_mode = spec.get("retopo_mode", "none")
    tri_budget = int(spec.get("tri_budget", 15000))
    if retopo_mode == "qslim_preserve_uv":
        dec_out = stage_dir / f"{asset_id}_decimated.glb"
        log["steps"]["retopo"] = decimate_preserve_uv(cur_mesh, dec_out, target_faces=tri_budget)
        cur_mesh = dec_out
    elif retopo_mode == "quadwild":
        qw_out = stage_dir / f"{asset_id}_quadwild.glb"
        log["steps"]["retopo"] = retopo_quadwild(cur_mesh, qw_out)
        cur_mesh = qw_out

    # 3. Normalize (weapons use grip-centered canonicalization; other assets use ground pivot Z=0)
    target_h = float(spec.get("target_height_m", 1.78))
    is_weapon = spec.get("kind") == "weapon"
    norm_out = stage_dir / f"{asset_id}_normalized.glb"
    if is_weapon:
        log["steps"]["normalize"] = canonicalize_weapon_glb(
            cur_mesh,
            norm_out,
            target_length_m=target_h,
            grip_ratio=float(spec.get("weapon_grip_ratio", 0.18)),
            auto_orient=True,
            force_flip=bool(spec.get("weapon_force_flip", False)),
        )
    else:
        log["steps"]["normalize"] = normalize_glb(cur_mesh, norm_out, target_height_m=target_h)
    cur_mesh = norm_out

    # 3b. Optional High-to-Low Cycles Cage Bake (QSLIM + xatlas UV + Normal/BaseColor/Roughness)
    rig_backend = spec.get("rig_backend", "none")
    require_rig = rig_backend != "none"
    cur_tris = int(log["steps"]["normalize"].get("tris", 0))
    target_engine = spec.get("target_engine", "both")
    tex_size = int(spec.get("tex_size", 1024))
    if spec.get("bake_to_budget", False) and not require_rig and cur_tris > tri_budget:
        baked_out = stage_dir / f"{asset_id}_baked_low.glb"
        normal_space = "DIRECTX" if target_engine == "ue5" else "OPENGL"
        log["steps"]["cage_bake"] = bake_high_to_low(
            cur_mesh,
            baked_out,
            target_tris=tri_budget,
            tex_size=tex_size,
            normal_space=normal_space,
        )
        cur_mesh = baked_out
        cur_tris = int(log["steps"]["cage_bake"]["baked_tris"])

    # 4. Optional CoACD Convex Physics Collider
    if spec.get("generate_collider", True):
        col_out = runtime_dir / f"{asset_id}_collider.glb"
        log["steps"]["collider"] = generate_coacd_collider(
            cur_mesh,
            col_out,
            threshold=float(spec.get("coacd_threshold", 0.08)),
        )

    # 5. Optional Neural Auto-Rigging
    if require_rig:
        rig_out = stage_dir / f"{asset_id}_rigged.glb"
        log["steps"]["rig"] = run_rig(cur_mesh, rig_out, backend=rig_backend)
        cur_mesh = rig_out

    # 6. Target-Engine Runtime Compression
    simplify_ratio = None
    if cur_tris > tri_budget and retopo_mode == "none" and not require_rig and not spec.get("bake_to_budget", False):
        simplify_ratio = max(0.06, min(0.95, tri_budget / max(cur_tris, 1)))

    outputs: dict[str, str] = {}
    if target_engine in {"godot", "both"}:
        godot_out = runtime_dir / f"{asset_id}_godot.glb"
        log["steps"]["compress_godot"] = compress_for_godot(
            cur_mesh, godot_out, tex_size=tex_size, simplify_ratio=simplify_ratio
        )
        outputs["godot"] = str(godot_out)
    if target_engine in {"threejs", "both"}:
        web_out = runtime_dir / f"{asset_id}_threejs.glb"
        log["steps"]["compress_threejs"] = compress_for_threejs(
            cur_mesh, web_out, tex_size=tex_size, simplify_ratio=simplify_ratio
        )
        outputs["threejs"] = str(web_out)
    if target_engine not in {"godot", "threejs", "both"}:
        raw_runtime = runtime_dir / f"{asset_id}.glb"
        shutil.copy2(cur_mesh, raw_runtime)
        outputs[target_engine] = str(raw_runtime)

    # 7. Deterministic Gate 2 QA + Cycles Visual Sheet (inspect compressed Godot/runtime asset if static)
    qa_target = Path(outputs.get("godot", outputs.get("threejs", str(cur_mesh)))) if not require_rig else cur_mesh
    qa_report = evaluate_3d_asset(
        qa_target,
        tri_budget=tri_budget,
        target_height_m=target_h,
        require_rig=require_rig,
        require_uv=(repair_mode in {"none", "light_clean"} and retopo_mode != "quadwild"),
        is_weapon=is_weapon,
    )
    quality = evaluate_asset_quality(cur_mesh, metallic=is_weapon)
    qa_report["quality"] = quality
    if not quality["passed"]:
        qa_report["status"] = "FAIL"
    sheet_png = qa_dir / f"{asset_id}_qa.png"
    # Render cur_mesh (pre-KTX2 PNG textures) because Blender's glTF importer does not decode KTX2
    render_contact_sheet(cur_mesh, sheet_png, mode="pose_test" if require_rig else "4view")
    qa_report["contact_sheet"] = str(sheet_png)

    if spec.get("run_visual_critic", True):
        desc = spec.get("description") or f"{spec['kind']} asset '{asset_id}'"
        qa_report["visual_critic"] = critique_render(
            sheet_png,
            asset_description=desc,
            mode="pose_test" if require_rig else "4view",
        )

    log["qa"] = qa_report
    log["outputs"] = outputs
    log["total_elapsed_s"] = round(time.time() - t0, 2)

    report_json = qa_dir / f"{asset_id}_pipeline_report.json"
    report_json.write_text(json.dumps(log, indent=2, ensure_ascii=False), encoding="utf-8")

    # 8. Update Asset Registry
    reg = AssetRegistry(PATHS.data_root / "staging" / "manifest.json")
    status = "REVIEW" if qa_report["status"] in {"PASS", "PASS_WITH_WARNINGS"} else "FAILED"
    reg.upsert(
        asset_id,
        {
            "kind": spec["kind"],
            "status": status,
            "source": str(raw_copy),
            "runtime": outputs,
            "qa_status": qa_report["status"],
            "contact_sheet": str(sheet_png),
            "license_tier": spec.get("license_tier", "commercial_safe"),
        },
    )
    return log
