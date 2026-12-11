"""Local Audio, Foley, SFX & Mastering Worker (WF-06).

Provides:
  1. Deterministic ffmpeg mastering (48kHz, silence trim, loudness normalization -14/-16/-20 LUFS, zero clipping)
  2. Local 3-layer Combat Impact Foley synthesizer (Transient 2-8kHz + Body 200-1.5kHz + Sub-Bass 40-120Hz)
     for instant offline combat juice & automated testing (zero cloud dependency, CC0)
  3. Local ComfyUI hooks for Stable Audio Open 1.0 (SFX) & ACE-Step 1.5 Turbo (BGM) under GPU0 lock
"""
from __future__ import annotations

import subprocess
import wave
from pathlib import Path

import numpy as np

from factory.config import PATHS


def _write_wav_16bit(path: Path, samples: np.ndarray, sample_rate: int = 48000) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    peak = float(np.max(np.abs(samples)))
    if peak > 0.95:
        samples = samples * (0.92 / peak)
    pcm = np.clip(samples * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())


def master_audio_ffmpeg(
    src_path: Path,
    dst_path: Path,
    target_lufs: float | None = -14.0,
    sample_rate: int = 48000,
    trim_silence: bool = True,
) -> dict:
    """Normalize loudness, prevent clipping (TP -1.5dB), and export game-ready WAV/OGG via ffmpeg."""
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    filters = ["highpass=f=35"]
    if trim_silence:
        filters.append("silenceremove=start_periods=1:start_silence=0.02:start_threshold=-50dB")
    if target_lufs is not None:  # None for one-shots: loudnorm needs seconds of audio and flattens the attack
        filters.append(f"loudnorm=I={target_lufs}:TP=-1.5:LRA=11")

    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(src_path),
        "-ar",
        str(sample_rate),
        "-af",
        ",".join(filters),
        str(dst_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg mastering failed:\n{proc.stderr[-1500:]}")
    return {
        "src": str(src_path),
        "dst": str(dst_path),
        "target_lufs": target_lufs,
        "sample_rate": sample_rate,
        "output_bytes": dst_path.stat().st_size,
    }


def synthesize_combat_sfx_pack(out_dir: Path | None = None, sample_rate: int = 48000) -> dict:
    """Generate a 3-layer combat impact & swing SFX pack (light/medium/heavy/crit + swing).

    Layers:
      - Transient (2k-8kHz metallic/blade crack)
      - Body/Crunch (200-1.5kHz physical impact)
      - Sub-Bass Thump (45-110Hz downward pitch sweep for heavy/crit weight)
    """
    target = out_dir or (PATHS.data_root / "audio-library/combat_sfx")
    target.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(12345)
    outputs: dict[str, str] = {}

    def make_hit(name: str, dur: float, sub_gain: float, body_gain: float, crack_gain: float, pitch_mul: float):
        n = int(sample_rate * dur)
        t = np.linspace(0.0, dur, n, endpoint=False, dtype=np.float32)

        # Layer 1: Transient crack (filtered noise burst + high metallic ping)
        noise = rng.standard_normal(n).astype(np.float32)
        # Simple high-pass difference for crisp transient
        hp_noise = np.diff(noise, prepend=0.0)
        crack_env = np.exp(-t * 48.0)
        metal = np.sin(2.0 * np.pi * (2400.0 * pitch_mul) * t) * np.exp(-t * 32.0)
        layer_transient = crack_gain * (0.7 * hp_noise * crack_env + 0.3 * metal)

        # Layer 2: Body crunch (band-limited mid punch)
        body_freq = (240.0 * pitch_mul) * np.exp(-t * 10.0) + 95.0
        body_phase = 2.0 * np.pi * np.cumsum(body_freq) / sample_rate
        body_env = np.exp(-t * 22.0)
        layer_body = body_gain * np.tanh(1.8 * np.sin(body_phase) * body_env)

        # Layer 3: Sub-bass thump (chest punch sweep 115Hz -> 42Hz)
        sub_freq = 42.0 + 75.0 * np.exp(-t * 18.0)
        sub_phase = 2.0 * np.pi * np.cumsum(sub_freq) / sample_rate
        sub_env = np.exp(-t * 11.0) * (1.0 - np.exp(-t * 250.0))
        layer_sub = sub_gain * np.sin(sub_phase) * sub_env

        mix = layer_transient + layer_body + layer_sub
        raw_wav = target / f"{name}_raw.wav"
        final_wav = target / f"{name}.wav"
        _write_wav_16bit(raw_wav, mix, sample_rate)
        master_audio_ffmpeg(raw_wav, final_wav, target_lufs=None, sample_rate=sample_rate, trim_silence=False)
        raw_wav.unlink(missing_ok=True)
        outputs[name] = str(final_wav)

    make_hit("sfx_hit_light", 0.22, sub_gain=0.15, body_gain=0.55, crack_gain=0.75, pitch_mul=1.25)
    make_hit("sfx_hit_medium", 0.28, sub_gain=0.45, body_gain=0.75, crack_gain=0.70, pitch_mul=1.0)
    make_hit("sfx_hit_heavy", 0.38, sub_gain=0.85, body_gain=0.85, crack_gain=0.65, pitch_mul=0.82)
    make_hit("sfx_hit_crit", 0.48, sub_gain=1.00, body_gain=0.80, crack_gain=0.95, pitch_mul=1.45)

    # Weapon whoosh / swing
    dur_w = 0.24
    n_w = int(sample_rate * dur_w)
    t_w = np.linspace(0.0, dur_w, n_w, endpoint=False, dtype=np.float32)
    wn = rng.standard_normal(n_w).astype(np.float32)
    # Moving-average smooth for airy whoosh
    kernel = np.ones(18, dtype=np.float32) / 18.0
    whoosh_band = np.convolve(wn, kernel, mode="same")
    env_w = np.sin(np.pi * (t_w / dur_w)) ** 1.6
    raw_w = target / "sfx_swing_raw.wav"
    final_w = target / "sfx_swing.wav"
    _write_wav_16bit(raw_w, whoosh_band * env_w * 0.9, sample_rate)
    master_audio_ffmpeg(raw_w, final_w, target_lufs=None, sample_rate=sample_rate, trim_silence=False)
    raw_w.unlink(missing_ok=True)
    outputs["sfx_swing"] = str(final_w)

    return {"audio_dir": str(target), "files": outputs}


def make_seamless_loop_ffmpeg(src_wav: Path, dst_ogg: Path, crossfade_s: float = 1.5, target_lufs: float = -20.0) -> dict:
    """Create a click-free seamless looping BGM/AMB track using ffmpeg acrossfade + loudness normalization."""
    dst_ogg.parent.mkdir(parents=True, exist_ok=True)
    # Probe duration
    dur_s = float(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(src_wav),
            ],
            text=True,
            timeout=15,
        ).strip()
    )
    cf = min(crossfade_s, max(0.2, dur_s * 0.15))
    body_dur = max(0.5, dur_s - cf)
    # Split tail of length cf, crossfade into head so end wraps seamlessly to start
    fc = (
        f"[0:a]atrim=0:{body_dur:.3f},asetpts=PTS-STARTPTS[main];"
        f"[0:a]atrim={body_dur:.3f}:{dur_s:.3f},asetpts=PTS-STARTPTS[tail];"
        f"[tail][main]acrossfade=d={cf:.3f}:c1=tri:c2=tri,loudnorm=I={target_lufs}:TP=-1.5:LRA=11[out]"
    )
    cmd = ["ffmpeg", "-y", "-i", str(src_wav), "-filter_complex", fc, "-map", "[out]", "-ar", "48000", str(dst_ogg)]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg loop mastering failed:\n{proc.stderr[-1500:]}")
    return {"src": str(src_wav), "dst": str(dst_ogg), "duration_s": round(body_dur, 2), "target_lufs": target_lufs}


