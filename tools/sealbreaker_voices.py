"""Voices of SEALBREAKER's cutscenes, made on this machine with Qwen3-TTS (GPU0).

usage: python tools/sealbreaker_voices.py OUTDIR [STORY]     (STORY: the module with spoken(), sealbreaker_story by default; skips lines already said; delete a file to say it again)

The model is called directly, in the Python environment of ComfyUI's TTS-Audio-Suite: that node hides a crash of its
worker and hands back one second of silence instead. Here a line that comes out silent, or far too short or long for
its words, is said again with another seed, and after TRIES the script stops with an error.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from importlib import import_module
from pathlib import Path

HERE = Path(__file__).resolve().parent
SUITE = Path.home() / "apps/ComfyUI/custom_nodes/TTS-Audio-Suite"
PYTHON = SUITE / "runtimes/shared_legacy_t4/bin/python"
MODEL = Path.home() / "apps/ComfyUI/models/TTS/qwen3_tts/Qwen3-TTS-12Hz-1.7B-CustomVoice"
TRIES = 6
LOUD = 0.02  # a peak below this is silence
PER_CHAR = (0.10, 0.75)  # seconds a character may take, pauses included; short lines get SLACK more
SLACK = 1.4


def fits(seconds: float, peak: float, text: str) -> bool:
    """Is this a voice saying the line, by its loudness and length?"""
    n = max(1, sum("\u3400" <= c <= "\u9fff" for c in text))
    return peak >= LOUD and PER_CHAR[0] * n <= seconds <= PER_CHAR[1] * n + SLACK


def worker(jobs: str, out: str) -> None:
    """Inside the speech environment: say every job into OUT/<file>.wav."""
    sys.path.insert(0, str(SUITE / "engines/qwen3_tts/impl"))
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    model = Qwen3TTSModel.from_pretrained(str(MODEL), device_map="cuda:0", dtype=torch.bfloat16)
    for job in json.loads(Path(jobs).read_text(encoding="utf-8")):
        for k in range(TRIES):
            torch.manual_seed(7 + 101 * k)
            wav, rate = model.generate_custom_voice(text=job["text"].lstrip("…—"), language="Chinese", speaker=job["speaker"], instruct=job["how"])
            seconds, peak = len(wav[0]) / rate, float(abs(wav[0]).max())
            if fits(seconds, peak, job["text"]):
                sf.write(str(Path(out) / f"{job['file']}.wav"), wav[0], rate)
                print(f"ok {job['file']} {seconds:.1f}s try {k + 1} {job['text']}", flush=True)
                break
        else:
            raise SystemExit(f"{job['file']}: no good take in {TRIES} tries (last {seconds:.1f}s, peak {peak:.3f})")


def main() -> None:
    spoken = import_module(sys.argv[2] if len(sys.argv) > 2 else "sealbreaker_story").spoken

    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    words = out / "words.json"
    said = json.loads(words.read_text(encoding="utf-8")) if words.exists() else {}
    rows = spoken()
    keys = {r["file"]: f"{r['speaker']}|{r['how']}|{r['text']}" for r in rows}
    todo = [r for r in rows if said.get(r["file"]) != keys[r["file"]] or not (out / f"{r['file']}.mp3").exists()]
    if todo:
        with tempfile.TemporaryDirectory() as tmp:
            jobs = Path(tmp) / "jobs.json"
            jobs.write_text(json.dumps(todo, ensure_ascii=False), encoding="utf-8")
            subprocess.run([str(PYTHON), str(Path(__file__).resolve()), "--worker", str(jobs), tmp], check=True, env={**os.environ, "CUDA_VISIBLE_DEVICES": "0"})
            # silence off both ends, every voice at one loudness
            clean = ("silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
                     "loudnorm=I=-17:TP=-1.5")
            for r in todo:
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{tmp}/{r['file']}.wav", "-af", clean, "-ar", "44100", "-b:a", "128k",
                                str(out / f"{r['file']}.mp3")], check=True)
                said[r["file"]] = keys[r["file"]]
    words.write_text(json.dumps({k: v for k, v in said.items() if k in keys}, ensure_ascii=False, indent=1), encoding="utf-8")
    for old in out.glob("*.mp3"):
        if old.stem not in keys:
            old.unlink()
    print(f"{len(rows)} lines, {len(todo)} said now")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--worker"]:
        worker(*sys.argv[2:4])
    else:
        sys.path.insert(0, str(HERE))
        main()
