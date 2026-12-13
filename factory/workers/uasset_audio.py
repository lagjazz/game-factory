"""Sounds bought as Unreal packs: an editor .uasset SoundWave keeps the original .wav inside it, whole.

carve() cuts that .wav out; carve_set() does it for every asset whose name matches, under the names a game asks
for (`<name>_01.wav`, `<name>_02.wav`, ...), so `gf web-build` finds them in the sound library like any other.
"""
from __future__ import annotations

import fnmatch
import struct
from pathlib import Path

MOST = 12  # takes kept for one name; more only make the build bigger


def carve(asset: Path) -> bytes | None:
    """The .wav inside an Unreal sound asset, or None when it holds none (a cue, a class, a cooked asset)."""
    data = asset.read_bytes()
    at = data.find(b"RIFF")
    while at >= 0:
        if data[at + 8 : at + 12] == b"WAVE":
            size = struct.unpack_from("<I", data, at + 4)[0]
            end = at + 8 + size
            if end <= len(data):
                return data[at:end]
        at = data.find(b"RIFF", at + 4)
    return None


def carve_set(src: Path, names: dict[str, str], out: Path, most: int = MOST) -> dict[str, list[Path]]:
    """For each name, the sounds whose asset file name (no extension) matches its pattern, e.g. "gun_rifle_shot_[0-9]*"."""
    assets = sorted(p for p in src.rglob("*.uasset") if not p.stem.endswith("_Cue"))
    out.mkdir(parents=True, exist_ok=True)
    made: dict[str, list[Path]] = {}
    for name, pattern in names.items():
        # a pack often ships each take twice (stereo and mono folders, a stub beside the real one): one per name
        takes: dict[str, bytes] = {}
        for p in assets:
            if p.stem not in takes and fnmatch.fnmatchcase(p.stem, pattern) and (wav := carve(p)):
                takes[p.stem] = wav
        wavs = list(takes.values())[:most]
        if not wavs:
            raise ValueError(f"{name}: nothing matches {pattern!r} under {src} (patterns match the file name without .uasset)")
        for old in out.glob(f"{name}_[0-9][0-9].wav"):
            old.unlink()
        made[name] = []
        for i, wav in enumerate(wavs, 1):
            dst = out / f"{name}_{i:02d}.wav"
            dst.write_bytes(wav)
            made[name].append(dst)
    return made
