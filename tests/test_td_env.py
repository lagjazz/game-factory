"""Battlefield files and simulated smoke, without Blender or the network."""
from __future__ import annotations

import dataclasses
import json
from contextlib import nullcontext
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from factory.workers import flipbook_worker as fb
from factory.workers import td_env


def _frames(folder: Path, count: int, fire: bool, size: int = 32) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for i in range(1, count + 1):
        for name in ("sun", "sky", *(("fire",) if fire else ())):
            Image.new("RGBA", (size, size), (i, i, i, 200)).save(folder / f"{name}_{i:03d}.png")


def test_a_sheet_keeps_the_light_passes_apart(tmp_path):
    _frames(tmp_path, fb.FRAMES, fire=False)
    sheet = np.asarray(fb.pack(tmp_path, lead=0, loop=0))
    assert sheet.shape == (fb.ROWS * 32, fb.COLS * 32, 4)
    assert tuple(sheet[16, 16]) == (1, 1, 0, 200)  # sun, sky, no glow, alpha
    assert sheet[16, 32 + 16][0] == 2  # second frame, one to the right
    assert sheet[0, 0][3] == 0  # nothing touches the border


def test_a_loop_melts_into_its_beginning(tmp_path):
    _frames(tmp_path, 10 + fb.FRAMES, fire=True)
    sheet = np.asarray(fb.pack(tmp_path, lead=10, loop=4))
    first, last = sheet[16, 16][0], sheet[-16, -16][0]
    assert first == 11 and last < 25  # frame 58 is mostly frame 10 now


@pytest.fixture
def lab(tmp_path, monkeypatch):
    monkeypatch.setattr(fb, "PATHS", dataclasses.replace(fb.PATHS, data_root=tmp_path / "data"))
    monkeypatch.setattr(fb, "acquire_gpu0", lambda *a, **k: nullcontext())
    runs = []

    def blender(script, args, timeout):
        job = json.loads(Path(args[0]).read_text())
        runs.append(job["kind"])
        _frames(Path(job["out"]), job["frames"], fire=True)

    monkeypatch.setattr(fb, "_run_blender_script", blender)
    return runs


def test_each_effect_is_simulated_once(lab, tmp_path):
    stale = fb.flipbook_dir() / "puff_0000.webp"
    stale.parent.mkdir(parents=True)
    stale.write_bytes(b"old")
    names = fb.bake_all(tmp_path / "env")
    assert set(names) == set(fb.KINDS) == set(lab)
    assert all((tmp_path / "env" / f).exists() for f in names.values()) and not stale.exists()
    fb.bake_all(tmp_path / "env2")
    assert len(lab) == len(fb.KINDS)


def test_environment_is_complete_and_kept(tmp_path, monkeypatch):
    picture = tmp_path / "t.jpg"
    Image.new("RGB", (8, 8), (90, 80, 70)).save(picture)
    (tmp_path / "x.hdr").write_bytes(b"sky")
    (tmp_path / "tree.glb").write_bytes(b"glb")
    monkeypatch.setattr(td_env, "TILE", 8)
    monkeypatch.setattr(td_env.poly, "download_texture_set", lambda i, r: {"maps": {k: str(picture) for k in ("diff", "nor", "arm")}})
    monkeypatch.setattr(td_env.poly, "download", lambda i, r: {"file": str(tmp_path / "x.hdr")})
    monkeypatch.setattr(td_env, "prepare_model", lambda p: [{"file": str(tmp_path / "tree.glb")}])
    monkeypatch.setattr(td_env, "web_model", lambda p: {"file": str(p), "tris": 10, "height": 2.0, "radius": 1.0})
    baked = []
    monkeypatch.setattr(td_env.flipbook_worker, "bake_all", lambda out: baked.append(1) or {"puff": "puff.webp"})
    out = tmp_path / "env"
    env = td_env.build_td_env("field", "day", out)
    assert Image.open(out / "ground_colour.webp").size == (8, 8 * len(td_env.LAYERS))
    assert len(env["ground"]["metres"]) == len(td_env.LAYERS) and env["models"]["tree"][0]["glb"] == "tree.glb"
    assert td_env.build_td_env("field", "day", out) == env and len(baked) == 1
    with pytest.raises(td_env.ThemeError, match="field"):
        td_env.build_td_env("moon", "day", out)


def test_blender_never_sees_the_gpu_of_strata(monkeypatch):
    from factory.workers import blender_worker

    seen = {}

    def run(cmd, env, **kw):
        seen.update(env)
        return type("P", (), {"returncode": 0, "stdout": "", "stderr": ""})()

    monkeypatch.setattr(blender_worker.subprocess, "run", run)
    blender_worker._run_blender_script("pass", [])
    assert seen["CUDA_VISIBLE_DEVICES"] == "0" and seen["CUDA_DEVICE_ORDER"] == "PCI_BUS_ID"


def test_the_spec_checker_knows_every_theme():
    from factory.pipelines import web_td

    assert set(web_td.THEMES) == set(td_env.THEMES)


