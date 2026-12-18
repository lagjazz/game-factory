"""A model out of an extracted Unity pack -> one GLB with its textures on, in metres, standing on the ground
(unity_model_blender.py does the Blender part).

Which parts and which materials come from OUT_DIR/unity_meta.json (written by gf unity-extract): a prefab's visible
parts and their materials, or parts named by hand; a mesh slot with no material named there gets the pack material
the model's .meta assigns to it ("lambert10" -> Rifle1), else the pack material whose name matches the slot
("Boots_4_5" -> "Boots_4_5_skin1", "Caps_1" -> "Caps1_Skin1").
"""
from __future__ import annotations

import json
import re
import tempfile
from pathlib import Path
from typing import Any

from factory.workers.blender_worker import _run_blender_script

_BLENDER = Path(__file__).with_name("unity_model_blender.py")
META = "unity_meta.json"
METAS = (META, "ue_meta.json")  # gf unity-extract's, gf ue-export --meshes's


class UnityModelError(ValueError):
    """The model, the prefab or a part cannot be found; the message says which."""


def find_meta(src: Path) -> Path:
    """The unity_meta.json (or ue_meta.json) of the pack src came from: in src's folder or any folder above it."""
    for d in src.resolve().parents:
        for name in METAS:
            if (d / name).is_file():
                return d / name
    raise UnityModelError(f"no {META} above {src}: extract the pack again with gf unity-extract")


def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def remapped(slot: str, remap: dict[str, str]) -> str | None:
    """The pack material a model's own remap gives a slot: by its name, by its name without punctuation or a .001
    suffix, else by the longest remap name (6+ letters) it starts with (Unreal export adds _15, 002_15, _ncl1_1_16)."""
    if slot in remap:
        return remap[slot]
    keys = {_key(k): v for k, v in remap.items()}
    k = _key(re.sub(r"\.\d+$", "", slot))
    if k in keys:
        return keys[k]
    starts = [rk for rk in keys if len(rk) >= 6 and k.startswith(rk)]
    return keys[max(starts, key=len)] if starts else None


def _by_slot(slot: str, materials: dict[str, Any], skin: int) -> str | None:
    """The pack material for an FBX slot name: the same name, else the same name plus _skinN."""
    k = _key(slot)
    exact = [n for n in materials if _key(n) == k]
    if exact:
        return exact[0]
    want = f"{k}skin{skin}"
    return next((n for n in sorted(materials) if _key(n) == want), None)


def _texture(meta_dir: Path, rel: str | None) -> str | None:
    if not rel:
        return None
    p = meta_dir / rel
    return str(p) if p.is_file() else None


def _look(name: str | None, materials: dict[str, Any], meta_dir: Path) -> dict[str, Any] | None:
    m = materials.get(name or "")
    if m is None:
        return None
    out = {"name": name, "albedo": _texture(meta_dir, m.get("albedo")), "normal": _texture(meta_dir, m.get("normal")), "color": m.get("color", [1, 1, 1, 1]),
           "hidden": bool(m.get("hidden"))}
    rough = next((v for v in m.get("textures", {}).values() if "rough" in v.lower()), None)
    out["rough"] = _texture(meta_dir, rough)
    return out


