"""Cutting game sounds out of a downloaded sound library."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from click.testing import CliRunner

from factory.workers import sfx_library as lib
from factory.workers import sfx_worker

SR = 48000


def _hits(at: list[float], total: float, gain: list[float] | None = None) -> np.ndarray:
    x = np.zeros(int(total * SR))
    rng = np.random.default_rng(1)
    for n, t in enumerate(at):
        k = int(0.2 * SR)
        burst = rng.standard_normal(k) * np.exp(-np.arange(k) / (0.04 * SR)) * 0.2
        x[int(t * SR) : int(t * SR) + k] += burst * (gain[n] if gain else 1.0)
    return x


@pytest.fixture
def library(tmp_path: Path, monkeypatch) -> Path:
    root = tmp_path / "lib/b1/Maker - Medieval Weapons"
    root.mkdir(parents=True)
    sf.write(root / "Sword Cuts, Metallic.wav", _hits([0.5, 2.0, 3.5], 5.0), SR)
    sf.write(root / "Sword Shield.wav", _hits([0.2], 1.0), SR)
    monkeypatch.setattr(lib, "library_dir", lambda: tmp_path / "lib")
    return tmp_path


def test_find_needs_every_word_and_also_reads_the_folder(library):
    assert [p.name for p in lib.find("sword cuts")] == ["Sword Cuts, Metallic.wav"]
    assert len(lib.find("MEDIEVAL")) == 2
    assert lib.find("spaceship") == []


def test_one_names_the_problem(library):
    with pytest.raises(ValueError, match="nothing"):
        lib.one("spaceship")
    with pytest.raises(ValueError, match="Sword Shield"):
        lib.one("sword")
    assert lib.one("sword shield").name == "Sword Shield.wav"


def test_takes_are_split_at_the_silences():
    takes = lib.split_takes(_hits([0.5, 2.0, 3.5], 5.0), SR)
    assert len(takes) == 3
    assert [round(a / SR, 1) for a, _ in takes] == [0.5, 2.0, 3.5]


def test_the_loudest_takes_win():
    takes = lib.split_takes(_hits([0.5, 2.0, 3.5], 5.0, [1.0, 0.3, 0.9]), SR)
    assert [round(a / SR, 1) for a, _ in lib.loudest(takes, _hits([0.5, 2.0, 3.5], 5.0, [1.0, 0.3, 0.9]), 2)] == [0.5, 3.5]


def test_sfx_set_from_the_library_needs_no_gpu(library, tmp_path, monkeypatch):
    monkeypatch.setattr(sfx_worker, "acquire_gpu0", lambda *a, **k: pytest.fail("took the GPU"))
    spec = tmp_path / "s.json"
    spec.write_text(json.dumps({"events": [{"id": "cut", "from": "sword cuts", "seconds": 0.5, "variants": 4}]}))
    out = sfx_worker.generate_sfx_set(spec, tmp_path / "o")
    files = out["events"]["cut"]
    assert len(files) == 3  # only three takes exist
    x, sr = sf.read(files[0])
    assert sr == SR and len(x) <= 0.5 * SR and 0.68 < np.abs(x).max() < 0.72
    assert "Sonniss" in out["sources"]["cut"]["license"]


def test_several_sources_for_one_event(library, tmp_path):
    spec = tmp_path / "s.json"
    spec.write_text(json.dumps({"events": [{"id": "cut", "from": ["sword cuts", "sword shield"], "variants": 4}]}))
    assert len(sfx_worker.generate_sfx_set(spec, tmp_path / "o")["events"]["cut"]) == 4


def test_loops_are_long_and_seamless(library, tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr(lib, "make_seamless_loop_ffmpeg", lambda src, dst, **k: (seen.update(n=len(sf.read(src)[0]) / SR), sf.write(dst, np.zeros(100), SR)))
    spec = tmp_path / "s.json"
    spec.write_text(json.dumps({"events": [{"id": "wind", "from": "sword cuts", "loop": True, "seconds": 4}]}))
    out = sfx_worker.generate_sfx_set(spec, tmp_path / "o")
    assert out["events"]["wind"][0].endswith("wind_01.wav") and seen["n"] == pytest.approx(4, abs=0.1)


@pytest.mark.parametrize("event", [{"id": "a"}, {"id": "a", "prompt": "x", "from": "y"}, {"id": "a", "prompt": "x", "loop": True}])
def test_bad_events(event, tmp_path):
    spec = tmp_path / "s.json"
    spec.write_text(json.dumps({"events": [event]}))
    with pytest.raises(ValueError):
        sfx_worker.load_spec(spec)


def test_the_command_lists_matches(library):
    from cli.gf import main

    r = CliRunner().invoke(main, ["sfx-find", "sword", "cuts"])
    assert r.exit_code == 0 and "Sword Cuts" in r.output and "3" in r.output
    assert CliRunner().invoke(main, ["sfx-find", "spaceship"]).exit_code != 0


def test_shipped_specs_are_valid():
    for p in (Path(__file__).parents[1] / "kits").glob("**/*sfx*.json"):
        assert sfx_worker.load_spec(p)


def test_a_hit_starts_at_the_impact_not_at_the_swing():
    rng = np.random.default_rng(2)
    n = int(0.3 * SR)
    swing = rng.standard_normal(n) * np.linspace(0, 0.08, n)
    x = np.concatenate([swing, _hits([0.0], 0.6, [4.0])])
    assert abs(lib.impact_at(x, SR) / SR - 0.3) < 0.015


def test_the_spec_can_ask_for_the_impact(library, tmp_path, monkeypatch):
    monkeypatch.setattr(lib, "impact_at", lambda x, sr: len(x) // 2)
    spec = tmp_path / "s.json"
    for extra, name in (({}, "a"), ({"at": "impact"}, "b")):
        spec.write_text(json.dumps({"events": [{"id": name, "from": "sword shield", "seconds": 5, **extra}]}))
        if name == "a":
            sfx_worker.generate_sfx_set(spec, tmp_path / "o")
        else:
            with pytest.raises(ValueError, match="silent"):  # half of this take is silence
                sfx_worker.generate_sfx_set(spec, tmp_path / "o")
    spec.write_text(json.dumps({"events": [{"id": "a", "from": "x", "at": "end"}]}))
    with pytest.raises(ValueError, match="impact"):
        sfx_worker.load_spec(spec)


def test_a_second_set_in_the_same_folder_keeps_the_first(library, tmp_path):
    spec = tmp_path / "s.json"
    for name in ("one", "two"):
        spec.write_text(json.dumps({"events": [{"id": name, "from": "sword cuts"}]}))
        sfx_worker.generate_sfx_set(spec, tmp_path / "o")
    saved = json.loads((tmp_path / "o/sfx_manifest.json").read_text())
    assert set(saved["events"]) == {"one", "two"} == set(saved["sources"])
