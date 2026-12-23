"""A rigged machine from a bought Unreal pack (exported by gf ue-export) as one GLB for the browser: gf mech SPEC [OUT].

SPEC (kits/web/mechs/NAME.json): {"from": folder of the export, "mesh": "*Mech.fbx", "clips": {"idle": "*Idle.fbx", "walk": ...},
"materials": {name of the FBX's material: {"base", "normal", "orm" | ("rough", "metal" files), "glow"}}, "height": metres,
"tris", "texture": pixels, "turn": degrees until it faces the viewer, "add": [{"mesh", "bone", "at", "turn"}], "drop": [...]}
The packs are Unreal-only goods: the GLB goes into the library folder mechs/ (ue_only), never into the repository."""
from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from factory.config import PATHS


def find(root: Path, pattern: str) -> Path:
    found = sorted(root.rglob(pattern))
    if not found:
        raise FileNotFoundError(f"no {pattern} under {root}")
    return found[0]


def _picture(src: Path, out: Path, side: int, flip: bool = False) -> str:
    im = Image.open(src).convert("RGB")
    im = im.resize((min(side, im.width), min(side, im.height)), Image.LANCZOS)
    if flip:  # Unreal's normals point the other way in green
        a = np.asarray(im).copy()
        a[..., 1] = 255 - a[..., 1]
        im = Image.fromarray(a)
    im.save(out)
    return str(out)


def _channels(src: Path, order: str, side: int) -> dict[str, np.ndarray]:
    """A packed picture's channels by their letter: "MRAE" is metal, roughness, ambient shade, glow; "RMA" ..."""
    im = Image.open(src).convert("RGBA" if len(order) == 4 else "RGB").resize((side, side), Image.LANCZOS)
    a = np.asarray(im)
    return {letter: a[..., i] for i, letter in enumerate(order)}


def _orm(root: Path, m: dict[str, Any], out: Path, side: int) -> str | None:
    if "orm" in m:
        return _picture(find(root, m["orm"]), out, side)
    if "packed" in m:
        c = _channels(find(root, m["packed"]), m["order"], side)
        Image.fromarray(np.stack([c["A"], c["R"], c["M"]], -1)).save(out)
        return str(out)
    if "rough" not in m or "metal" not in m:
        return None
    r, k = (np.asarray(Image.open(find(root, m[x])).convert("L").resize((side, side), Image.LANCZOS)) for x in ("rough", "metal"))
    Image.fromarray(np.stack([np.full_like(r, 255), r, k], -1)).save(out)
    return str(out)


def job_of(spec: dict[str, Any], work: Path, out: Path) -> dict[str, Any]:
    """What Blender needs: whole paths, textures made small."""
    root = PATHS.data_root / "cache" / spec["from"] if not Path(spec["from"]).is_absolute() else Path(spec["from"])
    side = spec.get("texture", 1024)
    mats = {}
    for i, (name, m) in enumerate(spec["materials"].items()):
        made: dict[str, Any] = {k: m[k] for k in ("color",) if k in m}
        for key in ("base", "normal", "glow"):
            if key in m:
                made[key] = _picture(find(root, m[key]), work / f"{i}_{key}.png", side if key != "glow" else side // 2, key == "normal")
        if "E" in m.get("order", "") and "tint" in m:  # a mask of what glows, in the colour asked for
            e = _channels(find(root, m["packed"]), m["order"], side // 2)["E"][..., None] / 255.0
            Image.fromarray((e * np.array(m["tint"])[None, None] * 255).clip(0, 255).astype(np.uint8)).save(work / f"{i}_glow.png")
            made["glow"] = str(work / f"{i}_glow.png")
        orm = _orm(root, m, work / f"{i}_orm.png", side // 2 if side > 1024 else side)
        if orm:
            made["orm"] = orm
        mats[name] = made
    return {
        "mesh": str(find(root, spec["mesh"])), "clips": {k: str(find(root, p)) for k, p in spec.get("clips", {}).items()}, "materials": mats,
        "add": [{**a, "mesh": str(find(root, a["mesh"]))} for a in spec.get("add", [])], "height": spec.get("height"), "tris": spec.get("tris", 20000),
        "turn": spec.get("turn", 0), "drop": spec.get("drop", []), "drop_materials": spec.get("drop_materials", []), "own_centre": spec.get("own_centre", False), "out": str(out),
    }


def make_mech(spec_file: Path, out: Path) -> dict[str, Any]:
    spec = json.loads(spec_file.read_text(encoding="utf-8"))
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=PATHS.data_root / "cache") as tmp:
        work = Path(tmp)
        raw = work / "raw.glb"
        job = work / "job.json"
        job.write_text(json.dumps(job_of(spec, work, raw)), encoding="utf-8")
        run = subprocess.run([str(PATHS.blender_bin), "-b", "-P", str(Path(__file__).with_name("mech_blender.py")), "--", str(job)], capture_output=True, text=True, timeout=900, check=False)
        if not raw.exists():
            raise RuntimeError(f"Blender made no GLB:\n{(run.stdout + run.stderr)[-2500:]}")
        said = [line for line in run.stdout.splitlines() if line.startswith(("CLIP", "SIZE"))]
        pack = subprocess.run([str(PATHS.gltf_transform_bin), "optimize", str(raw), str(out), "--compress", "meshopt", "--texture-compress", "webp", "--simplify", "false", "--flatten", "false", "--join", "false", "--instance", "false"],
                              env=PATHS.tool_env(), capture_output=True, text=True, timeout=600, check=False)
        if pack.returncode:
            raise RuntimeError(f"gltf-transform failed:\n{(pack.stdout + pack.stderr)[-1500:]}")
    return {"out": str(out), "kb": out.stat().st_size // 1024, "blender": said}
