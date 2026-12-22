"""Bought Unreal packs that hold only .uasset files -> FBX, through our own UE 5.9 (headless, no GPU).

The pack is copied into a throw-away UE project, where its assets keep the /Game/... paths they reference each other
by; a Python script inside the editor exports every animation to FBX in the same folders. With meshes=True it exports
every static and skeletal mesh too, the textures their materials use (TGA) and ue_meta.json, which gf unity-model reads
to dress a mesh. Motions on the Unreal Mannequin then go through gf ue-anim; characters through gf ue-mixamo.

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
    kinds["StaticMesh"] = unreal.StaticMeshExporterFBX
done, failed, skeletons, materials, colors, slots = [], [], {}, {}, {}, {}
DEPS = unreal.AssetRegistryDependencyOptions(include_soft_package_references=True, include_hard_package_references=True,
                                             include_searchable_names=False, include_soft_management_references=False,
                                             include_hard_management_references=False)
saved = {}


def rel(path):
    return path[len(JOB["root"]):].lstrip("/")


def save_texture(tex):
    # a texture once, as TGA beside the meshes, in its own folder; returns its path inside the output
    path = str(tex.get_outer().get_name()) if tex.get_outer() else tex.get_path_name().split(".")[0]
    if path in saved:
        return saved[path]
    # 16-bit sources (many normal maps) cannot be written as TGA: those come out as PNG
    saved[path] = None
    for ext, exporter in ((".tga", unreal.TextureExporterTGA), (".png", unreal.TextureExporterPNG)):
        out = rel(path) + ext
        task = unreal.AssetExportTask()
        task.object, task.filename, task.exporter = tex, os.path.join(JOB["out"], out), exporter()
        task.automated, task.prompt, task.replace_identical = True, False, True
        os.makedirs(os.path.dirname(task.filename), exist_ok=True)
        if unreal.Exporter.run_asset_export_task(task) and os.path.exists(task.filename):
            saved[path] = out
            break
    return saved[path]


def textures_of(mat):
    # (parameter name, texture) a material shows: an instance's own, else every texture its material uses
    found = []
    if isinstance(mat, unreal.MaterialInstance):
        for v in mat.get_editor_property("texture_parameter_values") or []:
            if v.parameter_value:
                found.append((str(v.parameter_info.name), v.parameter_value))
        for v in mat.get_editor_property("vector_parameter_values") or []:
            if str(v.parameter_info.name).lower() in ("color", "basecolor", "tint", "diffusecolor"):
                c = v.parameter_value
                colors[mat.get_name()] = [c.r, c.g, c.b, c.a]
    if not found:
        # without a GPU nothing is compiled, so ask which texture packages the material (and its parents) load
        seen, todo = set(), [mat.get_outer().get_name()]
        while todo:
            pkg = todo.pop()
            for dep in reg.get_dependencies(pkg, DEPS) or []:
                dep = str(dep)
                if dep in seen or not dep.startswith("/Game"):
                    continue
                seen.add(dep)
                obj = unreal.EditorAssetLibrary.load_asset(dep)
                if isinstance(obj, unreal.Texture2D):
                    found.append((obj.get_name(), obj))
                elif isinstance(obj, unreal.MaterialInterface):
                    todo.append(dep)
    return found


def describe(mat):
    name = mat.get_name()
    if name in materials:
        return name
    out = []
    for param, tex in textures_of(mat):
        if not isinstance(tex, unreal.Texture2D):
            continue
        f = save_texture(tex)
        if f:
            out.append({"param": param or tex.get_name(), "file": f, "srgb": bool(tex.get_editor_property("srgb")),
                        "normal": tex.get_editor_property("compression_settings") == unreal.TextureCompressionSettings.TC_NORMALMAP})
    materials[name] = out
    return name


for data in reg.get_assets_by_path(JOB["root"], recursive=True):
    kind = str(data.asset_class_path.asset_name)
    if kind not in kinds:
        continue
    path = str(data.package_name)
    if not fnmatch.fnmatch(path.rsplit("/", 1)[-1].lower(), JOB["match"]):
        continue
    out = os.path.join(JOB["out"], rel(path) + ".fbx")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    try:
        obj = data.get_asset()
        if kind != "StaticMesh":
            skel = obj.get_editor_property("skeleton")
            if skel:
                skeletons[skel.get_path_name()] = skeletons.get(skel.get_path_name(), 0) + 1
        task = unreal.AssetExportTask()
        task.object, task.filename, task.exporter = obj, out, kinds[kind]()
        task.automated, task.prompt, task.replace_identical = True, False, True
        opts = unreal.FbxExportOption()
        opts.set_editor_property("collision", False)
        opts.set_editor_property("level_of_detail", False)
        task.options = opts
        ok = unreal.Exporter.run_asset_export_task(task) and os.path.exists(out)
        (done if ok else failed).append({"asset": path, "kind": kind, "fbx": out} if ok else {"asset": path, "error": "export said no"})
        if ok and kind != "AnimSequence":
            mats = obj.get_editor_property("static_materials" if kind == "StaticMesh" else "materials")
            slots[rel(path) + ".fbx"] = {str(m.get_editor_property("material_slot_name")): describe(m.get_editor_property("material_interface"))
                                          for m in mats if m.get_editor_property("material_interface")}
    except Exception as exc:
        failed.append({"asset": path, "error": str(exc)[:300]})
if JOB["textures"]:
    for data in reg.get_assets_by_path(JOB["root"], recursive=True):
        if str(data.asset_class_path.asset_name) != "Texture2D":
            continue
        path = str(data.package_name)
        if not fnmatch.fnmatch(path.rsplit("/", 1)[-1].lower(), JOB["match"]):
            continue
        try:
            f = save_texture(data.get_asset())
            (done if f else failed).append({"asset": path, "kind": "Texture2D", "tga": f} if f else {"asset": path, "error": "neither tga nor png export would write it"})
        except Exception as exc:
            failed.append({"asset": path, "error": str(exc)[:300]})
with open(JOB["report"], "w") as f:
    json.dump({"done": done, "failed": failed, "skeletons": skeletons, "materials": materials, "colors": colors, "slots": slots}, f)
'''


ALBEDO_WORDS = ("albedo", "diffuse", "basecolor", "base_color", "color", "diff", "_d", "_bc", "_c", "_alb")
STRONG_ALBEDO = ("albedo", "diffuse", "basecolor", "base_color", "_dif", "_d", "_bc", "_alb")
# sRGB maps that are not colour: masks blend layers, spec/tint/dirt modulate. Painted on they look like noise.
NOT_ALBEDO_IN = ("mask", "msak", "spec", "tint", "dirt", "occlusion", "rough")
NOT_ALBEDO_END = ("_orm", "_ors", "_nrm", "_h", "_r", "_s")


def _albedo_rank(t: dict[str, Any]) -> int:
    """0 the file's own name says colour, 1 the parameter or name hints it, 2 nothing said, 9 a mask or the like."""
    stem = Path(t["file"]).stem.lower()
    words = t["param"].lower() + " " + stem
    if any(w in stem for w in NOT_ALBEDO_IN) or any(stem.endswith(w) for w in NOT_ALBEDO_END):
        return 9
    if any(stem.endswith(w) or w in stem for w in STRONG_ALBEDO):
        return 0
    return 1 if any(w in words for w in ALBEDO_WORDS) else 2


