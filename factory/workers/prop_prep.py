"""gf prop-prep: a generated model -> a game prop. Image-to-3D gives 100k+ triangles and 30 MB of textures;
a prop on a battlefield needs a few thousand and 1024 webp. Meshoptimizer simplifies keeping UVs and normals."""
from __future__ import annotations

import json
import struct
import subprocess
from pathlib import Path
from typing import Callable

from factory.config import PATHS


def triangles(glb: Path) -> int:
    """Triangles of every indexed primitive (as generated models are), read from the GLB's JSON."""
    data = glb.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise ValueError(f"{glb}: not a GLB")
    size = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + size])
    acc = doc.get("accessors", [])
    total = 0
    for mesh in doc.get("meshes", []):
        for p in mesh.get("primitives", []):
            if "indices" in p:
                total += acc[p["indices"]]["count"] // 3
            elif "POSITION" in p.get("attributes", {}):
                total += acc[p["attributes"]["POSITION"]]["count"] // 3
    return total


def _run(cmd: list[str]) -> None:
    run = subprocess.run(cmd, env=PATHS.tool_env(), capture_output=True, text=True, timeout=900)
    if run.returncode != 0:
        raise RuntimeError(f"gltf-transform failed:\n{(run.stdout + run.stderr)[-1500:]}")


def prep(src: Path, dst: Path, tris: int = 8000, texture: int = 1024, run: Callable[[list[str]], None] = _run) -> dict:
    """Write dst with about `tris` triangles and textures at most `texture` px; returns before / after."""
    before = triangles(src)
    ratio = min(1.0, tris / max(1, before))
    simplify = ratio < 0.95
    cmd = [str(PATHS.gltf_transform_bin), "optimize", str(src), str(dst), "--compress", "false", "--texture-compress", "webp",
           "--texture-size", str(texture), "--weld", "true", "--simplify", "true" if simplify else "false",
           "--simplify-ratio", f"{ratio:.3g}", "--simplify-error", "0.01"]
    dst.parent.mkdir(parents=True, exist_ok=True)
    run(cmd)
    if not dst.exists():
        raise RuntimeError(f"gltf-transform wrote no {dst}")
    return {"out": str(dst), "tris_before": before, "tris": triangles(dst), "bytes": dst.stat().st_size}
