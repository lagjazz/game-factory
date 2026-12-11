"""Unified local neural auto-rigging worker with GPU0 locking:
- mia_v2: Make-It-Animatable v2 (fast <15s humanoid Mixamo 52-bone rig)
- skintokens: VAST-AI SkinTokens / TokenRig (MIT, GRPO RL, universal skeleton + discrete skin weights)
- mia_skintokens_hybrid: MIA v2 Mixamo skeleton + SkinTokens --use_skeleton --use_transfer skin weights
- unirig: VAST-AI UniRig (SIGGRAPH '25 fallback)
"""
from __future__ import annotations

import subprocess
import tempfile
import time
from pathlib import Path

from factory.config import PATHS
from factory.scheduler.gpu_lock import acquire_gpu0
from factory.workers.blender_worker import _run_blender_script

_RESTORE_NAMES_SCRIPT = """
import bpy, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
ref_glb, target_glb = argv[0], argv[1]

# 1. Read reference Mixamo bone head positions (normalized to bbox)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=ref_glb)
ref_arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
ref_bones = []
if ref_arm:
    for b in ref_arm.data.bones:
        h = ref_arm.matrix_world @ b.head_local
        ref_bones.append((b.name, Vector((h.x, h.y, h.z))))

def norm_pts(items):
    if not items:
        return []
    xs = [p.x for _, p in items]; ys = [p.y for _, p in items]; zs = [p.z for _, p in items]
    mn = Vector((min(xs), min(ys), min(zs)))
    span = max(max(xs)-min(xs), max(ys)-min(ys), max(zs)-min(zs), 1e-6)
    return [(n, (p - mn) / span) for n, p in items]

ref_norm = norm_pts(ref_bones)

# 2. Load target SkinTokens GLB and match each bone by nearest normalized head position
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=target_glb)
tgt_arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
if tgt_arm and ref_norm:
    tgt_bones = [(b.name, tgt_arm.matrix_world @ b.head_local) for b in tgt_arm.data.bones]
    tgt_norm = norm_pts(tgt_bones)
    used = set()
    rename_map = {}
    for tname, tp in tgt_norm:
        best_n, best_d = None, 1e9
        for rname, rp in ref_norm:
            if rname in used:
                continue
            d = (tp - rp).length
            if d < best_d:
                best_d, best_n = d, rname
        if best_n:
            used.add(best_n)
            rename_map[tname] = best_n
    # Two-phase rename to avoid collisions
    for b in tgt_arm.data.bones:
        if b.name in rename_map:
            b.name = "__tmp_" + b.name
    for o in bpy.data.objects:
        if o.type == "MESH":
            for vg in o.vertex_groups:
                if vg.name in rename_map:
                    vg.name = "__tmp_" + vg.name
    for b in tgt_arm.data.bones:
        orig = b.name.removeprefix("__tmp_")
        if orig in rename_map:
            b.name = rename_map[orig]
    for o in bpy.data.objects:
        if o.type == "MESH":
            for vg in o.vertex_groups:
                orig = vg.name.removeprefix("__tmp_")
                if orig in rename_map:
                    vg.name = rename_map[orig]
    bpy.ops.export_scene.gltf(filepath=target_glb, export_format="GLB", export_yup=True)
"""


def _restore_bone_names_from_reference(ref_glb: Path, target_glb: Path) -> None:
    _run_blender_script(_RESTORE_NAMES_SCRIPT, [str(ref_glb), str(target_glb)], timeout=120)


def run_rig(
    src_glb: Path,
    dst_glb: Path,
    backend: str = "mia_v2",
    rig_json: Path | None = None,
    no_fingers: bool = False,
    use_postprocess: bool = False,
) -> dict:
    """Run local neural auto-rigging on GPU0 under cross-process lock."""
    src_glb, dst_glb = Path(src_glb).resolve(), Path(dst_glb).resolve()  # the backends run in their own folders
    t0 = time.time()
    dst_glb.parent.mkdir(parents=True, exist_ok=True)

    with acquire_gpu0(job_name=f"rig:{backend}:{src_glb.name}"):
        env = PATHS.tool_env(gpu_id="0")

        if backend == "mia_v2":
            cmd = [
                str(PATHS.rig_env_python),
                str(PATHS.mia_script),
                str(src_glb),
                str(dst_glb),
            ]
            if rig_json:
                cmd += ["--rig-json", str(rig_json)]
            if no_fingers:
                cmd.append("--no-fingers")
            proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=300)
            if proc.returncode != 0:
                raise RuntimeError(f"MIA v2 failed:\n{(proc.stdout + proc.stderr)[-2000:]}")

        elif backend == "skintokens":
            cmd = [
                str(PATHS.skintokens_python),
                "demo.py",
                "--input",
                str(src_glb),
                "--output",
                str(dst_glb),
                "--use_transfer",
            ]
            if use_postprocess:
                cmd.append("--use_postprocess")
            proc = subprocess.run(
                cmd,
                cwd=str(PATHS.skintokens_dir),
                env=env,
                capture_output=True,
                text=True,
                timeout=360,
            )
            if proc.returncode != 0:
                raise RuntimeError(f"SkinTokens failed:\n{(proc.stdout + proc.stderr)[-2000:]}")

        elif backend == "mia_skintokens_hybrid":
            with tempfile.TemporaryDirectory(prefix="gf_hybrid_rig_") as td:
                mia_tmp = Path(td) / "mia_skeleton.glb"
                cmd1 = [
                    str(PATHS.rig_env_python),
                    str(PATHS.mia_script),
                    str(src_glb),
                    str(mia_tmp),
                ]
                if rig_json:
                    cmd1 += ["--rig-json", str(rig_json)]
                if no_fingers:
                    cmd1.append("--no-fingers")
                p1 = subprocess.run(cmd1, env=env, capture_output=True, text=True, timeout=300)
                if p1.returncode != 0:
                    raise RuntimeError(f"Hybrid stage 1 (MIA v2) failed:\n{(p1.stdout + p1.stderr)[-2000:]}")

                cmd2 = [
                    str(PATHS.skintokens_python),
                    "demo.py",
                    "--input",
                    str(mia_tmp),
                    "--output",
                    str(dst_glb),
                    "--use_skeleton",
                    "--use_transfer",
                ]
                if use_postprocess:
                    cmd2.append("--use_postprocess")
                p2 = subprocess.run(
                    cmd2,
                    cwd=str(PATHS.skintokens_dir),
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=360,
                )
                if p2.returncode != 0:
                    raise RuntimeError(
                        f"Hybrid stage 2 (SkinTokens --use_skeleton) failed:\n{(p2.stdout + p2.stderr)[-2000:]}"
                    )

                # Restore standard Mixamo bone/vertex-group names from MIA v2 skeleton
                # (SkinTokens --use_skeleton renames bones to bone_0..bone_N on export).
                _restore_bone_names_from_reference(mia_tmp, dst_glb)

        elif backend == "unirig":
            cmd = [
                str(PATHS.rig_env_python),
                str(PATHS.unirig_script),
                str(src_glb),
                str(dst_glb),
            ]
            if rig_json:
                cmd += ["--rig-json", str(rig_json)]
            proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=420)
            if proc.returncode != 0:
                raise RuntimeError(f"UniRig failed:\n{(proc.stdout + proc.stderr)[-2000:]}")

        else:
            raise ValueError(f"Unknown rig backend: {backend}")

    return {
        "backend": backend,
        "elapsed_s": round(time.time() - t0, 2),
        "input": str(src_glb),
        "output": str(dst_glb),
        "output_bytes": dst_glb.stat().st_size if dst_glb.exists() else 0,
    }
