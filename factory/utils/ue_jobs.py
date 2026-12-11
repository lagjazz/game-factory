"""Run Python inside the already-running UE editor (see kits/ue5-aaa/Python/init_unreal.py)."""
from __future__ import annotations

import json
import os
import time
import uuid
from pathlib import Path


class EditorNotRunning(RuntimeError):
    pass


def editor_running(project_dir: Path) -> bool:
    needle = str(project_dir.resolve()) + "/"
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit():
            continue
        try:
            argv = (proc / "cmdline").read_bytes().decode(errors="ignore").split("\0")
        except OSError:
            continue
        if Path(argv[0]).name.startswith("UnrealEditor") and any(needle in a for a in argv[1:]):
            return True
    return False


def run_in_editor(project_dir: Path, code: str, args: dict | None = None, name: str = "gf_job", timeout: float = 600.0) -> dict:
    if not editor_running(project_dir):
        raise EditorNotRunning(f"No editor has {project_dir} open. Start it: gf ue5-editor {project_dir}")
    jobs = project_dir / "Saved/GFJobs"
    jobs.mkdir(parents=True, exist_ok=True)
    stem = f"{time.time_ns()}_{uuid.uuid4().hex[:6]}"
    tmp = jobs / f"{stem}.tmp"
    tmp.write_text(json.dumps({"code": code, "args": args or {}, "name": name}), encoding="utf-8")
    os.replace(tmp, jobs / f"{stem}.job")
    result = jobs / f"{stem}.result"
    deadline = time.time() + timeout
    while time.time() < deadline:
        if result.exists():
            data = json.loads(result.read_text(encoding="utf-8"))
            result.unlink()
            return data
        time.sleep(0.2)
    (jobs / f"{stem}.job").unlink(missing_ok=True)
    raise TimeoutError(f"Editor did not finish {name} within {timeout:.0f}s")
