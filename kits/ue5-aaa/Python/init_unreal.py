"""Auto-loaded by the editor. Runs job files dropped by `gf ue5-py` into Saved/GFJobs.

Keeps one warm editor instead of a ~70 s cold start per script. Jobs are ordinary local files in the
project's own Saved directory, i.e. the same trust level as this file; no network port is opened.
"""
import io
import json
import os
import sys
import time
import traceback
from contextlib import redirect_stderr, redirect_stdout

import unreal

JOBS = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "GFJobs")
POLL_SECONDS = 0.5
os.makedirs(JOBS, exist_ok=True)
_last = [0.0]
_busy = [False]


def _run(path):
    with open(path, encoding="utf-8") as fp:
        job = json.load(fp)
    os.remove(path)
    out = io.StringIO()
    result = {"ok": True}
    scope = {"__name__": "__gf_job__", "ARGS": job.get("args", {}), "unreal": unreal}
    started = time.time()
    for mod in [m for m in sys.modules if m == "gf_ue" or m.startswith("gf_ue.")]:
        del sys.modules[mod]  # pick up edited recipes without restarting the editor
    try:
        with redirect_stdout(out), redirect_stderr(out):
            exec(compile(job["code"], job.get("name", "gf_job"), "exec"), scope)
        result["result"] = scope.get("RESULT")
    except BaseException:
        result["ok"] = False
        result["error"] = traceback.format_exc()
    result["stdout"] = out.getvalue()[-20000:]
    result["elapsed_s"] = round(time.time() - started, 2)
    done = path[: -len(".job")] + ".result"
    with open(done + ".tmp", "w", encoding="utf-8") as fp:
        json.dump(result, fp, default=str)
    os.replace(done + ".tmp", done)


def _tick(_delta):
    now = time.time()
    if _busy[0] or now - _last[0] < POLL_SECONDS:
        return
    _last[0] = now
    jobs = sorted(f for f in os.listdir(JOBS) if f.endswith(".job"))
    if not jobs:
        return
    _busy[0] = True
    try:
        _run(os.path.join(JOBS, jobs[0]))
    except Exception:
        unreal.log_error("GF job runner: " + traceback.format_exc())
    finally:
        _busy[0] = False


unreal.register_slate_post_tick_callback(_tick)
unreal.log("GF job runner watching " + JOBS)
