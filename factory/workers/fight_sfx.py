"""Fighting-game hit sounds by tier, layered from the library's recorded punches (docs/VFX_AND_COMBAT_JUICE_SPEC.md:
a hit is a transient, a body and a low end, and the heavier the blow the deeper and longer each).

    python -m factory.workers.fight_sfx        # writes fight_<tier>_NN.wav next to punch_NN.wav in the sound library,
                                               # and whiff_<tier>_NN.wav (synthesised swishes)

Sources (all in the sound library, cut from the Sonniss GDC bundle by sfx_worker): punch_* (the body of the blow),
gore_hit_* (a crunchy transient for the heavy ones), war_boom_* (a low tail for the finisher). The low thump is a
synthesised falling sine. Nothing here is fed to a model (the Sonniss licence forbids it).
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import soundfile as sf

from factory.config import PATHS
from factory.workers.sfx_library import SR, impact_at, one, read

# tier: pitch (playback rate of the punch), crack (gain of the crunch), sub thump (Hz from, Hz to, seconds, gain),
# boom tail gain, seconds kept
TIERS = {
    "light": {"pitch": 1.14, "crack": 0.0, "sub": (110, 80, 0.06, 0.18), "boom": 0.0, "keep": 0.22},
    "medium": {"pitch": 1.0, "crack": 0.25, "sub": (80, 52, 0.13, 0.42), "boom": 0.0, "keep": 0.32},
    "heavy": {"pitch": 0.88, "crack": 0.55, "sub": (66, 38, 0.26, 0.75), "boom": 0.0, "keep": 0.5},
    "crit": {"pitch": 0.8, "crack": 0.7, "sub": (60, 30, 0.42, 0.9), "boom": 0.55, "keep": 0.9},
}
VARIANTS = 4


def _load(path: Path) -> np.ndarray:
    x, sr = sf.read(path, always_2d=True)
    x = x.mean(axis=1)
    if sr != SR:
        x = np.interp(np.arange(int(len(x) * SR / sr)) * sr / SR, np.arange(len(x)), x)
    return x[impact_at(x, SR):]


def _rate(x: np.ndarray, k: float) -> np.ndarray:
    """Played k times as fast (higher and shorter when k > 1)."""
    n = int(len(x) / k)
    return np.interp(np.arange(n) * k, np.arange(len(x)), x) if n > 1 else x


def _lowpass(x: np.ndarray, hz: float) -> np.ndarray:
    a = np.exp(-2 * np.pi * hz / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def _thump(f0: float, f1: float, secs: float) -> np.ndarray:
    t = np.arange(int(secs * SR)) / SR
    freq = f1 + (f0 - f1) * np.exp(-t / (secs * 0.35))
    phase = 2 * np.pi * np.cumsum(freq) / SR
    env = np.minimum(1, t / 0.003) * np.exp(-t / (secs * 0.4))
    return np.sin(phase) * env


def _put(out: np.ndarray, x: np.ndarray, gain: float) -> None:
    n = min(len(out), len(x))
    out[:n] += x[:n] * gain


def layer(tier: str, punch: np.ndarray, crack: np.ndarray | None, boom: np.ndarray | None) -> np.ndarray:
    """One hit of this tier: peak at -1 dBFS, soft-clipped, faded out at the end."""
    t = TIERS[tier]
    out = np.zeros(int(t["keep"] * SR))
    _put(out, _rate(punch, t["pitch"]), 1.0)
    if crack is not None and t["crack"]:
        _put(out, crack[: int(0.12 * SR)] - _lowpass(crack[: int(0.12 * SR)], 900), t["crack"])  # its bite, not its boom
    f0, f1, secs, gain = t["sub"]
    _put(out, _thump(f0, f1, secs), gain)
    if boom is not None and t["boom"]:
        _put(out, _lowpass(boom[: len(out)], 220), t["boom"])
    out = np.tanh(out * 1.6)
    fade = int(0.03 * SR)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out * (10 ** (-1 / 20) / max(1e-9, np.abs(out).max()))


def build(lib: Path) -> dict[str, list[Path]]:
    """fight_<tier>_NN.wav in lib for every tier, from lib's punch / gore_hit / war_boom files."""
    punches = [_load(p) for p in sorted(lib.glob("punch_*.wav"))]
    if not punches:
        raise SystemExit(f"no punch_*.wav in {lib}: cut the library first (gf sfx)")
    cracks = [_load(p) for p in sorted(lib.glob("gore_hit_*.wav"))] or [None]
    booms = [_load(p) for p in sorted(lib.glob("war_boom_0*.wav"))] or [None]
    made: dict[str, list[Path]] = {}
    for tier in TIERS:
        made[tier] = []
        for k in range(VARIANTS):
            x = layer(tier, punches[k % len(punches)], cracks[k % len(cracks)], booms[k % len(booms)])
            path = lib / f"fight_{tier}_{k + 1:02d}.wav"
            sf.write(path, x.astype(np.float32), SR, subtype="PCM_16")
            made[tier].append(path)
    return made