def plan(src: Path, meta: dict[str, Any], meta_dir: Path, prefab: str | None = None, parts: tuple[str, ...] = (), skin: int = 1,
         drop: tuple[str, ...] = ()) -> dict[str, Any]:
    """{"parts": {part: [material look or None per slot]} or {} for every mesh, "materials": {name: look}, "skin": n,
    "remap": {embedded material name: pack material name}}."""
    materials = meta.get("materials", {})
    chosen: dict[str, list[dict[str, Any] | None]] = {}
    if prefab:
        rows = meta.get("prefabs", {}).get(prefab)
        if prefab in meta.get("binary_prefabs", []):
            raise UnityModelError(f"{prefab!r} is in Unity's old binary form and cannot be read: name the parts with --part")
        if rows is None:
            near = [p for p in meta.get("prefabs", {}) if Path(prefab).stem.lower() in p.lower()][:5]
            raise UnityModelError(f"no prefab {prefab!r} in {META}" + (f"; did you mean {near}?" if near else ""))
        rel = src.resolve().relative_to(meta_dir.resolve()).as_posix()
        for r in rows:
            if r["shown"] and (r["model"] or "").lower() == rel.lower():
                chosen[r["part"]] = [_look(n, materials, meta_dir) for n in r["materials"]]
        if not chosen:
            raise UnityModelError(f"prefab {prefab!r} shows no part of {rel}")
    for p in parts:
        chosen.setdefault(p, [])
    gone = {_key(d) for d in drop}
    chosen = {p: v for p, v in chosen.items() if _key(p) not in gone}
    looks = {n: _look(n, materials, meta_dir) for n in materials}
    rel = src.resolve().relative_to(meta_dir.resolve()).as_posix() if src.resolve().is_relative_to(meta_dir.resolve()) else ""
    remap = next((v for k, v in meta.get("remaps", {}).items() if k.lower() == rel.lower()), {})
    return {"parts": chosen, "materials": looks, "skin": skin, "remap": remap, "part_looks": _prefab_looks(rel, meta, meta_dir)}


def _prefab_looks(rel: str, meta: dict[str, Any], meta_dir: Path) -> dict[str, list[dict[str, Any] | None]]:
    """Materials for this model's parts from the pack's prefabs that show them (the one named like the model first):
    used when no --prefab is given, for slots the FBX names only "Material"."""
    out: dict[str, list[dict[str, Any] | None]] = {}
    stem = Path(rel).stem.lower()
    prefabs = sorted(meta.get("prefabs", {}).items(), key=lambda kv: Path(kv[0]).stem.lower() != stem)
    for _, rows in prefabs:
        for r in rows:
            if r["shown"] and (r["model"] or "").lower() == rel.lower() and r["part"] not in out and any(r["materials"]):
                out[r["part"]] = [_look(n, meta.get("materials", {}), meta_dir) for n in r["materials"]]
    return out


def unity_model(src: Path, dst: Path, prefab: str | None = None, parts: tuple[str, ...] = (), skin: int = 1, height: float | None = None,
                texture: int = 1024, meta_path: Path | None = None, drop: tuple[str, ...] = (), scale: float | None = None) -> dict[str, Any]:
    """Returns triangles, size in metres, parts kept and anything asked for but not found. height or scale (a pack made
    at the wrong size: the same factor for every model of it), not both."""
    if not src.is_file():
        raise FileNotFoundError(src)
    if height is not None and not 0.05 <= height <= 100:
        raise UnityModelError("height is the model's real height in metres (0.05-100)")
    if scale is not None and not 0.001 <= scale <= 1000:
        raise UnityModelError("scale multiplies the model's size (0.001-1000)")
    if scale is not None and height is not None:
        raise UnityModelError("give height or scale, not both")
    meta_path = meta_path or find_meta(src)
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    job = {"src": str(src), "dst": str(dst), "height": height, "scale": scale, "texture": texture, **plan(src, meta, meta_path.parent, prefab, parts, skin, drop)}
    if (prefab or parts) and not job["parts"]:
        raise UnityModelError("--drop took away every part")
    dst.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="gf_unity_") as tmp:
        job["report"] = str(Path(tmp) / "report.json")
        job["match"] = {_key(n): n for n in sorted(job["materials"], reverse=True)}  # slot key -> material (see _by_slot)
        (Path(tmp) / "job.json").write_text(json.dumps(job), encoding="utf-8")
        _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [str(Path(tmp) / "job.json")], timeout=900)
        out = json.loads(Path(job["report"]).read_text(encoding="utf-8"))
    return {**out, "glb": str(dst)}
