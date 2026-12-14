"""Playtest gate, Niagara specs, text-to-motion and the gameplay block: no Unreal, GPU or Blender."""
from __future__ import annotations

import contextlib
import json
from pathlib import Path

import pytest
from click.testing import CliRunner

from cli import asset_commands
from cli import ue5_commands as cmds
from factory.pipelines.scene_spec import SceneSpecError, _validate_gameplay
from factory.workers import kimodo_worker, motion_strip, ue_vfx

FIGHT = {"ended": "enemies dead", "fps": 60, "enemies": 2, "killed": 2, "enemies_moved_cm": [500, 10], "enemies_attacked": 1, "player_hp": [5, 4]}


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        ({}, None),
        ({"ended": "player died", "killed": 0}, None),
        ({"enemies_moved_cm": [0, 0]}, "never moved"),
        ({"enemies_attacked": 0}, "never attacked"),
        ({"killed": 0, "ended": "time up"}, "nothing died"),
        ({"fps": 12}, "fps"),
        ({"enemies": 0}, "no enemies"),
        ({"error": "boom"}, "boom"),
    ],
)
def test_fight_verdict(change, problem):
    found = cmds.fight_problems({**FIGHT, **change})
    assert not found if problem is None else problem in found[0]


def _project(tmp_path: Path) -> Path:
    (tmp_path / "Demo.uproject").write_text("{}")
    (tmp_path / "Saved/GFJobs").mkdir(parents=True)
    return tmp_path


@pytest.mark.parametrize(("report", "code"), [(FIGHT, 0), ({**FIGHT, "killed": 0, "ended": "time up"}, 1), (None, 1)])
def test_playtest_command(tmp_path, monkeypatch, report, code):
    calls = []

    def job(project, source, args=None, **_):
        calls.append(source)
        if "p.fight" in source and report:
            Path(args["o"]).write_text(json.dumps(report))

    clock = iter(range(0, 10_000, 40))
    monkeypatch.setattr(cmds, "_job", job)
    monkeypatch.setattr(cmds.time, "sleep", lambda s: None)
    monkeypatch.setattr(cmds.time, "time", lambda: next(clock))
    r = CliRunner().invoke(cmds.ue5_playtest, [str(_project(tmp_path)), "/Game/M", "--shots", str(tmp_path / "p")])
    assert r.exit_code == code, r.output
    assert "p.end()" in calls[-1]


def test_navigation_is_resized_before_it_is_baked(tmp_path, monkeypatch):
    order = []

    def job(project, source, args=None, **_):
        order.append(source.rsplit(".", 1)[-1].split("(")[0])
        return {"result": ["stuck"]}

    monkeypatch.setattr(cmds, "_job", job)
    monkeypatch.setattr(cmds.time, "sleep", lambda s: None)
    assert cmds._bake_navigation(tmp_path, [[0, 0]]) == ["stuck"]
    assert order[:2] == ["resize_navigation", "bake_navigation"]


# ---- Niagara ---------------------------------------------------------------


class FakeNiagara:
    def __init__(self):
        self.calls = []

    def __call__(self, tool, args):
        self.calls.append((tool, args))
        return {
            "GetSystemSummary": {"emitters": [{"emitterName": "Burst"}, {"emitterName": "Ribbon"}]},
            "GetEmitterTopology": {"stacks": [{"scriptName": "SpawnScript", "modules": [{"moduleName": "Init"}]}]},
            "GetEmitterInputValues": [
                {
                    "moduleName": "Init",
                    "inputs": [
                        {"name": "Color", "value": {"struct": "C", "value": {"r": 1, "g": 1, "b": 1, "a": 1}}},
                        {"name": "Life", "value": {"struct": "F", "value": {"value": 1}}},
                    ],
                }
            ],
        }.get(tool)


def test_vfx_keeps_types_and_finds_the_script():
    fake = FakeNiagara()
    changed = ue_vfx.apply(fake, "/Game/X.X", {"remove": ["Ribbon", "Absent"], "set": {"Burst": {"Init.Color": [9, 8, 7, 1], "Init.Life": 0.2}}})
    assert changed == ["removed Ribbon", "Init.Color", "Init.Life"]
    color, life = (a for t, a in fake.calls if t == "SetStackInputData")
    assert color["inputData"] == {"struct": "C", "value": {"r": 9, "g": 8, "b": 7, "a": 1}}
    assert life["inputData"]["value"] == {"value": 0.2}
    assert color["stackInputRef"]["scriptName"] == "SpawnScript"


@pytest.mark.parametrize("settings", [{"Nope": {}}, {"Burst": {"Init.Nope": 1}}, {"Burst": {"Init.Color": [1, 2]}}, {"Burst": {"Init.Color": 1}}])
def test_vfx_explains_mistakes(settings):
    with pytest.raises(ue_vfx.VfxError):
        ue_vfx.apply(FakeNiagara(), "/Game/X.X", {"set": settings})