def material_look(textures: list[dict[str, Any]], color: list[float] | None) -> dict[str, Any]:
    """A material as unity-model reads it: {albedo, normal, color, textures{param: file}}. The normal map is the one
    Unreal compresses as a normal map; the albedo a colour (sRGB) texture whose name says so, else the first that is
    not a mask, spec or tint map (layered materials whose colour lives in the master material get none)."""
    colour = sorted((t for t in textures if t["srgb"] and not t["normal"]), key=_albedo_rank)
    albedo = next((t for t in colour if _albedo_rank(t) < 9), None)
    normal = next((t for t in textures if t["normal"]), None)
    return {"albedo": albedo["file"] if albedo else None, "normal": normal["file"] if normal else None,
            "color": color or [1, 1, 1, 1], "textures": {t["param"]: t["file"] for t in textures}}


SEE_THROUGH = ("eye_occlusion", "eyeocclusion", "eyeblend", "eye_blend", "lacrimal", "tearline", "tear_line", "eyeshell", "eye_shell")


def _see_through(name: str) -> bool:
    return any(w in name.lower() for w in SEE_THROUGH)


def _look_for(name: str, textures: list[dict[str, Any]], color: list[float] | None) -> dict[str, Any]:
    """Translucent eye films are marked hidden: unity-model leaves their faces out. (Not alpha 0: Unreal tint
    colours often carry alpha 0 on solid cloth.)"""
    look = material_look(textures, color)
    if _see_through(name):
        look["hidden"] = True
    return look


def write_meta(report: dict[str, Any], out_dir: Path) -> dict[str, Any]:
    """out_dir/ue_meta.json, in unity_meta.json's shape, so gf unity-model dresses the exported meshes."""
    meta = {"materials": {n: _look_for(n, t, report.get("colors", {}).get(n)) for n, t in report.get("materials", {}).items()},
            "prefabs": {}, "remaps": report.get("slots", {}), "binary_prefabs": []}
    (out_dir / "ue_meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return meta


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


def export(src: Path, out_dir: Path, under: str = "", match: str = "*", meshes: bool = False, textures: bool = False, timeout: int = 3600,
           work_root: Path | None = None) -> dict[str, Any]:
    """Every animation (and mesh, with meshes=True) in the pack -> out_dir/<same folders>/<name>.fbx."""
    from factory.adapters.ue5_adapter import run_ue5_python

    name = src.parent.name if src.name == "Content" else src.name
    work = (work_root or PATHS.data_root / "cache" / "ue-export") / (under.strip("/").replace("/", "_") or name)
    project = work / "project"
    game = stage(src, project, under)
    out_dir.mkdir(parents=True, exist_ok=True)
    report = work / "report.json"
    report.unlink(missing_ok=True)
    job = json.dumps({"root": game, "out": str(out_dir.resolve()), "match": match.lower(), "meshes": meshes, "textures": textures, "report": str(report)})
    run = run_ue5_python(UE_SCRIPT % {"job": job}, work / "ue.log", project_dir=project, timeout=timeout)
    if not report.exists():
        raise RuntimeError(f"Unreal wrote no report (exit {run['returncode']}); see {work / 'ue.log'}")
    got = json.loads(report.read_text(encoding="utf-8"))
    shutil.rmtree(project, ignore_errors=True)
    if meshes:
        write_meta(got, out_dir)
    return {"exported": len(got["done"]), "failed": got["failed"], "skeletons": got["skeletons"], "out": str(out_dir), "log": str(work / "ue.log")}
