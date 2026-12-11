import json

import numpy as np
import pytest
import trimesh

from factory.adapters.ue5_project import _uproject, create_ue5_project
from factory.qa.gate_asset_quality import evaluate_asset_quality
from factory.scheduler import gpu_lock
from factory.workers import polyhaven_worker as ph
from factory.workers.sfx_worker import load_spec, trim_one_shot
from factory.workers.uv_worker import prepare_uv_mesh


def test_uv_prep_fixes_unwelded_mesh(tmp_path):
    ball = trimesh.creation.icosphere(subdivisions=5)
    soup = trimesh.Trimesh(ball.vertices[ball.faces].reshape(-1, 3), np.arange(ball.faces.size).reshape(-1, 3), process=False)
    src, dst = tmp_path / "soup.glb", tmp_path / "out.glb"
    soup.export(str(src))
    res = prepare_uv_mesh(src, dst, target_faces=4000, tex_size=1024)
    assert res["uv_charts"] < 100
    got = {c["name"]: c["passed"] for c in evaluate_asset_quality(dst)["checks"]}
    assert got["uv_islands"] and got["uv_coverage"] and got["smooth_shading"]


def test_uv_prep_rejects_silly_budget(tmp_path):
    with pytest.raises(ValueError):
        prepare_uv_mesh(tmp_path / "x.glb", tmp_path / "y.glb", target_faces=3)


@pytest.mark.parametrize("rel", ["../evil", "/etc/passwd", "a/../../b", "", "a\\..\\b"])
def test_polyhaven_refuses_path_traversal(tmp_path, rel):
    with pytest.raises(ValueError):
        ph.safe_target(tmp_path, rel)


def test_polyhaven_accepts_nested(tmp_path):
    assert ph.safe_target(tmp_path, "textures/a.jpg") == (tmp_path / "textures/a.jpg").resolve()


@pytest.mark.parametrize("url", ["http://dl.polyhaven.org/x", "https://evil.example/x"])
def test_polyhaven_refuses_other_hosts(tmp_path, url):
    with pytest.raises(ValueError):
        ph._fetch(url, tmp_path / "f", None)


def test_trim_keeps_transient_and_peak():
    sr = 48000
    x = np.zeros(sr * 2)
    x[sr : sr + 4800] = 0.5 * np.exp(-np.arange(4800) / 900)
    y = trim_one_shot(x, sr, 1.0)
    assert len(y) < 0.2 * sr
    assert np.argmax(np.abs(y)) < 0.01 * sr
    assert np.abs(y).max() == pytest.approx(10 ** (-3 / 20), abs=1e-3)


def test_trim_rejects_silence():
    with pytest.raises(ValueError):
        trim_one_shot(np.zeros(1000), 48000, 1.0)


@pytest.mark.parametrize(
    "event", [{"id": "../x", "prompt": "a"}, {"id": "ok"}, {"id": "ok", "prompt": "a", "variants": 99}, {"id": "ok", "prompt": "a", "seconds": 900}]
)
def test_sfx_spec_validation(tmp_path, event):
    p = tmp_path / "s.json"
    p.write_text(json.dumps({"events": [event]}))
    with pytest.raises(ValueError):
        load_spec(p)


def test_ue_project_name_and_directory_guards(tmp_path):
    with pytest.raises(ValueError):
        create_ue5_project(tmp_path / "p", "bad name")
    (tmp_path / "keep.txt").write_text("x")
    with pytest.raises(FileExistsError):
        create_ue5_project(tmp_path, "GoodName")


def test_uproject_keeps_editor_plugins_out_of_the_game():
    plugins = {p["Name"]: p for p in _uproject("X", True)["Plugins"]}
    assert plugins["ModelContextProtocol"]["TargetAllowList"] == ["Editor"]
    assert "TargetAllowList" not in plugins["MotionWarping"]


@pytest.fixture
def lock(tmp_path, monkeypatch):
    class P:
        gpu0_lock_file = tmp_path / "l"

    monkeypatch.setattr(gpu_lock, "PATHS", P)
    monkeypatch.setattr(gpu_lock, "free_comfyui_vram", lambda: True)
    monkeypatch.setattr(gpu_lock.time, "sleep", lambda _s: None)
    monkeypatch.setattr(gpu_lock, "ue5_editors_on_gpu0", lambda: [])
    monkeypatch.setattr(gpu_lock, "query_gpus", lambda: [{"index": 0, "mem_free_mb": 20000}])
    return monkeypatch


def test_gpu_lock_grants(lock):
    with gpu_lock.acquire_gpu0("job") as g:
        assert g["gpu0"]["mem_free_mb"] == 20000


def test_gpu_lock_refuses_while_editor_runs(lock):
    lock.setattr(gpu_lock, "ue5_editors_on_gpu0", lambda: [42])
    with pytest.raises(gpu_lock.GPU0BusyError), gpu_lock.acquire_gpu0("job"):
        pass


def test_gpu_lock_refuses_when_vram_short(lock):
    lock.setattr(gpu_lock, "query_gpus", lambda: [{"index": 0, "mem_free_mb": 1000}])
    with pytest.raises(gpu_lock.GPU0BusyError), gpu_lock.acquire_gpu0("job"):
        pass