def test_vfx_command(tmp_path, monkeypatch):
    fake = FakeNiagara()

    class Mcp:
        def tool(self, name, args):
            return json.dumps({"returnValue": fake(args["tool_name"], args["arguments"])})

    monkeypatch.setattr(cmds, "UnrealMCP", Mcp)
    monkeypatch.setattr(cmds, "_job", lambda *a, **k: {"ok": True})
    spec = tmp_path / "v.json"
    spec.write_text(json.dumps({"name": "NS_X", "template": "/T", "set": {"Burst": {"Init.Life": 0.2}}}))
    r = CliRunner().invoke(cmds.ue5_vfx, [str(tmp_path), str(spec)])
    assert r.exit_code == 0 and "NS_X" in r.output
    spec.write_text(json.dumps({"name": "NS_X", "template": "/T", "set": {"Nope": {}}}))
    assert "have: Burst" in CliRunner().invoke(cmds.ue5_vfx, [str(tmp_path), str(spec)]).output


# ---- text to motion --------------------------------------------------------


@pytest.fixture
def kimodo(tmp_path, monkeypatch):
    exe = tmp_path / "app/.venv/bin/kimodo_gen"
    exe.parent.mkdir(parents=True)
    exe.write_text("")
    monkeypatch.setattr(kimodo_worker, "APP", tmp_path / "app")
    monkeypatch.setattr(kimodo_worker, "acquire_gpu0", lambda *a, **k: contextlib.nullcontext())

    class Done:
        returncode, stderr = 0, ""

    def run(cmd, **k):
        stem = Path(cmd[cmd.index("--output") + 1])
        for i in range(int(cmd[cmd.index("--num_samples") + 1])):
            stem.with_name(f"take_{i}.bvh").write_text("HIERARCHY")
        return Done()

    monkeypatch.setattr(kimodo_worker.subprocess, "run", run)
    monkeypatch.setattr(kimodo_worker, "_run_blender_script", lambda script, args: Path(args[1]).write_text("fbx"))
    monkeypatch.setattr(motion_strip, "strip", lambda model, out, *a, **k: {"seconds": 3.0})  # no Blender in tests
    return tmp_path


def test_motion_gives_every_take(kimodo):
    r = CliRunner().invoke(asset_commands.motion, ["a person waves", str(kimodo / "o"), "--samples", "2", "--generator", "kimodo"])
    assert r.exit_code == 0, r.output
    assert sorted(p.name for p in (kimodo / "o").glob("*.fbx")) == ["take_00.fbx", "take_01.fbx"]


@pytest.mark.parametrize("args", [[" "], ["x", "--seconds", "60"], ["x", "--samples", "99"]])
def test_motion_rejects_bad_requests(kimodo, args):
    assert CliRunner().invoke(asset_commands.motion, [args[0], str(kimodo / "o"), *args[1:], "--generator", "kimodo"]).exit_code != 0


def test_motion_with_hymotion_converts_every_take(tmp_path, monkeypatch):
    from factory.workers import hymotion_worker

    comfy_out = tmp_path / "comfy"
    from types import SimpleNamespace

    monkeypatch.setattr(hymotion_worker, "PATHS", SimpleNamespace(comfy_output_dir=comfy_out))
    monkeypatch.setattr(hymotion_worker, "acquire_gpu0", lambda *a, **k: contextlib.nullcontext())

    def run(graph, **k):
        job = comfy_out / graph["5"]["inputs"]["output_dir"]
        job.mkdir(parents=True)
        for i in range(graph["4"]["inputs"]["num_samples"]):
            (job / f"take_x_{i:03d}.fbx").write_text("smplh")
        return {}

    converted = []
    monkeypatch.setattr(hymotion_worker.comfy, "run", run)
    monkeypatch.setattr(hymotion_worker, "_run_blender_script", lambda script, args: (converted.append(args), Path(args[1]).write_text("fbx")))
    monkeypatch.setattr(motion_strip, "strip", lambda model, out, *a, **k: {"seconds": 3.0})
    r = CliRunner().invoke(asset_commands.motion, ["A person waves.", str(tmp_path / "o"), "--samples", "3"])
    assert r.exit_code == 0, r.output
    assert sorted(p.name for p in (tmp_path / "o").glob("*.fbx")) == ["take_00.fbx", "take_01.fbx", "take_02.fbx"]
    assert len(converted) == 3 and '"Pelvis": "Hips"' in converted[0][2]  # SMPL-H -> Mixamo names, to Blender


def test_motion_with_hymotion_refuses_chinese(tmp_path):
    r = CliRunner().invoke(asset_commands.motion, ["一个人挥手", str(tmp_path / "o")])
    assert r.exit_code != 0 and "English" in r.output


# ---- gameplay block --------------------------------------------------------


@pytest.mark.parametrize(
    ("block", "ok"),
    [
        (None, True),
        ({"start": [0, 0], "arena": [-5, -5, 5, 5], "enemies": [[1, 1]]}, True),
        ({"start": [0], "arena": [-5, -5, 5, 5]}, False),
        ({"start": [0, 0], "arena": [5, 5, -5, -5]}, False),
        ({"start": [0, 0], "arena": [-5, -5, 5, 5], "enemies": [[9, 9]]}, False),
    ],
)
def test_gameplay_block(block, ok):
    with contextlib.nullcontext() if ok else pytest.raises(SceneSpecError):
        _validate_gameplay(block)
