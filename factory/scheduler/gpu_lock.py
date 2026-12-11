"""GPU0 cross-process scheduler & VRAM discipline.

GPU1 is reserved for always-on local LLM / VLM (Strata + Strata-Vision).
GPU0 runs ComfyUI / TRELLIS.2 / Espalier / MIA v2 / SkinTokens / UniRig / Audio sequentially.
"""
from __future__ import annotations

import contextlib
import fcntl
import json
import subprocess
import time
from pathlib import Path
from typing import Iterator

import httpx

from factory.config import PATHS


def query_gpus() -> list[dict]:
    """Return live GPU memory stats from nvidia-smi."""
    try:
        out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=index,name,memory.total,memory.used,memory.free,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=5,
        )
    except Exception as exc:
        return [{"error": str(exc)}]

    gpus = []
    for line in out.strip().splitlines():
        parts = [p.strip() for p in line.split(",")]
        if len(parts) >= 6:
            gpus.append(
                {
                    "index": int(parts[0]),
                    "name": parts[1],
                    "mem_total_mb": int(parts[2]),
                    "mem_used_mb": int(parts[3]),
                    "mem_free_mb": int(parts[4]),
                    "util_pct": int(parts[5]),
                }
            )
    return gpus


def free_comfyui_vram(timeout: float = 5.0) -> bool:
    """Ask local ComfyUI on GPU0 to unload models & free VRAM before heavy external GPU jobs."""
    try:
        r = httpx.post(
            f"{PATHS.comfyui_url}/free",
            json={"unload_models": True, "free_memory": True},
            timeout=timeout,
        )
        return r.status_code == 200
    except Exception:
        return False


def check_comfyui_health(timeout: float = 3.0) -> dict:
    try:
        r = httpx.get(f"{PATHS.comfyui_url}/system_stats", timeout=timeout)
        if r.status_code == 200:
            data = r.json()
            return {"ok": True, "url": PATHS.comfyui_url, "system": data.get("system", {})}
        return {"ok": False, "status_code": r.status_code}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


class GPU0BusyError(RuntimeError):
    """GPU0 cannot take this job right now."""


def ue5_editors_on_gpu0() -> list[int]:
    """PIDs of running Unreal editors. Sharing GPU0 with a diffusion job freezes the editor for good."""
    pids = []
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit():
            continue
        try:
            argv = (proc / "cmdline").read_bytes().decode(errors="ignore").split("\0")
        except OSError:
            continue
        # `-game` is a play/streaming session the user started on purpose; only editors block.
        if Path(argv[0]).name == "UnrealEditor" and "-game" not in argv:
            pids.append(int(proc.name))
    return pids


@contextlib.contextmanager
def acquire_gpu0(job_name: str, unload_comfy: bool = True, min_free_mb: int = 12000) -> Iterator[dict]:
    """Exclusive cross-process lock on GPU0 to prevent concurrent OOMs."""
    lock_path: Path = PATHS.gpu0_lock_file
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with open(lock_path, "a+", encoding="utf-8") as fp:
        fcntl.flock(fp.fileno(), fcntl.LOCK_EX)
        try:
            fp.seek(0)
            fp.truncate()
            meta = {"job": job_name, "acquired_at": time.time()}
            fp.write(json.dumps(meta))
            fp.flush()

            editors = ue5_editors_on_gpu0()
            if editors:
                raise GPU0BusyError(
                    f"Unreal editor (pid {editors}) is using GPU0. Run `gf ue5-editor <project> --stop` before GPU jobs."
                )

            if unload_comfy:
                free_comfyui_vram()

            gpus = query_gpus()
            gpu0 = next((g for g in gpus if g.get("index") == 0), None)
            if gpu0 and gpu0["mem_free_mb"] < min_free_mb:
                free_comfyui_vram()
                time.sleep(2.0)
                gpus = query_gpus()
                gpu0 = next((g for g in gpus if g.get("index") == 0), None)
            if gpu0 and gpu0["mem_free_mb"] < min_free_mb:
                raise GPU0BusyError(f"{job_name} needs {min_free_mb} MB on GPU0, only {gpu0['mem_free_mb']} MB free")

            yield {"job": job_name, "gpu0": gpu0}
        finally:
            fp.seek(0)
            fp.truncate()
            fcntl.flock(fp.fileno(), fcntl.LOCK_UN)
