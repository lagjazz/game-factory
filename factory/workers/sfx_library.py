"""Game sounds cut from a downloaded library (Sonniss GDC bundle).

Its licence allows commercial games without credit, and forbids any use with AI: find sounds by file
name only, and never feed the audio to a model. The files stay out of git.
"""
from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

from factory.config import PATHS
from factory.workers.audio_worker import make_seamless_loop_ffmpeg

SR = 48000
LICENSE = "Sonniss GDC: royalty-free, commercial use, no credit needed, no AI training"
MAX_READ_S = 120.0  # ambiences run for minutes; the first two hold more takes than anyone needs
WINDOW_S = 0.01
TAKE_DB_BELOW_PEAK = 26.0
JOIN_GAP_S = 0.15
MIN_TAKE_S = 0.04


def library_dir() -> Path:
    return PATHS.apps_root / "asset-library/sonniss/unpacked"


def find(words: str) -> list[Path]:
    """Sounds whose folder or file name holds every word."""
    want = words.lower().split()
    root = library_dir()
    return sorted(p for p in root.rglob("*.wav") if all(w in str(p.relative_to(root)).lower() for w in want))


def one(words: str) -> Path:
    hits = find(words)
    if not hits:
        raise ValueError(f"nothing in the sound library matches {words!r}; try: gf sfx-find")
    if len(hits) > 1:
        raise ValueError(f"{words!r} matches {len(hits)} sounds, add words to pick one: {'; '.join(p.name for p in hits[:6])}")
    return hits[0]


def read(path: Path, seconds: float = MAX_READ_S) -> np.ndarray:
    """Mono 48 kHz."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "a.wav"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-t", str(seconds), "-i", str(path), "-ac", "1", "-ar", str(SR), "-c:a", "pcm_f32le", str(out)], check=True, timeout=120)
        return sf.read(out)[0]


def split_takes(x: np.ndarray, sr: int) -> list[tuple[int, int]]:
    """One file often holds many takes: (start, end) of each stretch between silences."""
    step = int(WINDOW_S * sr)
    n = len(x) // step
    if n == 0:
        return []
    level = np.sqrt((x[: n * step].reshape(n, step) ** 2).mean(axis=1))
    loud = np.flatnonzero(level > level.max() * 10 ** (-TAKE_DB_BELOW_PEAK / 20))
    groups: list[list[int]] = []
    for i in loud:
        if groups and (i - groups[-1][1]) * WINDOW_S <= JOIN_GAP_S:
            groups[-1][1] = i
        else:
            groups.append([i, i])
    return [(a * step, (b + 1) * step) for a, b in groups if (b + 1 - a) * WINDOW_S >= MIN_TAKE_S]


def loudest(takes: list[tuple[int, int]], x: np.ndarray, count: int) -> list[tuple[int, int]]:
    best = sorted(takes, key=lambda t: -float(np.abs(x[t[0] : t[1]]).max()))[:count]
    return sorted(best)


def takes_of(paths: list[Path], count: int) -> list[np.ndarray]:
    """Up to `count` clips, taken evenly from all the files."""
    per_file = []
    for p in paths:
        x = read(p)
        takes = split_takes(x, SR)
        # room for the tail, which may fade below the threshold; never into the next take
        ends = [a for a, _ in takes[1:]] + [len(x)]
        stop = dict(zip(takes, ends, strict=True))
        per_file.append([x[a : stop[(a, b)]] for a, b in loudest(takes, x, count)])
    clips: list[np.ndarray] = []
    while len(clips) < count and any(per_file):
        for group in per_file:
            if group and len(clips) < count:
                clips.append(group.pop(0))
    return clips


def cut_loop(path: Path, dst: Path, seconds: float) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "a.wav"
        sf.write(raw, read(path, seconds), SR)
        make_seamless_loop_ffmpeg(raw, dst)


def impact_at(x: np.ndarray, sr: int) -> int:
    """Sample where the sharpest jump in loudness begins. A recorded blow opens with the swing; the game
    plays the sound when the blade lands, so the swing in front would make it late."""
    step = int(0.005 * sr)
    n = len(x) // step
    if n < 4:
        return 0
    level = np.abs(x[: n * step].reshape(n, step)).max(axis=1)
    before = np.concatenate([[0.0, 0.0], (level[:-2] + level[1:-1]) / 2])
    return max(0, (int((level - before).argmax()) - 1) * step)
