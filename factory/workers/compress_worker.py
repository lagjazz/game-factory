"""Dual-engine GLB runtime compression worker:
- Godot 4.7 target: gltf-transform (Draco geometry + KTX2 BasisU textures) — stock Godot 4 natively supports Draco + KTX2.
- Three.js / WebGPU target: gltfpack (Meshopt geometry+animation+skinning + KTX2 BasisU + -kn socket preservation).
"""
from __future__ import annotations

import subprocess
import time
from pathlib import Path

from factory.config import PATHS


def compress_for_godot(
    src_glb: Path,
    dst_glb: Path,
    tex_size: int = 1024,
    use_ktx2: bool = False,
    simplify_ratio: float | None = None,
) -> dict:
    """Optimize & compress GLB for stock Godot 4.7 runtime & editor import.

    Empirically verified 2026-12-09 on Godot 4.7.2: stock Godot's GLTFDocument rejects
    KHR_draco_mesh_compression (ERR_PARSE_ERROR code=43) without a custom GDExtension.
    Using gltf-transform optimize (dedup/prune/weld/quantize) + WebP textures (1024px)
    loads cleanly in both runtime GLTFDocument and Editor (which auto-compresses to VRAM BC7/ASTC).
    """
    t0 = time.time()
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    env = PATHS.tool_env()

    cmd = [
        str(PATHS.gltf_transform_bin),
        "optimize",
        str(src_glb),
        str(dst_glb),
        "--compress",
        "false",
        "--texture-size",
        str(tex_size),
        "--texture-compress",
        "ktx2" if (use_ktx2 and PATHS.toktx_bin.exists()) else "webp",
    ]

    if simplify_ratio is not None and 0.05 < simplify_ratio < 1.0:
        cmd += ["--simplify", "true", "--simplify-ratio", f"{simplify_ratio:.3f}"]
    else:
        cmd += ["--simplify", "false"]

    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=300)
    if proc.returncode != 0:
        raise RuntimeError(
            f"gltf-transform (Godot) failed (rc={proc.returncode}):\n"
            f"{(proc.stdout + proc.stderr)[-2000:]}"
        )

    in_bytes = src_glb.stat().st_size
    out_bytes = dst_glb.stat().st_size
    return {
        "target_engine": "godot",
        "tool": "gltf-transform",
        "geometry_codec": "quantized",
        "texture_codec": "ktx2" if (use_ktx2 and PATHS.toktx_bin.exists()) else "webp",
        "tex_size": tex_size,
        "input_bytes": in_bytes,
        "output_bytes": out_bytes,
        "ratio": round(out_bytes / max(in_bytes, 1), 4),
        "saved_pct": round((1.0 - out_bytes / max(in_bytes, 1)) * 100.0, 1),
        "elapsed_s": round(time.time() - t0, 2),
        "output": str(dst_glb),
    }


def compress_for_threejs(
    src_glb: Path,
    dst_glb: Path,
    tex_size: int = 1024,
    use_ktx2: bool = True,
    simplify_ratio: float | None = None,
    keep_named_nodes: bool = True,
) -> dict:
    """Optimize & compress GLB for Three.js / WebGPU (Meshopt + KTX2 + socket node preservation)."""
    t0 = time.time()
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    env = PATHS.tool_env()

    # Use gltf-transform with Meshopt + KTX2 (via native toktx v4.4.2) so both geometry/animations
    # and GPU-compressed BasisU textures are generated reliably on Linux without WASM BasisU limits.
    cmd = [
        str(PATHS.gltf_transform_bin),
        "optimize",
        str(src_glb),
        str(dst_glb),
        "--compress",
        "meshopt",
        "--texture-size",
        str(tex_size),
    ]
    if keep_named_nodes:
        cmd += ["--join", "false", "--flatten", "false"]

    if use_ktx2 and PATHS.toktx_bin.exists():
        cmd += ["--texture-compress", "ktx2"]
    else:
        cmd += ["--texture-compress", "webp"]

    if simplify_ratio is not None and 0.05 < simplify_ratio < 1.0:
        cmd += ["--simplify", "true", "--simplify-ratio", f"{simplify_ratio:.3f}"]
    else:
        cmd += ["--simplify", "false"]

    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=300)
    if proc.returncode != 0:
        raise RuntimeError(
            f"gltf-transform (Three.js Meshopt) failed (rc={proc.returncode}):\n"
            f"{(proc.stdout + proc.stderr)[-2000:]}"
        )

    in_bytes = src_glb.stat().st_size
    out_bytes = dst_glb.stat().st_size
    return {
        "target_engine": "threejs",
        "tool": "gltf-transform",
        "geometry_codec": "meshopt",
        "texture_codec": "ktx2" if (use_ktx2 and PATHS.toktx_bin.exists()) else "webp",
        "tex_size": tex_size,
        "input_bytes": in_bytes,
        "output_bytes": out_bytes,
        "ratio": round(out_bytes / max(in_bytes, 1), 4),
        "saved_pct": round((1.0 - out_bytes / max(in_bytes, 1)) * 100.0, 1),
        "elapsed_s": round(time.time() - t0, 2),
        "output": str(dst_glb),
    }
