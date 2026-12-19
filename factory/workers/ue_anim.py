"""Motions on the Unreal Mannequin skeleton (UE4 or UE5 FBX, e.g. bought mocap packs or gf ue-export output), or on
NVIDIA Kimodo's SOMA skeleton (its BVH: text-to-motion made here) -> FBX on
Mixamo bone names with a T-pose rest, so gf web-char plays them on any Mixamo character (ue_anim_blender.py).

The baker moves a clip over as each bone's turn away from its rest pose, and expects that rest to be Mixamo's T-pose
with every bone pointing at its child. So each clip gets the rest pose gf ue-mixamo gives characters (arms level,
legs straight, bones aimed at their children) while every bone keeps exactly where it was in every frame.
"""
from __future__ import annotations

import fnmatch
import json
import tempfile
from pathlib import Path
from typing import Any

from factory.workers.blender_worker import _run_blender_script

_BLENDER = Path(__file__).with_name("ue_anim_blender.py")


def clip_files(src: Path, match: str = "*") -> list[Path]:
    """One FBX or BVH, or every one under a folder whose name fits the shell pattern (e.g. "*_IP*": in-place clips
    only). BVH: Kimodo's motions on its SOMA skeleton (kimodo_gen --bvh --bvh_standard_tpose)."""
    if src.is_file():
        return [src]
    if not src.is_dir():
        raise FileNotFoundError(src)
    return sorted(p for p in src.rglob("*") if p.suffix.lower() in (".fbx", ".bvh") and fnmatch.fnmatch(p.name.lower(), match.lower()))


def convert(src: Path, out_dir: Path, match: str = "*", batch: int = 40) -> dict[str, Any]:
    """Every clip in src -> out_dir/<same name>.fbx, folders kept. Returns clips done, failures, frames."""
    files = clip_files(src, match)
    if not files:
        raise FileNotFoundError(f"no .fbx under {src} like {match!r}")
    root = src if src.is_dir() else src.parent
    jobs = [{"src": str(f), "dst": str(out_dir / f.relative_to(root).with_suffix(".fbx"))} for f in files]
    done: list[dict[str, Any]] = []
    failed: list[dict[str, str]] = []
    with tempfile.TemporaryDirectory(prefix="gf_ueanim_") as tmp:
        for i in range(0, len(jobs), batch):  # one Blender for many clips: starting Blender costs more than a clip
            part = jobs[i : i + batch]
            report = Path(tmp) / f"report_{i}.json"
            job_file = Path(tmp) / f"job_{i}.json"
            job_file.write_text(json.dumps({"clips": part, "report": str(report)}), encoding="utf-8")
            out = _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [str(job_file), str(Path(__file__).parent)], timeout=60 * len(part) + 120)
            if not report.exists():
                raise RuntimeError(f"the Blender step wrote no report:\n{(out or '')[-1500:]}")
            got = json.loads(report.read_text(encoding="utf-8"))
            done += got["done"]
            failed += got["failed"]
    return {"clips": len(done), "failed": failed, "frames": sum(d["frames"] for d in done), "out": str(out_dir)}
