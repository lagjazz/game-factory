"""Release Packager (`gf build --release`) — enforces Gate 6 commercial license & audit gate,
packages distributable build archive, and writes SHA256 release_manifest.json.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import time
from pathlib import Path

from factory.adapters.ue5_adapter import build_ue5_package
from factory.orchestrator.auditor import audit_project


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def build_release_package(
    project_dir: Path,
    out_dir: Path,
    engine: str = "godot",
    strict_release: bool = True,
) -> dict:
    """Gate 6 Release Builder: audits project first, then packages & hashes deliverable."""
    t0 = time.time()
    audit = audit_project(project_dir, release_mode=strict_release)
    if audit["status"] != "PASS":
        return {
            "status": "BLOCKED_BY_AUDIT",
            "audit": audit,
            "elapsed_s": round(time.time() - t0, 2),
        }

    out_dir.mkdir(parents=True, exist_ok=True)
    archive_info: dict = {}

    if engine == "godot":
        tar_base = out_dir / f"{project_dir.name}_godot_release"
        archive_path = Path(shutil.make_archive(str(tar_base), "gztar", root_dir=str(project_dir)))
        archive_info = {
            "engine": "godot-4.7",
            "archive": str(archive_path),
            "size_bytes": archive_path.stat().st_size,
            "sha256": _sha256(archive_path),
        }
    elif engine == "ue5":
        uprojects = list(project_dir.glob("*.uproject"))
        if not uprojects:
            raise FileNotFoundError(f"No .uproject found in {project_dir}")
        archive_info = build_ue5_package(uprojects[0], out_dir / "ue5_build")
    else:
        raise ValueError(f"Unsupported release engine: {engine}")

    manifest = {
        "schema_version": "1.0",
        "project": project_dir.name,
        "built_at": int(time.time()),
        "strict_release": strict_release,
        "audit_status": audit["status"],
        "deliverable": archive_info,
        "elapsed_s": round(time.time() - t0, 2),
    }
    manifest_path = out_dir / "release_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    manifest["manifest_path"] = str(manifest_path)
    return manifest
