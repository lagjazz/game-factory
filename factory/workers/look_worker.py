"""Pictures to judge by: a model from four sides and above (gf look), and labelled sheets of pictures (gf sheet)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

from factory.workers.blender_worker import _run_blender_script

_SCRIPT = Path(__file__).with_name("look_blender.py")
VIEWS = ("front", "right", "back", "left", "top")
LABEL = 18


def sheet(pictures: list[Path], out: Path, labels: list[str] | None = None, columns: int = 6, cell: int = 220) -> Path:
    """The pictures in rows, each scaled into a cell with its label (default: file name) beneath."""
    if not pictures:
        raise ValueError("no pictures to put on a sheet")
    labels = labels or [Path(p).stem for p in pictures]
    columns = max(1, min(columns, len(pictures)))
    rows = -(-len(pictures) // columns)
    shots = [Image.open(p).convert("RGB") for p in pictures]
    # cells are cell wide; as tall as the widest-set picture needs, so strips of views waste no room
    high = max(1, min(cell, max(round(cell * s.height / s.width) for s in shots)))
    img = Image.new("RGB", (columns * cell, rows * (high + LABEL)), "white")
    pen = ImageDraw.Draw(img)
    for i, (one, label) in enumerate(zip(shots, labels, strict=True)):
        x, y = (i % columns) * cell, (i // columns) * (high + LABEL)
        one.thumbnail((cell, high))
        img.paste(one, (x + (cell - one.width) // 2, y + (high - one.height) // 2))
        pen.text((x + 4, y + high + 3), label, fill="black")
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out)
    return out


def look(model: Path, out: Path, size: int = 320) -> dict[str, Any]:
    """Render MODEL from the front (-y), right, back, left and top onto one sheet; returns its size in metres and triangles."""
    prefix = out.with_name(out.stem)
    text = _run_blender_script(_SCRIPT.read_text(encoding="utf-8"), [str(model), str(prefix), str(size)], timeout=900)
    found = [line for line in text.splitlines() if line.startswith("LOOK ")]
    if not found:
        raise RuntimeError(f"Blender did not describe {model.name}:\n{text[-1500:]}")
    views = [Path(f"{prefix}_{i}.png") for i in range(len(VIEWS))]
    try:
        sheet(views, out, list(VIEWS), columns=len(VIEWS), cell=size)
    finally:
        for v in views:
            v.unlink(missing_ok=True)
    return {**json.loads(found[-1][5:]), "file": str(out)}
