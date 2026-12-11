"""The screenshot step must not run while shaders compile."""
from __future__ import annotations

import subprocess

from cli import ue5_commands


def test_waits_until_no_compile_worker_is_left(monkeypatch):
    codes = iter([0, 0, 1])
    calls = []
    monkeypatch.setattr(ue5_commands.time, "sleep", lambda s: None)
    monkeypatch.setattr(ue5_commands.subprocess, "run", lambda *a, **k: calls.append(1) or subprocess.CompletedProcess(a, next(codes)))
    ue5_commands._wait_for_shaders()
    assert len(calls) == 3