def test_snow_paints_itself_white_and_says_so_to_the_kit(tmp_path, monkeypatch):
    """A snow battlefield is painted like no other: never green, dusted with snow, and the kit gets data, not code, telling it to snow."""
    picture = tmp_path / "p.png"
    Image.new("RGB", (8, 8), (200, 210, 225)).save(picture)
    (tmp_path / "x.hdr").write_bytes(b"hdr")
    monkeypatch.setattr(td_env, "TILE", 8)
    monkeypatch.setattr(td_env.poly, "download_texture_set", lambda asset, res: {"maps": {k: str(picture) for k in ("diff", "nor", "arm")}})
    monkeypatch.setattr(td_env.poly, "download", lambda asset, res: {"file": str(tmp_path / "x.hdr")})
    monkeypatch.setattr(td_env, "_models", lambda ids, out: [])
    monkeypatch.setattr(td_env.flipbook_worker, "bake_all", lambda out: {})
    env = td_env.build_td_env("snow", "day", tmp_path / "env")
    assert env["paint"]["green"] == 0  # snow is never tinted grass-green
    assert env["paint"]["frost"] > 0  # plants and rocks come dusted white
    assert env["paint"]["snowfall"] > 0  # the kit reads this and animates falling snow
    assert env["paint"]["air"]  # a pale cold haze, not the warm field one
    assert "ruins" not in env


def test_desert_bakes_the_heat_into_every_layer(tmp_path, monkeypatch):
    """A canyon battlefield is sand on sand: no green anywhere, drifting dust, and every tint runs warm."""
    picture = tmp_path / "p.png"
    Image.new("RGB", (8, 8), (215, 190, 150)).save(picture)
    (tmp_path / "x.hdr").write_bytes(b"hdr")
    monkeypatch.setattr(td_env, "TILE", 8)
    monkeypatch.setattr(td_env.poly, "download_texture_set", lambda asset, res: {"maps": {k: str(picture) for k in ("diff", "nor", "arm")}})
    monkeypatch.setattr(td_env.poly, "download", lambda asset, res: {"file": str(tmp_path / "x.hdr")})
    monkeypatch.setattr(td_env, "_models", lambda ids, out: [])
    monkeypatch.setattr(td_env.flipbook_worker, "bake_all", lambda out: {})
    env = td_env.build_td_env("desert", "dusk", tmp_path / "env")
    assert env["paint"]["green"] == 0  # a desert has no grass to tint green
    assert env["paint"]["dust"] > 0  # the kit reads this and drifts sand motes on the wind
    assert not env["paint"].get("snowfall")  # and it certainly does not snow here
    haze = env["paint"]["air"]["haze"]
    assert (haze >> 16 & 255) > (haze & 255)  # the haze is warm-coloured, unlike the snow air
    rock = env["paint"]["rock"]
    assert rock[0] > rock[2]  # cliffs bake red, not blue


def test_a_city_brings_its_ruined_houses(tmp_path, monkeypatch):
    picture = tmp_path / "p.png"
    Image.new("RGB", (8, 8), (90, 80, 70)).save(picture)
    (tmp_path / "x.hdr").write_bytes(b"hdr")
    monkeypatch.setattr(td_env, "TILE", 8)
    monkeypatch.setattr(td_env.poly, "download_texture_set", lambda asset, res: {"maps": {k: str(picture) for k in ("diff", "nor", "arm")}})
    monkeypatch.setattr(td_env.poly, "download", lambda asset, res: {"file": str(tmp_path / "x.hdr")})
    monkeypatch.setattr(td_env, "_models", lambda ids, out: [])
    monkeypatch.setattr(td_env.flipbook_worker, "bake_all", lambda out: {})
    monkeypatch.setattr(td_env, "build_ruins", lambda out: [{"name": "house_0", "w": 8, "d": 6, "height": 9}])
    env = td_env.build_td_env("city", "night", tmp_path / "env")
    assert env["ruins"] == {"glb": "ruins.glb", "houses": [{"name": "house_0", "w": 8, "d": 6, "height": 9}]}
    assert env["paint"]["green"] == 0
    monkeypatch.setattr(td_env, "ruins_key", lambda: "other houses")
    calls = []
    monkeypatch.setattr(td_env, "build_ruins", lambda out: calls.append(1) or [{"name": "house_apartment", "w": 10, "d": 8, "height": 12}])
    again = td_env.build_td_env("city", "night", tmp_path / "env")
    assert calls and again["ruins"]["houses"][0]["name"] == "house_apartment"  # new houses in the library: built again
    field = td_env.build_td_env("field", "day", tmp_path / "env2")
    assert "ruins" not in field and field["paint"]["green"] == 1


def test_a_prop_in_parts_brings_its_body_not_its_wheels(tmp_path, monkeypatch):
    parts = [tmp_path / f"{n}.glb" for n in ("covered_car_wheel_01", "covered_car_wheel_02", "covered_car")]
    for p in parts:
        p.write_bytes(b"glb")
    monkeypatch.setattr(td_env.poly, "download", lambda i, r: {"file": str(tmp_path / "x.gltf")})
    monkeypatch.setattr(td_env, "prepare_model", lambda p: [{"file": str(f)} for f in parts])
    monkeypatch.setattr(td_env, "web_model", lambda p: {"file": str(p), "tris": 10, "height": 1.3, "radius": 2.2})
    (tmp_path / "out").mkdir()
    found = td_env._models(["covered_car"], tmp_path / "out")
    assert [m["glb"] for m in found] == ["covered_car.glb"]