def generate_bgm_acestep(
    tags_prompt: str,
    dst_ogg: Path,
    duration_s: float = 30.0,
    seed: int = 42,
    lyrics: str = "[inst]",
) -> dict:
    """Generate instrumental game BGM via local ComfyUI ACE-Step 1.5 Turbo + seamless loop mastering."""
    import glob
    import os
    import time
    from factory.config import PATHS
    from factory.scheduler.gpu_lock import acquire_gpu0
    from factory.utils import comfy_client as comfy

    t0 = time.time()
    dst_ogg.parent.mkdir(parents=True, exist_ok=True)

    prefix = f"gf_audio/bgm_{dst_ogg.stem}_s{seed}"
    graph = {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "ace_step_1.5_turbo_aio.safetensors"}},
        "2": {
            "class_type": "TextEncodeAceStepAudio1.5",
            "inputs": {
                "clip": ["1", 1],
                "tags": tags_prompt,
                "lyrics": lyrics,
                "seed": int(seed),
                "bpm": 110,
                "duration": float(duration_s),
                "timesignature": "4",
                "language": "en",
                "keyscale": "D minor",
                "generate_audio_codes": True,
                "cfg_scale": 2.0,
                "temperature": 0.85,
                "top_p": 0.9,
                "top_k": 0,
                "min_p": 0.0,
            },
        },
        "3": {
            "class_type": "ConditioningZeroOut",
            "inputs": {"conditioning": ["2", 0]},
        },
        "4": {"class_type": "EmptyAceStep1.5LatentAudio", "inputs": {"seconds": float(duration_s), "batch_size": 1}},
        "5": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["1", 0],
                "positive": ["2", 0],
                "negative": ["3", 0],
                "latent_image": ["4", 0],
                "seed": int(seed),
                "steps": 8,
                "cfg": 1.0,
                "sampler_name": "euler",
                "scheduler": "simple",
                "denoise": 1.0,
            },
        },
        "6": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},
        "7": {"class_type": "SaveAudio", "inputs": {"audio": ["6", 0], "filename_prefix": prefix}},
    }

    with acquire_gpu0(job_name=f"audio:acestep:{dst_ogg.stem}", unload_comfy=False):
        comfy.run(graph, timeout=300, label="acestep_bgm")

    cands = sorted(glob.glob(str(PATHS.comfy_output_dir / f"{prefix}*.*")), key=os.path.getmtime)
    if not cands:
        raise FileNotFoundError(f"ACE-Step produced no audio matching {prefix}*")
    loop_res = make_seamless_loop_ffmpeg(Path(cands[-1]), dst_ogg, crossfade_s=1.5, target_lufs=-20.0)
    return {
        "engine": "ace_step_1.5_turbo",
        "tags": tags_prompt,
        "elapsed_s": round(time.time() - t0, 2),
        "license_tier": "commercial_safe",
        **loop_res,
    }


