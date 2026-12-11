"""Layered game SFX with MOSS-SoundEffect v2 (Apache-2.0, 48 kHz).

One sound per event is the main reason combat sounds cheap. Every event here gets several variants,
trimmed to the transient and peak-normalised. loudnorm/LUFS is wrong for sub-second one-shots: it has
nothing to integrate over and flattens the attack.
"""
from __future__ import annotations

import json
import subprocess
import textwrap
from pathlib import Path

import numpy as np
import soundfile as sf

from factory.config import PATHS
from factory.scheduler.gpu_lock import acquire_gpu0
from factory.workers import sfx_library

APP = PATHS.apps_root / "MOSS-SoundEffect"
MIN_FREE_MB = 16000
PEAK_DBFS = -3.0
ONSET_DB_BELOW_PEAK = 30.0
PRE_ROLL_S = 0.005
TAIL_FLOOR_DB = 55.0

_RUNNER = textwrap.dedent("""
import json, sys, torch, soundfile as sf
from moss_soundeffect_v2 import MossSoundEffectPipeline
weights, jobs = sys.argv[1], json.load(open(sys.argv[2]))
p = MossSoundEffectPipeline.from_pretrained(weights, torch_dtype=torch.bfloat16, device="cuda")
for j in jobs:
    torch.manual_seed(j["seed"])
    a = p(prompt=j["prompt"], seconds=j["seconds"], num_inference_steps=j["steps"], cfg_scale=4.0, seed=j["seed"])
    sf.write(j["out"], a[0].float().cpu().numpy().T, p.sample_rate, subtype="FLOAT")
    print("SFX_OK", j["out"], flush=True)
""")