# the swish of a blow thrown (played on every start-up, hit or miss): band-passed noise that swells and trails off,
# its band rising with the swell as air does past the ear. tier: seconds, band low Hz, band high Hz at the peak,
# where the peak falls (0..1)
WHIFFS = {
    "light": {"secs": 0.14, "lo": 1500, "hi": 5200, "peak": 0.3},
    "medium": {"secs": 0.2, "lo": 900, "hi": 3400, "peak": 0.33},
    "heavy": {"secs": 0.3, "lo": 380, "hi": 1700, "peak": 0.36},
}


def _sweep_band(x: np.ndarray, fc: np.ndarray) -> np.ndarray:
    """x through a band (two one-pole low-passes: fc and fc / 3, subtracted) whose centre follows fc per sample."""
    hi = np.empty_like(x)
    lo = np.empty_like(x)
    a_hi = np.exp(-2 * np.pi * fc / SR)
    a_lo = np.exp(-2 * np.pi * fc / 3 / SR)
    h = l = 0.0
    for i, v in enumerate(x):
        h = (1 - a_hi[i]) * v + a_hi[i] * h
        l = (1 - a_lo[i]) * v + a_lo[i] * l
        hi[i] = h
        lo[i] = l
    return hi - lo


def whoosh(tier: str, seed: int) -> np.ndarray:
    """One swish of this tier: peak at -1 dBFS, silent at both ends."""
    w = WHIFFS[tier]
    rng = np.random.default_rng(seed)
    n = int(w["secs"] * (1 + 0.08 * (seed % 3)) * SR)
    t = np.linspace(0, 1, n)
    # a fast swell to the peak, a longer trail after it
    env = np.where(t < w["peak"], np.sin(np.pi / 2 * t / w["peak"]) ** 2, np.cos(np.pi / 2 * (t - w["peak"]) / (1 - w["peak"])) ** 3)
    fc = w["lo"] + (w["hi"] - w["lo"]) * env
    x = _sweep_band(rng.standard_normal(n), fc) * env
    # twice through for a steeper band: a swish, not a hiss
    x = _sweep_band(x, fc * 1.3)
    x *= np.sin(np.pi * t) ** 0.5  # exactly silent at both ends
    return x * (10 ** (-1 / 20) / max(1e-9, np.abs(x).max()))


def whiffs(lib: Path) -> dict[str, list[Path]]:
    """whiff_<tier>_NN.wav in lib for every tier of WHIFFS."""
    made: dict[str, list[Path]] = {}
    for tier in WHIFFS:
        made[tier] = []
        for k in range(VARIANTS):
            path = lib / f"whiff_{tier}_{k + 1:02d}.wav"
            sf.write(path, whoosh(tier, k).astype(np.float32), SR, subtype="PCM_16")
            made[tier].append(path)
    return made


# a fighter's cries and the fireball, straight from the Sonniss bundle (file-name words -> library name)
CUTS = {
    "kiai": ["Ai yah", "Male Adventurer, Active Yell 19"],  # the shout of a special
    "ki_fire": ["FIREWhsh Whoosh Fire Deep Growl"],  # a fireball leaving the palms
    "ki_blast": ["ELECMisc Impact Electric Tonal Deep"],  # a fireball going off
}


def cuts(lib: Path) -> dict[str, list[Path]]:
    """kiai_NN.wav, ki_fire_NN.wav, ki_blast_NN.wav in lib, each from its impact on, at most 1.5 s, peak -1 dBFS."""
    made: dict[str, list[Path]] = {}
    for name, words in CUTS.items():
        made[name] = []
        for k, w in enumerate(words):
            x = read(one(w), 4.0)
            x = x[impact_at(x, SR):][: int(1.5 * SR)]
            fade = int(0.05 * SR)
            x[-fade:] *= np.linspace(1, 0, fade)
            path = lib / f"{name}_{k + 1:02d}.wav"
            sf.write(path, (x * (10 ** (-1 / 20) / max(1e-9, np.abs(x).max()))).astype(np.float32), SR, subtype="PCM_16")
            made[name].append(path)
    return made


if __name__ == "__main__":
    lib = Path(sys.argv[1]) if len(sys.argv) > 1 else PATHS.sound_library
    for name, paths in {**build(lib), **{f"whiff_{t}": p for t, p in whiffs(lib).items()}, **cuts(lib)}.items():
        print(name, len(paths))