def generate_sfx_stable_audio(prompt: str, dst_wav: Path, duration_s: float = 3.0, seed: int = 42) -> dict:
    """Generate foley/SFX via local ComfyUI Stable Audio Open 1.0 + ffmpeg -14 LUFS mastering."""
    import glob
    import os
    import time
    from factory.config import PATHS
    from factory.scheduler.gpu_lock import acquire_gpu0
    from factory.utils import comfy_client as comfy

    t0 = time.time()
    dst_wav.parent.mkdir(parents=True, exist_ok=True)

    prefix = f"gf_audio/sfx_{dst_wav.stem}_s{seed}"
    graph = {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "stable-audio-open-1.0.safetensors"}},
        "1b": {
            "class_type": "CLIPLoader",
            "inputs": {"clip_name": "t5-base.safetensors", "type": "stable_audio", "device": "default"},
        },
        "2": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["1b", 0]}},
        "3": {"class_type": "CLIPTextEncode", "inputs": {"text": "low quality, noisy, distorted, music, melody, song", "clip": ["1b", 0]}},
        "3b": {
            "class_type": "ConditioningStableAudio",
            "inputs": {
                "positive": ["2", 0],
                "negative": ["3", 0],
                "seconds_start": 0.0,
                "seconds_total": float(duration_s),
            },
        },
        "4": {"class_type": "EmptyLatentAudio", "inputs": {"seconds": max(1.0, float(duration_s)), "batch_size": 1}},
        "5": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["1", 0],
                "positive": ["3b", 0],
                "negative": ["3b", 1],
                "latent_image": ["4", 0],
                "seed": int(seed),
                "steps": 40,
                "cfg": 6.0,
                "sampler_name": "dpmpp_3m_sde",
                "scheduler": "exponential",
                "denoise": 1.0,
            },
        },
        "6": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},
        "7": {"class_type": "SaveAudio", "inputs": {"audio": ["6", 0], "filename_prefix": prefix}},
    }
    with acquire_gpu0(job_name=f"audio:stable_audio:{dst_wav.stem}", unload_comfy=False):
        comfy.run(graph, timeout=240, label="stable_audio_sfx")

    cands = sorted(glob.glob(str(PATHS.comfy_output_dir / f"{prefix}*.*")), key=os.path.getmtime)
    if not cands:
        raise FileNotFoundError(f"Stable Audio produced no file matching {prefix}*")
    m = master_audio_ffmpeg(Path(cands[-1]), dst_wav, target_lufs=-14.0, sample_rate=48000, trim_silence=True)
    return {
        "engine": "stable_audio_open_1.0",
        "prompt": prompt,
        "elapsed_s": round(time.time() - t0, 2),
        "license_tier": "requires_review",  # Stability AI community license revenue threshold
        **m,
    }


def write_dialogue_manifest(entries: list[dict], dst_json: Path) -> Path:
    """Write standardized Dialogue-ID manifest linking text, audio file, emotion, and duration_ms."""
    import json

    dst_json.parent.mkdir(parents=True, exist_ok=True)
    dst_json.write_text(json.dumps({"schema_version": "1.0", "dialogues": entries}, indent=2, ensure_ascii=False), encoding="utf-8")
    return dst_json
