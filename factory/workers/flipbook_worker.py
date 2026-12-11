"""Simulated fire and smoke as flipbooks for browser games: Blender's fluid solver -> one picture of 48 frames.

Each picture holds light passes, not colours: red = lit by the sun, green = lit by the sky, blue = glow, alpha = how thick.
The game mixes them, so one flipbook is black smoke, brown dust or a fireball.
"""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

from factory.config import PATHS
from factory.scheduler.gpu_lock import acquire_gpu0
from factory.workers.blender_worker import _run_blender_script

_SCRIPT = Path(__file__).with_name("flipbook_blender.py")
COLS, ROWS, SIZE = 8, 6, 256
FRAMES = COLS * ROWS
# lead: frames simulated before the first one kept; loop: how many frames melt into the beginning
KINDS = {
    "explosion": {"cells": 128, "seed": 1, "lead": 0, "loop": 0},
    "puff": {"cells": 96, "seed": 4, "lead": 0, "loop": 0},
    "fire": {"cells": 96, "seed": 2, "lead": 30, "loop": 12},
}


def _read(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGBA"), np.float32) / 255.0


def frame(folder: Path, i: int) -> np.ndarray:
    """One frame: (sun, sky, glow, alpha), 0..1."""
    sun, sky = _read(folder / f"sun_{i:03d}.png"), _read(folder / f"sky_{i:03d}.png")
    fire_file = folder / f"fire_{i:03d}.png"
    glow = _read(fire_file)[..., 0] if fire_file.exists() else np.zeros_like(sun[..., 0])
    return np.stack([sun[..., 0], sky[..., 0], glow, sun[..., 3]], -1)


def pack(folder: Path, lead: int, loop: int) -> Image.Image:
    """All frames on one sheet. With `loop`, the last frames melt into what came before the first."""
    frames = [frame(folder, lead + 1 + i) for i in range(FRAMES)]
    for k in range(loop):
        blend = (k + 1) / (loop + 1)
        at = FRAMES - loop + k
        frames[at] = frames[at] * (1 - blend) + frame(folder, lead + 1 - loop + k) * blend
    h, w, _ = frames[0].shape
    sheet = np.zeros((ROWS * h, COLS * w, 4), np.float32)
    edge = np.ones((h, w), np.float32)  # nothing may touch the border, or the neighbour frame leaks in
    n = max(2, w // 24)
    fade = np.clip(np.minimum(np.arange(w), np.arange(w)[::-1]) / n, 0, 1)
    edge *= fade[None, :] * np.clip(np.minimum(np.arange(h), np.arange(h)[::-1]) / n, 0, 1)[:, None]
    for i, f in enumerate(frames):
        r, c = divmod(i, COLS)
        f = f.copy()
        f[..., 3] *= edge
        sheet[r * h : (r + 1) * h, c * w : (c + 1) * w] = f
    return Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def flipbook_dir() -> Path:
    return PATHS.data_root / "staging/flipbooks"


def bake(kind: str) -> Path:
    """The sheet for one kind of effect; simulated once (minutes), then kept."""
    job = KINDS[kind]
    key = hashlib.sha256((json.dumps([job, FRAMES, SIZE]) + _SCRIPT.read_text(encoding="utf-8")).encode()).hexdigest()[:12]
    out = flipbook_dir() / f"{kind}_{key}.webp"
    if out.exists():
        return out
    work = flipbook_dir() / f"work_{kind}"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    (work / "job.json").write_text(json.dumps({"out": str(work), "kind": kind, "seed": job["seed"], "frames": job["lead"] + FRAMES, "first": job["lead"] + 1 - job["loop"], "cells": job["cells"], "size": SIZE, "samples": 48}))
    with acquire_gpu0(f"flipbook:{kind}", min_free_mb=6000):
        _run_blender_script(_SCRIPT.read_text(encoding="utf-8"), [str(work / "job.json")], timeout=3600)
    pack(work, job["lead"], job["loop"]).save(out, quality=88, exact=True)
    shutil.rmtree(work)
    for old in flipbook_dir().glob(f"{kind}_*.webp"):
        if old != out:
            old.unlink()
    return out


def bake_all(out: Path) -> dict[str, str]:
    """Copy every sheet into a game. Returns {kind: file name}."""
    out.mkdir(parents=True, exist_ok=True)
    done = {}
    for kind in KINDS:
        shutil.copy2(bake(kind), out / f"{kind}.webp")
        done[kind] = f"{kind}.webp"
    return done
