"""Fighting-game hit sounds by tier, layered from the library's recorded punches (docs/VFX_AND_COMBAT_JUICE_SPEC.md:
a hit is a transient, a body and a low end, and the heavier the blow the deeper and longer each).

    python -m factory.workers.fight_sfx        # writes fight_<tier>_NN.wav next to punch_NN.wav in the sound library,
                                               # hit_<tier>_NN.wav (the brawler's hits, see HITS) and
                                               # whiff_<tier>_NN.wav (cut from the whoosh takes)

Sources (all in the sound library, cut from the Sonniss GDC bundle by sfx_worker): punch_* (the body of the blow),
gore_hit_* (a crunchy transient for the heavy ones), war_boom_* (a low tail for the finisher). The low thump is a
synthesised falling sine. Nothing here is fed to a model (the Sonniss licence forbids it).
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

from factory.config import PATHS
from factory.workers.sfx_library import SR, impact_at, one, read, takes_of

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
    punches = [_load(p) for p in sorted(lib.glob("punch_[0-9][0-9].wav"))]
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


# The hits a brawler plays (hit_<tier>_NN.wav), layered from punches carved out of ProSoundCollection (an Unreal
# pack: kits/web/specs/brawler_carve.json): punch_light (a tight body hit), punch_deep (a low deep impact),
# punch_huge (a huge distorted one), thud_deep (a deep thud with a bounce). A punch is felt in the body and the low end:
# every layer is low-passed and the mix closed at CEILING Hz, so no take, however bright, leaves a sharp hiss on top
# (the slap that used to ride on heavy blows was a 3-5 kHz hiss).
# tier: [(take, playback rate, gain, low-pass Hz)], sub thump (Hz from, Hz to, seconds, gain), seconds kept
HITS = {
    "light": {"layers": [("punch_light", 1.0, 1.0, 3500), ("punch_deep", 1.15, 0.35, 1500)], "sub": (120, 80, 0.05, 0.2), "keep": 0.2},
    "medium": {"layers": [("punch_deep", 1.0, 1.0, 3500), ("punch_light", 1.0, 0.5, 3500)], "sub": (90, 55, 0.12, 0.4), "keep": 0.32},
    "heavy": {"layers": [("punch_huge", 0.95, 1.0, 3500), ("punch_deep", 0.85, 0.6, 2500), ("punch_light", 0.9, 0.35, 3500)],
              "sub": (70, 38, 0.24, 0.6), "keep": 0.5},
    "crit": {"layers": [("punch_huge", 0.85, 1.0, 3200), ("thud_deep", 1.0, 0.6, 900), ("punch_deep", 0.75, 0.5, 2000)],
             "sub": (60, 28, 0.42, 0.8), "keep": 0.9},
}
CEILING = 4000


def _lp(x: np.ndarray, hz: float) -> np.ndarray:
    return sosfilt(butter(4, hz, "low", fs=SR, output="sos"), x)


def hit(tier: str, takes: dict[str, np.ndarray]) -> np.ndarray:
    """One hit of this tier from one take of each source: peak at -1 dBFS, nothing much above CEILING, faded out."""
    t = HITS[tier]
    out = np.zeros(int(t["keep"] * SR))
    for name, rate, gain, hz in t["layers"]:
        _put(out, _lp(_rate(takes[name], rate), hz), gain)
    _put(out, _thump(*t["sub"][:3]), t["sub"][3])
    out = _lp(np.tanh(out * 1.4), CEILING)  # the saturation's overtones closed off too
    fade = int(0.03 * SR)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out * (10 ** (-1 / 20) / max(1e-9, np.abs(out).max()))


def hits(lib: Path) -> dict[str, list[Path]]:
    """hit_<tier>_NN.wav in lib for every tier of HITS, variant k from take k of each source (wrapping round)."""
    names = sorted({n for t in HITS.values() for n, *_ in t["layers"]})
    found = {n: sorted(lib.glob(f"{n}_[0-9][0-9].wav")) for n in names}
    missing = [n for n in names if not found[n]]
    if missing:
        raise FileNotFoundError(f"no {', '.join(m + '_NN.wav' for m in missing)} in {lib}: carve them first "
                                "(gf sfx-carve with kits/web/specs/brawler_carve.json)")
    takes = {n: [_load(p) for p in ps] for n, ps in found.items()}
    made: dict[str, list[Path]] = {}
    for tier in HITS:
        made[tier] = []
        for k in range(VARIANTS):
            x = hit(tier, {n: v[k % len(v)] for n, v in takes.items()})
            path = lib / f"hit_{tier}_{k + 1:02d}.wav"
            sf.write(path, x.astype(np.float32), SR, subtype="PCM_16")
            made[tier].append(path)
    return made


# the swish of a blow thrown (played on the frame each strike leaves): cut from recorded whoosh takes in the library
# (sounds/combat/_raw/whoosh_takes/<tier>_*.wav, made with MOSS-SoundEffect, Apache-2.0: "a fast fist jab cutting
# through the air", "a powerful punch", "a heavy martial arts kick"). Synthesised band noise read as a hiss.
# tier: the longest the swish may last, seconds
WHIFFS = {"light": 0.22, "medium": 0.3, "heavy": 0.45}
TAKES = "_raw/whoosh_takes"


def _mono(path: Path) -> np.ndarray:
    x, sr = sf.read(path, always_2d=True)
    x = x.mean(axis=1)
    if sr != SR:
        x = np.interp(np.arange(int(len(x) * SR / sr)) * sr / SR, np.arange(len(x)), x)
    return x


def swell(x: np.ndarray, longest: float) -> np.ndarray:
    """The loudest swell of a take: from 30 dB under its peak before it to 36 dB under after it (at most `longest`
    seconds), faded at both ends and peaking at -1 dBFS. Silence before it, and any later swell, are dropped."""
    w = int(0.005 * SR)
    env = np.sqrt(np.convolve(x**2, np.ones(w) / w, "same"))
    peak = int(np.argmax(env))
    top = env[peak]
    a = peak
    while a > 0 and env[a - 1] > top * 10 ** (-30 / 20):
        a -= 1
    b = peak
    while b < len(x) - 1 and env[b + 1] > top * 10 ** (-36 / 20):
        b += 1
    a = max(0, a - w)
    y = x[a : min(b + w, a + int(longest * SR))].copy()
    fin, fout = min(int(0.004 * SR), len(y) // 4), min(int(0.03 * SR), len(y) // 3)
    y[:fin] *= np.linspace(0, 1, fin)
    y[-fout:] *= np.linspace(1, 0, fout)
    return y * (10 ** (-1 / 20) / max(1e-9, np.abs(y).max()))


def whiffs(lib: Path, takes: Path | None = None) -> dict[str, list[Path]]:
    """whiff_<tier>_NN.wav in lib for every tier of WHIFFS, one from each of the first VARIANTS takes of the tier."""
    takes = takes or lib / TAKES
    made: dict[str, list[Path]] = {}
    for tier, longest in WHIFFS.items():
        found = sorted(takes.glob(f"{tier}_*.wav"))
        if len(found) < VARIANTS:
            raise FileNotFoundError(f"{VARIANTS} whoosh takes {tier}_*.wav needed in {takes}, found {len(found)}")
        made[tier] = []
        for k, take in enumerate(found[:VARIANTS]):
            path = lib / f"whiff_{tier}_{k + 1:02d}.wav"
            sf.write(path, swell(_mono(take), longest).astype(np.float32), SR, subtype="PCM_16")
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


# a prop that breaks (kits/web/brawler/breakables.js): a dark wooden thud, the pieces clattering down after it, a
# low thump under both. Sources cut by wood_takes from the Sonniss GDC bundle: wood_hit_NN ("WOODImpt Wooden Hit,
# Dark, Heavy Hit", the loudest takes of a long recording), wood_bits_NN ("Board Reset Organic Multiple Pieces Wood").
WOOD = {"wood_hit": ("Wooden Hit, Dark, Heavy Hit", 4), "wood_bits": ("Board Reset Organic Multiple Pieces Wood", 2)}
SMASH = {"hit": (0.9, 1.0, 3000), "bits": (1.0, 0.55, 4000, 0.05), "sub": (75, 40, 0.18, 0.5), "keep": 0.9}
KNOCK = {"hit": (1.05, 1.0, 3000), "sub": (95, 60, 0.07, 0.25), "keep": 0.3}


def smash(hit_take: np.ndarray, bits_take: np.ndarray | None, spec: dict) -> np.ndarray:
    """One prop sound: the wood thud, the pieces (if any) a moment later, a sub thump; peak -1 dBFS, faded out."""
    out = np.zeros(int(spec["keep"] * SR))
    rate, gain, hz = spec["hit"]
    _put(out, _lp(_rate(hit_take, rate), hz), gain)
    if bits_take is not None and "bits" in spec:
        rate, gain, hz, late = spec["bits"]
        bits = np.concatenate([np.zeros(int(late * SR)), _lp(_rate(bits_take, rate), hz)])
        _put(out, bits, gain)
    _put(out, _thump(*spec["sub"][:3]), spec["sub"][3])
    out = _lp(np.tanh(out * 1.3), CEILING + 1000)
    fade = int(0.05 * SR)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out * (10 ** (-1 / 20) / max(1e-9, np.abs(out).max()))


def wood_takes(lib: Path) -> dict[str, list[Path]]:
    """wood_hit_NN.wav and wood_bits_NN.wav in lib: takes of the WOOD recordings, each at most 1 s, peak -1 dBFS."""
    made: dict[str, list[Path]] = {}
    for name, (words, count) in WOOD.items():
        made[name] = []
        for k, x in enumerate(takes_of([one(words)], count)):
            x = x[: SR]
            fade = int(0.03 * SR)
            x[-fade:] *= np.linspace(1, 0, fade)
            path = lib / f"{name}_{k + 1:02d}.wav"
            sf.write(path, (x * (10 ** (-1 / 20) / max(1e-9, np.abs(x).max()))).astype(np.float32), SR, subtype="PCM_16")
            made[name].append(path)
    return made


def smashes(lib: Path) -> dict[str, list[Path]]:
    """prop_smash_NN.wav (a crate bursting) and prop_knock_NN.wav (a blow that only shakes it) in lib."""
    found = {n: sorted(lib.glob(f"{n}_[0-9][0-9].wav")) for n in ("wood_hit", "wood_bits")}
    missing = [n for n, ps in found.items() if not ps]
    if missing:
        raise FileNotFoundError(f"no {', '.join(m + '_NN.wav' for m in missing)} in {lib}: carve them first "
                                "(python -m factory.workers.fight_sfx, wood_takes)")
    hits_, bits = ([_load(p) for p in found[n]] for n in ("wood_hit", "wood_bits"))
    made: dict[str, list[Path]] = {"prop_smash": [], "prop_knock": []}
    for k in range(VARIANTS):
        for name, spec, b in (("prop_smash", SMASH, bits[k % len(bits)]), ("prop_knock", KNOCK, None)):
            path = lib / f"{name}_{k + 1:02d}.wav"
            sf.write(path, smash(hits_[k % len(hits_)], b, spec).astype(np.float32), SR, subtype="PCM_16")
            made[name].append(path)
    return made


# a body going into the canal: the Sonniss take of something heavy going under, bubbles after it
SPLASH = ("WATRImpt_Impact Water Deep Submerge Bubble Drown", (1.12, 0.96), 1.6)  # recording, speeds, seconds kept


def splashes(lib: Path) -> dict[str, list[Path]]:
    """water_splash_NN.wav in lib: one recording at two speeds, peak -1 dBFS, faded out."""
    words, rates, keep = SPLASH
    x = read(one(words))
    made: list[Path] = []
    for k, rate in enumerate(rates):
        y = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)[: int(keep * SR)]
        fade = int(0.35 * SR)
        y[-fade:] *= np.linspace(1, 0, fade)
        path = lib / f"water_splash_{k + 1:02d}.wav"
        sf.write(path, (y * (10 ** (-1 / 20) / max(1e-9, np.abs(y).max()))).astype(np.float32), SR, subtype="PCM_16")
        made.append(path)
    return {"water_splash": made}


def gong(seconds: float = 4.0, base: float = 92.0, seed: int = 3) -> np.ndarray:
    """A big temple gong, synthesised: a soft mallet's thump, the low tones at once, the shimmer blooming a third of a
    second later and dying first; its pitch sinks a little as it settles. Peak -1 dBFS."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * SR)) / SR
    sink = 1 + 0.018 * np.exp(-t * 5)
    out = np.zeros_like(t)
    for k in range(46):
        ratio = 1.0 if k == 0 else 1 + 0.37 * k ** 1.18 + rng.uniform(-0.12, 0.12)
        f = base * ratio
        if f > 5200:
            break
        bloom = 1 - np.exp(-t * (30 if k < 4 else 9 / (1 + k * 0.06)))
        gain = (1.0 if k < 4 else 0.62) / (1 + k * 0.11)
        out += gain * bloom * np.exp(-t * (0.75 + 0.085 * k)) * np.sin(2 * np.pi * np.cumsum(f * sink) / SR + rng.uniform(0, 6.28))
    out += 1.6 * np.exp(-t * 26) * np.sin(2 * np.pi * 58 * t)
    fade = int(0.5 * SR)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out * (10 ** (-1 / 20) / np.abs(out).max())


def gongs(lib: Path) -> dict[str, list[Path]]:
    """temple_gong_NN.wav in lib: two sizes."""
    made = []
    for k, (base, seed) in enumerate(((92.0, 3), (78.0, 11))):
        path = lib / f"temple_gong_{k + 1:02d}.wav"
        sf.write(path, gong(base=base, seed=seed).astype(np.float32), SR, subtype="PCM_16")
        made.append(path)
    return {"temple_gong": made}


if __name__ == "__main__":
    lib = Path(sys.argv[1]) if len(sys.argv) > 1 else PATHS.sound_library
    for name, paths in {**build(lib), **{f"hit_{t}": p for t, p in hits(lib).items()}, **{f"whiff_{t}": p for t, p in whiffs(lib).items()}, **cuts(lib), **wood_takes(lib), **smashes(lib), **splashes(lib), **gongs(lib)}.items():
        print(name, len(paths))