def trim_one_shot(x: np.ndarray, sr: int, max_seconds: float) -> np.ndarray:
    """Start just before the transient, end when it has decayed, fade, peak-normalise."""
    if x.ndim != 1:
        raise ValueError("trim_one_shot expects mono")
    peak = float(np.abs(x).max()) if len(x) else 0.0
    if peak < 1e-4:
        raise ValueError("silent clip")
    loud = np.flatnonzero(np.abs(x) >= peak * 10 ** (-ONSET_DB_BELOW_PEAK / 20))
    audible = np.flatnonzero(np.abs(x) >= peak * 10 ** (-TAIL_FLOOR_DB / 20))
    start = max(0, int(loud[0] - PRE_ROLL_S * sr))
    end = min(len(x), start + int(max_seconds * sr), int(audible[-1]) + 1)
    y = x[start:end].astype(np.float64)
    fade = min(len(y) // 4, int(0.03 * sr))
    if fade > 1:
        y[-fade:] *= np.linspace(1.0, 0.0, fade) ** 2
    return (y * (10 ** (PEAK_DBFS / 20) / np.abs(y).max())).astype(np.float32)


def load_spec(path: Path) -> list[dict]:
    spec = json.loads(path.read_text(encoding="utf-8"))
    events = spec.get("events")
    if not isinstance(events, list) or not events:
        raise ValueError("spec needs a non-empty 'events' list")
    for e in events:
        if not str(e.get("id", "")).replace("_", "").isalnum():
            raise ValueError(f"bad event id: {e.get('id')!r}")
        if bool(e.get("prompt")) == bool(e.get("from")):
            raise ValueError(f"event {e['id']} needs either a prompt (made by AI) or from (cut from the sound library)")
        if e.get("loop") and not e.get("from"):
            raise ValueError(f"event {e['id']}: loop only works with from")
        if e.get("at", "impact") != "impact":
            raise ValueError(f"event {e['id']}: at can only be \"impact\"")
        limit = 60 if e.get("loop") else 30
        if not 0.1 <= float(e.get("seconds", 1.0)) <= limit:
            raise ValueError(f"event {e['id']}: seconds must be 0.1-{limit}")
        if not 1 <= int(e.get("variants", 4)) <= 8:
            raise ValueError(f"event {e['id']}: variants must be 1-8")
    return events


def cut_from_library(events: list[dict], out_dir: Path) -> tuple[dict[str, list[str]], dict[str, dict]]:
    """(files, sources) of the events that name recordings instead of a prompt."""
    out_dir.mkdir(parents=True, exist_ok=True)
    files: dict[str, list[str]] = {}
    sources: dict[str, dict] = {}
    for e in events:
        wanted = e["from"] if isinstance(e["from"], list) else [e["from"]]
        paths = [sfx_library.one(w) for w in wanted]
        seconds = float(e.get("seconds", 1.0))
        sources[e["id"]] = {"files": [p.name for p in paths], "license": sfx_library.LICENSE}
        for stale in out_dir.glob(f"{e['id']}_[0-9][0-9].wav"):
            stale.unlink()
        if e.get("loop"):
            dst = out_dir / f"{e['id']}_01.wav"
            sfx_library.cut_loop(paths[0], dst, seconds)
            files[e["id"]] = [str(dst)]
            continue
        files[e["id"]] = []
        for n, clip in enumerate(sfx_library.takes_of(paths, int(e.get("variants", 4))), 1):
            if e.get("at") == "impact":
                clip = clip[sfx_library.impact_at(clip, sfx_library.SR) :]
            dst = out_dir / f"{e['id']}_{n:02d}.wav"
            sf.write(dst, trim_one_shot(clip, sfx_library.SR, seconds), sfx_library.SR, subtype="PCM_16")
            files[e["id"]].append(str(dst))
    return files, sources


def generate_sfx_set(spec_path: Path, out_dir: Path, steps: int = 50, seed: int = 100) -> dict:
    """Every sound of the spec: recordings first (no GPU), then what only a model can make."""
    events = load_spec(spec_path)
    files, sources = cut_from_library([e for e in events if e.get("from")], out_dir)
    made = [e for e in events if e.get("prompt")]
    if made:
        files |= _generate(made, out_dir, steps, seed)
    path = out_dir / "sfx_manifest.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    kept = {k: v for k, v in old.get("events", {}).items() if all(Path(f).exists() for f in v)}
    manifest = {"license_tier": "commercial_safe", "events": {**kept, **files}, "sources": {**old.get("sources", {}), **sources}}
    path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def _generate(events: list[dict], out_dir: Path, steps: int, seed: int) -> dict[str, list[str]]:
    python = APP / ".venv/bin/python"
    if not python.exists():
        raise FileNotFoundError(f"MOSS not installed at {APP}; run tools/install_tools.sh moss")
    raw = out_dir / "_raw"
    raw.mkdir(parents=True, exist_ok=True)
    jobs = []
    for i, e in enumerate(events):
        for v in range(int(e.get("variants", 4))):
            out = raw / f"{e['id']}_{v + 1:02d}.wav"
            # The model needs room to place the transient; trim_one_shot cuts it back to e['seconds'].
            jobs.append({"prompt": e["prompt"], "seconds": max(2, int(np.ceil(float(e.get("seconds", 1.0)) + 1))), "steps": steps, "seed": seed + i * 10 + v, "out": str(out), "id": e["id"], "max": float(e.get("seconds", 1.0))})
    runner, jobfile = raw / "run.py", raw / "jobs.json"
    runner.write_text(_RUNNER, encoding="utf-8")
    jobfile.write_text(json.dumps(jobs), encoding="utf-8")
    env = {**PATHS.tool_env("0"), "CUDA_DEVICE_ORDER": "PCI_BUS_ID", "TORCHDYNAMO_DISABLE": "1"}
    with acquire_gpu0("sfx:moss", min_free_mb=MIN_FREE_MB):
        proc = subprocess.run([str(python), str(runner), str(APP / "weights"), str(jobfile)], env=env, capture_output=True, text=True, timeout=300 + 60 * len(jobs))
    if proc.returncode != 0:
        raise RuntimeError(f"MOSS failed:\n{(proc.stdout + proc.stderr)[-2000:]}")
    files: dict[str, list[str]] = {}
    for j in jobs:
        x, sr = sf.read(j["out"])
        x = x.mean(axis=1) if x.ndim > 1 else x
        y = trim_one_shot(x, sr, j["max"])
        dst = out_dir / Path(j["out"]).name
        sf.write(dst, y, sr, subtype="PCM_16")
        files.setdefault(j["id"], []).append(str(dst))
    return files
