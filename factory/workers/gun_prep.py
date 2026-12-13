"""One bought gun model -> a GLB ready for a hand: barrel on +Z, top on +Y, origin at the grip (gun_blender.py)."""
from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from factory.config import PATHS
from factory.workers.blender_worker import _run_blender_script

_BLENDER = Path(__file__).with_name("gun_blender.py")
_ASCII = Path(__file__).with_name("fbx_ascii.mjs")


def is_ascii_fbx(path: Path) -> bool:
    """Blender reads binary FBX only; text ones start with a ';' comment or 'FBXHeaderExtension'."""
    with open(path, "rb") as f:
        head = f.read(32)
    return path.suffix.lower() == ".fbx" and not head.startswith(b"Kaydara FBX Binary")


def _to_obj(src: Path, dst: Path) -> None:
    mods = PATHS.npm_bin_dir.parent
    run = subprocess.run(["node", str(_ASCII), str(mods), str(src), str(dst)], capture_output=True, text=True, timeout=300, check=False)
    if run.returncode != 0 or not dst.exists():
        raise RuntimeError(f"could not read the text FBX {src.name}:\n{(run.stdout + run.stderr)[-1500:]}")


def prep_gun(src: Path, dst: Path, length: float, grip: float = 0.33, flip: bool = False, texture: int = 1024) -> dict[str, Any]:
    """Returns faces, the muzzle point (metres, in the GLB's Blender frame: +Z ahead) and whether textures were found."""
    if not src.is_file():
        raise FileNotFoundError(src)
    if not 0.1 <= length <= 3:
        raise ValueError("length is the gun's real length in metres (0.1-3)")
    dst.parent.mkdir(parents=True, exist_ok=True)
    report = dst.with_suffix(".gun.json")
    with tempfile.TemporaryDirectory(prefix="gf_gun_") as tmp:
        model = src
        if is_ascii_fbx(src):
            model = Path(tmp) / (src.stem + ".obj")
            _to_obj(src, model)
        return _prep(src, model, dst, report, length, grip, flip, texture)


def _prep(src: Path, model: Path, dst: Path, report: Path, length: float, grip: float, flip: bool, texture: int) -> dict[str, Any]:
    job = {"src": str(model), "textures": str(src.parent), "dst": str(dst), "length": length, "grip": grip, "flip": flip, "texture": texture, "report": str(report)}
    _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [json.dumps(job), str(Path(__file__).parent)], timeout=600)
    out = json.loads(report.read_text(encoding="utf-8"))
    report.unlink()
    return {**out, "glb": str(dst)}
