"""Bought Unreal packs that hold only .uasset files -> FBX, through our own UE 5.9 (headless, no GPU).

The pack is copied into a throw-away UE project, where its assets keep the /Game/... paths they reference each other
by; a Python script inside the editor exports every animation (and with meshes=True every skeletal mesh) to FBX in the
same folders. Motions on the Unreal Mannequin then go through gf ue-anim; characters through gf ue-mixamo.

Assets saved by a newer Unreal than 5.9 cannot be read; older ones (UE4, 5.0-5.8) can.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

from factory.config import PATHS

UE_SCRIPT = r'''
import json, os, fnmatch
import unreal

JOB = json.loads(%(job)r)
reg = unreal.AssetRegistryHelpers.get_asset_registry()
reg.search_all_assets(True)
kinds = {"AnimSequence": unreal.AnimSequenceExporterFBX}
if JOB["meshes"]:
    kinds["SkeletalMesh"] = unreal.SkeletalMeshExporterFBX
done, failed, skeletons = [], [], {}
for data in reg.get_assets_by_path(JOB["root"], recursive=True):
    kind = str(data.asset_class_path.asset_name)
    if kind not in kinds:
        continue
    path = str(data.package_name)
    if not fnmatch.fnmatch(path.rsplit("/", 1)[-1].lower(), JOB["match"]):
        continue
    out = os.path.join(JOB["out"], path[len(JOB["root"]):].lstrip("/") + ".fbx")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    try:
        obj = data.get_asset()
        skel = obj.get_editor_property("skeleton")
        if skel:
            skeletons[skel.get_path_name()] = skeletons.get(skel.get_path_name(), 0) + 1
        task = unreal.AssetExportTask()
        task.object, task.filename, task.exporter = obj, out, kinds[kind]()
        task.automated, task.prompt, task.replace_identical = True, False, True
        opts = unreal.FbxExportOption()
        opts.set_editor_property("collision", False)
        task.options = opts
        ok = unreal.Exporter.run_asset_export_task(task) and os.path.exists(out)
        (done if ok else failed).append({"asset": path, "kind": kind, "fbx": out} if ok else {"asset": path, "error": "export said no"})
    except Exception as exc:
        failed.append({"asset": path, "error": str(exc)[:300]})
with open(JOB["report"], "w") as f:
    json.dump({"done": done, "failed": failed, "skeletons": skeletons}, f)
'''


def content_root(src: Path) -> tuple[Path, bool]:
    """Where the pack's assets start: (folder, is_content). A pack with its own Content/ copies that folder's insides;
    one without copies the folder itself (the usual Marketplace zip: Launcher/..., CoverAnimsetPro/...)."""
    if not src.is_dir():
        raise FileNotFoundError(src)
    if src.name == "Content":
        return src, True
    if (src / "Content").is_dir():
        return src / "Content", True
    if not any(src.rglob("*.uasset")):
        raise FileNotFoundError(f"no .uasset files under {src}")
    return src, False


def stage(src: Path, project: Path, under: str = "") -> str:
    """Copy the pack into project/Content; return the /Game path its assets now live under."""
    root, is_content = content_root(src)
    under = under.strip("/")
    if is_content:
        dest = project / "Content" / under if under else project / "Content"
        game = "/Game" + (f"/{under}" if under else "")
    else:
        name = under or root.name
        dest = project / "Content" / name
        game = f"/Game/{name}"
    if project.exists():
        shutil.rmtree(project)  # a work folder of ours only: never the pack
    shutil.copytree(root, dest, ignore=shutil.ignore_patterns("*.uproject", "Intermediate", "Saved", "DerivedDataCache"))
    return game


def export(src: Path, out_dir: Path, under: str = "", match: str = "*", meshes: bool = False, timeout: int = 3600,
           work_root: Path | None = None) -> dict[str, Any]:
    """Every animation (and skeletal mesh with meshes=True) in the pack -> out_dir/<same folders>/<name>.fbx."""
    from factory.adapters.ue5_adapter import run_ue5_python

    work = (work_root or PATHS.data_root / "cache" / "ue-export") / (under.strip("/").replace("/", "_") or src.name)
    project = work / "project"
    game = stage(src, project, under)
    out_dir.mkdir(parents=True, exist_ok=True)
    report = work / "report.json"
    report.unlink(missing_ok=True)
    job = json.dumps({"root": game, "out": str(out_dir.resolve()), "match": match.lower(), "meshes": meshes, "report": str(report)})
    run = run_ue5_python(UE_SCRIPT % {"job": job}, work / "ue.log", project_dir=project, timeout=timeout)
    if not report.exists():
        raise RuntimeError(f"Unreal wrote no report (exit {run['returncode']}); see {work / 'ue.log'}")
    got = json.loads(report.read_text(encoding="utf-8"))
    shutil.rmtree(project, ignore_errors=True)
    return {"exported": len(got["done"]), "failed": got["failed"], "skeletons": got["skeletons"], "out": str(out_dir), "log": str(work / "ue.log")}
