"""Science-fiction sounds made by formula (nothing recorded): bolts, sparks, gates, pads, warnings -> the sound library.

usage: python tools/ashfall/sounds.py [OUT_DIR]      (default: the game sound library; names scifi_*)"""
from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np

RATE = 44100
rng = np.random.default_rng(11)


def t(seconds: float) -> np.ndarray:
    return np.arange(int(seconds * RATE)) / RATE


def sweep(x: np.ndarray, a: float, b: float, k: float = 1.0) -> np.ndarray:
    """A sine gliding from a to b hertz."""
    f = b + (a - b) * np.exp(-x * k)
    return np.sin(2 * np.pi * np.cumsum(f) / RATE)


def noise(n: int, low: float, high: float) -> np.ndarray:
    f = np.fft.rfftfreq(n, 1 / RATE)
    s = np.fft.rfft(rng.standard_normal(n))
    s *= 1 / (1 + (f / high) ** 4) * (1 - 1 / (1 + (f / max(low, 1)) ** 4))
    out = np.fft.irfft(s, n)
    return out / (np.abs(out).max() + 1e-9)


def env(x: np.ndarray, attack: float, decay: float) -> np.ndarray:
    return np.minimum(1, x / attack) * np.exp(-np.maximum(0, x - attack) / decay)


def plasma(i: int) -> np.ndarray:
    x = t(0.34)
    top = 1500 + 260 * i
    body = sweep(x, top, 170, 26) * env(x, 0.002, 0.07) + 0.45 * sweep(x, top * 1.51, 240, 30) * env(x, 0.002, 0.04)
    return body + 0.5 * noise(len(x), 300, 3500) * env(x, 0.001, 0.025) + 0.8 * sweep(x, 170, 55, 20) * env(x, 0.003, 0.08)


def arc(i: int) -> np.ndarray:
    x = t(0.42)
    gate = (np.interp(x, np.linspace(0, 0.42, 60), rng.random(60)) > 0.42).astype(float)
    buzz = np.sign(np.sin(2 * np.pi * (95 + 14 * i) * x + 2.2 * np.sin(2 * np.pi * 31 * x)))
    return (noise(len(x), 700, 6500) * 0.8 * gate + 0.35 * buzz * gate) * env(x, 0.002, 0.13) + 0.6 * sweep(x, 260, 60, 18) * env(x, 0.002, 0.07)


def gate(i: int) -> np.ndarray:
    x = t(1.5)
    motor = sweep(x, 70 + 6 * i, 120, 2) * 0.5 + 0.35 * noise(len(x), 80, 700)
    slide = motor * np.clip(np.minimum(x / 0.08, (1.1 - x) / 0.1), 0, 1)
    late = np.maximum(0, x - 1.08)
    thud = np.where(x > 1.08, np.sin(2 * np.pi * 52 * late) * np.exp(-late / 0.12) + 0.4 * noise(len(x), 100, 900) * np.exp(-late / 0.05), 0)
    hiss = noise(len(x), 1500, 6000) * 0.22 * env(x, 0.02, 0.16)
    return slide + 1.2 * thud + hiss


def press(i: int) -> np.ndarray:
    x = t(0.7)
    clunk = np.sin(2 * np.pi * 110 * x) * np.exp(-x / 0.05) + 0.5 * noise(len(x), 200, 2500) * np.exp(-x / 0.012)
    y = np.maximum(0, x - 0.16)
    up = np.where(x > 0.16, np.sin(2 * np.pi * (520 + 40 * i) * y) * np.exp(-y / 0.1), 0)
    z = np.maximum(0, x - 0.28)
    return clunk + 0.3 * up + 0.3 * np.where(x > 0.28, np.sin(2 * np.pi * (780 + 60 * i) * z) * np.exp(-z / 0.14), 0)


def drain(_: int) -> np.ndarray:
    x = t(3.2)
    glug = np.sin(2 * np.pi * np.cumsum(150 + 70 * np.interp(x, np.linspace(0, 3.2, 46), rng.random(46))) / RATE) * np.interp(x, np.linspace(0, 3.2, 60), rng.random(60))
    return (noise(len(x), 120, 1100) * 0.7 + 0.5 * glug) * np.clip(np.minimum(x / 0.3, (3.2 - x) / 1.4), 0, 1)


def warp(i: int) -> np.ndarray:
    x = t(0.9)
    rise = np.sin(2 * np.pi * np.cumsum(120 + 900 * (x / 0.35) ** 2 * (x < 0.35)) / RATE) * np.clip(x / 0.3, 0, 1) * (x < 0.35)
    y = np.maximum(0, x - 0.35)
    pop = np.where(x >= 0.35, sweep(y, 900 + 90 * i, 45, 14) * np.exp(-y / 0.16) + 0.4 * noise(len(x), 300, 4000) * np.exp(-y / 0.09), 0)
    return 0.6 * rise + pop


def charge(i: int) -> np.ndarray:
    x = t(1.0)
    f = 70 + 260 * x**1.6 + 8 * i
    s = np.sin(2 * np.pi * np.cumsum(f) / RATE)
    return (s + 0.4 * np.sin(4 * np.pi * np.cumsum(f) / RATE) + 0.25 * noise(len(x), 200, 1800)) * np.clip(np.minimum(x / 0.2, (1.0 - x) / 0.12), 0, 1)


def warn(_: int) -> np.ndarray:
    x = t(0.5)
    beep = np.sin(2 * np.pi * 330 * x) + 0.5 * np.sin(2 * np.pi * 495 * x)
    return beep * ((x < 0.14) | ((x > 0.22) & (x < 0.38))) * 0.7 + 0.8 * sweep(x, 120, 50, 10) * env(x, 0.004, 0.12)


SOUNDS = {"plasma": (plasma, 3), "arc": (arc, 3), "gate": (gate, 2), "press": (press, 2), "drain": (drain, 1), "warp": (warp, 2), "charge": (charge, 2), "warn": (warn, 1)}


def save(path: Path, y: np.ndarray) -> None:
    n = int(0.006 * RATE)
    y = y / (np.abs(y).max() + 1e-9) * 0.82
    y[-n:] *= np.linspace(1, 0, n)
    with wave.open(str(path), "wb") as f:
        f.setparams((1, 2, RATE, 0, "NONE", ""))
        f.writeframes((y * 32767).astype("<i2").tobytes())


def main() -> None:
    if len(sys.argv) > 1:
        out = Path(sys.argv[1])
    else:
        from factory.config import PATHS

        out = PATHS.sound_library
    out.mkdir(parents=True, exist_ok=True)
    for name, (make, takes) in SOUNDS.items():
        for i in range(takes):
            save(out / f"scifi_{name}_{i + 1:02d}.wav", make(i))
    print(f"{sum(n for _, n in SOUNDS.values())} files, scifi_*, in {out}")


if __name__ == "__main__":
    main()
