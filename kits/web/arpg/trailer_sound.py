"""python3 trailer_sound.py <folder> <out.wav> : lays the sounds of trailer.mjs's tape.json over the music."""
import json, random, re, subprocess, sys
from pathlib import Path

import numpy as np

HERE, RATE = Path(__file__).parent, 48000
folder, out = Path(sys.argv[1]), sys.argv[2]
note = json.loads((folder / "tape.json").read_text())
table = {m[0]: (m[1], int(m[2])) for m in re.findall(r'(\w+): T\("(\w+)", (\d+)\)', (HERE / "src/play/sounds.js").read_text())}
rng, cache = random.Random(4), {}


def load(path):
    if path not in cache:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-"], capture_output=True, check=True).stdout
        cache[path] = np.frombuffer(raw, np.float32).reshape(-1, 2)
    return cache[path]


mix = np.zeros((int(note["seconds"] * RATE) + RATE * 3, 2), np.float32)
for i, (at, cue) in enumerate(note["music"]):
    end = note["music"][i + 1][0] if i + 1 < len(note["music"]) else note["seconds"]
    m, n = load(HERE / f"public/assets/music/{cue}.ogg"), int((end - at) * RATE)
    m = np.resize(m, (n, 2)) * 0.5
    fade = min(RATE, n // 2)
    m[:fade] *= np.linspace(0, 1, fade)[:, None]
    m[-fade:] *= np.linspace(1, 0, fade)[:, None]
    mix[int(at * RATE):int(at * RATE) + n] += m
for at, name, volume, rate in note["tape"]:
    if name not in table:
        continue
    base, count = table[name]
    s = load(HERE / f"public/assets/sfx/{base}_{rng.randint(1, count):02d}.ogg")
    if rate != 1:
        x = np.arange(0, len(s) - 1, rate)
        s = np.stack([np.interp(x, np.arange(len(s)), s[:, c]) for c in (0, 1)], 1).astype(np.float32)
    a = int(at * RATE)
    s = s[: len(mix) - a]
    mix[a:a + len(s)] += s * volume * 0.8
mix = np.tanh(mix[: int(note["seconds"] * RATE)] * 0.9)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-i", "-", out], input=mix.astype(np.float32).tobytes(), check=True)
