"""A motion as one picture: frames from the side and from the front on a floor of metre squares (gf motion-strip).

For looking at a take before it goes into a character: does it do what was asked, do the feet meet the floor
(each body casts a shadow), how far does it travel. Works on a take's FBX or on a baked character's GLB (name the
clip); a GLB packed for the browser is unpacked first.
"""
from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

from factory.config import PATHS
from factory.workers.blender_worker import _run_blender_script

_BLENDER = Path(__file__).with_name("strip_blender.py")


def _readable(model: Path, tmp: Path) -> Path:
    """Blender cannot read meshopt: let gltf-transform unpack a browser GLB."""
    if model.suffix.lower() != ".glb":
        return model
    plain = tmp / "plain.glb"
    run = subprocess.run([str(PATHS.gltf_transform_bin), "copy", str(model), str(plain)], capture_output=True, text=True, timeout=300, check=False)
    if run.returncode != 0 or not plain.exists():
        raise RuntimeError(f"could not unpack {model.name}: {run.stderr[-800:]}")
    return plain


def strip(model: Path, out: Path, clip: str = "", frames: int = 8, size: int = 256) -> dict:
    """Write out (PNG): the side row above the front row. Returns {frames, seconds, travel_m, hips_min_m, hips_max_m}."""
    if not 2 <= frames <= 16:
        raise ValueError("frames must be 2-16")
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        log = _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [str(_readable(model, tmp)), str(tmp / "f"), str(frames), str(size), clip], timeout=900)
        line = next((ln for ln in log.splitlines() if ln.startswith("STRIP ")), None)
        if line is None:
            raise RuntimeError(f"Blender made no strip of {model.name}:\n{log[-1500:]}")
        rows = [sorted(tmp.glob(f"f_{view}_*.png")) for view in ("side", "front")]
        sheet = Image.new("RGB", (size * frames, size * 2), "white")
        for r, files in enumerate(rows):
            for i, f in enumerate(files):
                sheet.paste(Image.open(f).convert("RGB"), (i * size, r * size))
        out.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(out)
    return json.loads(line[len("STRIP "):])
