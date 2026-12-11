"""Combo timing and the walk gate. The in-editor recipes import `unreal`, so it is stubbed."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest import mock

import pytest
from click.testing import CliRunner

from cli import ue5_commands as cmds

KIT = Path(__file__).resolve().parents[1] / "kits/ue5-aaa"
GOOD = {"moved_cm": 2000, "foot_lift_cm": 30.0, "slide_ratio": 0.06, "combo_sections": ["Melee01", "Melee02", "Melee03"]}


@pytest.fixture
def locomotion(monkeypatch):
    monkeypatch.setitem(sys.modules, "unreal", mock.MagicMock())
    monkeypatch.syspath_prepend(str(KIT / "Python"))
    for name in [m for m in sys.modules if m.startswith("gf_ue")]:
        monkeypatch.delitem(sys.modules, name)
    import gf_ue.locomotion as module

    return module


def test_every_press_is_checked_before_the_blend_out(locomotion):
    parts = locomotion.sections_from_windows([(0.433, 0.767), (1.133, 1.683), (2.067, 2.467)])
    assert [p[0] for p in parts] == ["Melee01", "Melee02", "Melee03"]
    for (_, _, check), (_, cut, _) in zip(parts, parts[1:]):
        assert check < cut - locomotion.BLEND_OUT
    assert parts[-1][2] is None


def test_swings_too_close_share_a_section(locomotion):
    assert locomotion.sections_from_windows([(0.4, 0.6), (0.75, 0.9)]) == [("Melee01", 0.0, None)]


@pytest.mark.parametrize(
    ("change", "ok"),
    [
        ({}, True),
        ({"slide_ratio": 0.93}, False),
        ({"slide_ratio": None}, False),
        ({"moved_cm": 10}, False),
        ({"foot_lift_cm": 1.0}, False),
        ({"combo_sections": ["Melee01"]}, False),
        ({"error": "boom"}, False),
    ],
)
def test_walk_verdict(change, ok):
    assert cmds.walk_verdict({**GOOD, **change}) is ok


@pytest.mark.parametrize(("report", "code"), [(GOOD, 0), ({**GOOD, "slide_ratio": 0.9}, 1), (None, 1)])
def test_walktest_command(tmp_path, monkeypatch, report, code):
    (tmp_path / "Demo.uproject").write_text("{}")
    (tmp_path / "Saved/GFJobs").mkdir(parents=True)
    calls = []

    def job(project, source, args=None, **_):
        calls.append(source)
        if "p.walk" in source and report:
            Path(args["o"]).write_text(json.dumps(report))

    clock = iter(range(0, 10_000, 30))
    monkeypatch.setattr(cmds, "_job", job)
    monkeypatch.setattr(cmds.time, "sleep", lambda s: None)
    monkeypatch.setattr(cmds.time, "time", lambda: next(clock))
    r = CliRunner().invoke(cmds.ue5_walktest, [str(tmp_path), "--shots", str(tmp_path / "pics")])
    assert r.exit_code == code, r.output
    assert "p.end()" in calls[-1]


def test_greatsword_spec_locomotion_names_real_clips():
    spec = json.loads((KIT / "specs/greatsword.json").read_text())
    names = [c["name"] for c in spec["clips"]]
    assert set(spec["locomotion"].values()) <= set(names)
    for i, c in enumerate(spec["clips"]):
        assert c.get("upper_from") is None or c["upper_from"] in names[:i]
