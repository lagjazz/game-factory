"""Specialty Local Workers:
- WF-02: Pixel-Art / Gaussian Splats & GLB Sprite Stacking (`GF_PIXEL_SPLAT_DIR`)
- WF-07: Cutscene & Trailer Video (`GF_CUTSCENE_DIR`)
- Facial ARKit 52 Blendshape Audit (checks rigged GLB morph targets against standard ARKit 52)
"""
from __future__ import annotations

import json
from pathlib import Path

from pygltflib import GLTF2

from factory.config import PATHS

PIXEL_SPLAT_DIR = PATHS.pixel_splat_dir
CUTSCENE_DIR = PATHS.cutscene_pipeline_dir

ARKIT_CORE_BLENDSHAPES = {
    "eyeBlinkLeft",
    "eyeBlinkRight",
    "jawOpen",
    "mouthSmileLeft",
    "mouthSmileRight",
    "mouthFrownLeft",
    "mouthFrownRight",
    "browInnerUp",
    "browDownLeft",
    "browDownRight",
    "cheekPuff",
    "mouthFunnel",
    "mouthPucker",
}


def inspect_specialty_backends() -> dict:
    """Report availability of WF-02 Pixel-Splats and WF-07 cutscene video local toolchains."""
    return {
        "pixel_splats": {
            "available": PIXEL_SPLAT_DIR.exists(),
            "path": str(PIXEL_SPLAT_DIR),
            "workflow": "WF-02 (Crucible SDF pixel splats & GLB sprite stacking)",
        },
        "cutscene_video": {
            "available": CUTSCENE_DIR.exists(),
            "path": str(CUTSCENE_DIR),
            "workflow": "WF-07 (Qwen-Image-Edit -> MiniMax H3 / LTX-2 -> SeedVR2)",
        },
    }


def audit_arkit_blendshapes(glb_path: Path) -> dict:
    """Check whether a character GLB carries ARKit-compatible facial morph targets (Shape Keys)."""
    gltf = GLTF2().load(str(glb_path))
    found_targets: set[str] = set()
    for mesh in gltf.meshes or []:
        extras = mesh.extras or {}
        if isinstance(extras, dict) and isinstance(extras.get("targetNames"), list):
            found_targets.update(str(x) for x in extras["targetNames"])
    matched = sorted(found_targets & ARKIT_CORE_BLENDSHAPES)
    missing = sorted(ARKIT_CORE_BLENDSHAPES - found_targets)
    return {
        "glb": str(glb_path),
        "total_morph_targets": len(found_targets),
        "arkit_core_matched": len(matched),
        "arkit_core_total": len(ARKIT_CORE_BLENDSHAPES),
        "ready_for_lipsync": len(matched) >= 6,
        "missing_core": missing,
    }
