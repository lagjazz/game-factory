"""gf ue-export --textures: the flag must reach the Unreal half and ask it for a Texture2D pass."""
import ast
import json
from pathlib import Path

from factory.workers import ue_export


def _write(root: Path, *rels: str) -> Path:
    for rel in rels:
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes(b"x")
    return root


def _fake_run(seen):
    def fake_run(script, log, project_dir=None, timeout=0):
        seen["script"] = script
        for line in script.splitlines():
            if line.startswith("JOB = json.loads("):
                seen["job"] = json.loads(ast.literal_eval(line[len("JOB = json.loads("):-1]))
        Path(seen["job"]["report"]).write_text(json.dumps({"done": [], "failed": [], "skeletons": {}, "materials": {}, "colors": {}, "slots": {}}))
        return {"returncode": 0}

    return fake_run


def test_textures_reach_the_job_and_the_script(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr("factory.adapters.ue5_adapter.run_ue5_python", _fake_run(seen))
    src = _write(tmp_path / "FX", "Textures/T_Slash.uasset")
    ue_export.export(src, tmp_path / "out", textures=True)
    assert seen["job"]["textures"] is True
    assert "Texture2D" in seen["script"]
    assert "save_texture(" in seen["script"]


def test_default_run_does_not_ask_for_textures(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr("factory.adapters.ue5_adapter.run_ue5_python", _fake_run(seen))
    src = _write(tmp_path / "FX", "Textures/T_Slash.uasset")
    ue_export.export(src, tmp_path / "out")
    assert seen["job"]["textures"] is False
