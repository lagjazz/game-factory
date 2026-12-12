"""Editor jobs, MCP client, project scaffold and the ue5 commands, all without starting Unreal."""
from __future__ import annotations

import dataclasses
import json
import threading
import time
from pathlib import Path

import httpx
import pytest
from click.testing import CliRunner

from cli import ue5_commands as cmds
from factory.adapters import ue5_project as proj
from factory.utils import ue_jobs, ue_mcp
from factory.workers import model_prep_worker, polyhaven_worker, sfx_worker


@pytest.fixture
def project(tmp_path: Path) -> Path:
    (tmp_path / "Demo.uproject").write_text("{}")
    return tmp_path


# ---- job files -------------------------------------------------------------


def _answer(project: Path, reply: dict) -> threading.Thread:
    def run() -> None:
        jobs = project / "Saved/GFJobs"
        for _ in range(100):
            for job in jobs.glob("*.job"):
                job.with_suffix(".result").write_text(json.dumps(reply))
                return
            time.sleep(0.02)

    t = threading.Thread(target=run)
    t.start()
    return t


def test_job_round_trip(project, monkeypatch):
    monkeypatch.setattr(ue_jobs, "editor_running", lambda p: True)
    t = _answer(project, {"ok": True, "result": 7})
    assert ue_jobs.run_in_editor(project, "RESULT = 7", timeout=5)["result"] == 7
    t.join()


def test_job_needs_an_editor(project):
    with pytest.raises(ue_jobs.EditorNotRunning):
        ue_jobs.run_in_editor(project, "")


def test_job_timeout_withdraws_the_job(project, monkeypatch):
    monkeypatch.setattr(ue_jobs, "editor_running", lambda p: True)
    with pytest.raises(TimeoutError):
        ue_jobs.run_in_editor(project, "", timeout=0.3)
    assert not list((project / "Saved/GFJobs").glob("*.job"))


# ---- MCP -------------------------------------------------------------------


class FakeServer:
    def __init__(self, reply: dict, status: int = 200, sse: bool = False) -> None:
        self.reply, self.status, self.sse, self.seen = reply, status, sse, []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        self.seen.append((body, dict(request.headers)))
        if body["method"] in ("initialize", "notifications/initialized"):
            return httpx.Response(200, json={"result": {}}, headers={"mcp-session-id": "s1"})
        if self.sse:
            return httpx.Response(200, text=f"data: {json.dumps(self.reply)}\n", headers={"content-type": "text/event-stream"})
        return httpx.Response(self.status, json=self.reply)


def _mcp(monkeypatch, server) -> ue_mcp.UnrealMCP:
    real = httpx.Client
    monkeypatch.setattr(ue_mcp.httpx, "Client", lambda **k: real(transport=httpx.MockTransport(server)))
    return ue_mcp.UnrealMCP()


@pytest.mark.parametrize("sse", [False, True])
def test_mcp_call_keeps_the_session(monkeypatch, sse):
    server = FakeServer({"result": {"content": [{"type": "text", "text": "hi"}], "tools": [{"name": "x"}]}}, sse=sse)
    mcp = _mcp(monkeypatch, server)
    assert "hi" in mcp.tool("list_toolsets")
    assert mcp.tools() == [{"name": "x"}]
    assert server.seen[-1][1]["mcp-session-id"] == "s1"


@pytest.mark.parametrize(("reply", "status"), [({"error": {"code": 1}}, 200), ({}, 500)])
def test_mcp_errors_are_raised(monkeypatch, reply, status):
    with pytest.raises(ue_mcp.UnrealMCPError):
        _mcp(monkeypatch, FakeServer(reply, status)).tools()


def test_mcp_without_editor_says_how_to_start_it(monkeypatch):
    def refuse(request):
        raise httpx.ConnectError("no")

    with pytest.raises(ue_mcp.UnrealMCPError, match="gf ue5-editor"):
        _mcp(monkeypatch, refuse)


# ---- scaffold --------------------------------------------------------------


@pytest.fixture
def engine(tmp_path, monkeypatch) -> Path:
    root = tmp_path / "engine"
    t = root / "Templates" / proj.KINDS["melee"].template
    src = t / "Source" / proj.KINDS["melee"].template
    src.mkdir(parents=True)
    (src / f"{proj.KINDS['melee'].template}.h").write_text(f"class {proj.KINDS['melee'].template};")
    for target in ("", "Editor"):
        (t / "Source" / f"{proj.KINDS['melee'].template}{target}.Target.cs").write_text(proj.KINDS["melee"].template)
    (t / "Content").mkdir()
    asset = t / "Content/a.uasset"
    asset.write_text("x")
    asset.chmod(0o444)
    (t / "Config").mkdir()
    for ini in ("DefaultEditor", "DefaultGame", "DefaultInput", "DefaultEngine"):
        (t / f"Config/{ini}.ini").write_text("[A]\nMap=/Game/ThirdPerson/Lvl_ThirdPerson.Lvl_ThirdPerson\n")
    for _, pack in proj.KINDS["melee"].packs:
        (root / "Templates/TemplateResources/High" / pack / "Content").mkdir(parents=True)
    monkeypatch.setattr(proj, "PATHS", dataclasses.replace(proj.PATHS, ue5_root=root))
    return root


def test_scaffold_creates_a_usable_project(engine, tmp_path):
    out = tmp_path / "game"
    res = proj.create_ue5_project(out, "MyGame")
    assert Path(res["project"]).name == "MyGame.uproject"
    uproject = json.loads(Path(res["project"]).read_text())
    assert any(m["Name"] == "GameFactoryCombat" for m in uproject["Modules"])
    assert (out / "Content/Python/gf_ue/scene.py").exists()
    assert "Lvl_Combat" in (out / "Config/DefaultEngine.ini").read_text()
    (out / "Content/a.uasset").write_text("writable")


def test_shooter_kind_uses_epics_shooter_template(engine, tmp_path):
    kind = proj.KINDS["shooter"]
    root = engine / "Templates" / kind.template
    (root / "Source" / kind.template).mkdir(parents=True)
    (root / "Source" / kind.template / f"{kind.template}.h").write_text(f"class {kind.template};")
    for target in ("", "Editor"):
        (root / "Source" / f"{kind.template}{target}.Target.cs").write_text(f'ExtraModuleNames.Add("{kind.template}");')
    (root / "Content").mkdir()
    (root / "Config").mkdir()
    for ini in ("DefaultEditor", "DefaultGame", "DefaultInput"):
        (root / f"Config/{ini}.ini").write_text("")
    (root / "Config/DefaultEngine.ini").write_text(f"EditorStartupMap={kind.start_map[0]}\n")
    for detail, pack in kind.packs:
        d = engine / "Templates/TemplateResources" / detail / pack / "Content"
        d.mkdir(parents=True, exist_ok=True)
        (d / "a.uasset").write_text("x")

    out = tmp_path / "game"
    res = proj.create_ue5_project(out, "MyWar", "shooter")
    assert res["kind"] == "shooter"
    ini = (out / "Config/DefaultEngine.ini").read_text()
    assert "Lvl_Shooter" in ini and "TP_FirstPersonCharacter" in ini and "TP_ThirdPerson" not in ini
    assert (out / "Content/Weapons/a.uasset").exists()
    assert (out / "Source/MyWar/MyWar.h").read_text() == "class MyWar;"
    assert "GameFactoryCombat" in (out / "Source/MyWar.Target.cs").read_text()


def test_unknown_kind_names_the_choices(engine, tmp_path):
    with pytest.raises(ValueError, match="melee, shooter"):
        proj.create_ue5_project(tmp_path / "g", "MyGame", "racing")


@pytest.mark.parametrize("name", ["1abc", "a b", "x", "../evil"])
def test_scaffold_rejects_bad_names(engine, tmp_path, name):
    with pytest.raises(ValueError):
        proj.create_ue5_project(tmp_path / "g", name)


def test_scaffold_never_overwrites(engine, tmp_path):
    out = tmp_path / "game"
    out.mkdir()
    (out / "keep").write_text("x")
    with pytest.raises(FileExistsError):
        proj.create_ue5_project(out, "MyGame")


@pytest.mark.parametrize(("code", "ok"), [(0, True), (3, False)])
def test_build_reports_errors(engine, project, code, ok):
    script = engine / "Engine/Build/BatchFiles/Linux/Build.sh"
    script.parent.mkdir(parents=True)
    script.write_text(f"#!/bin/sh\necho 'a.cpp: error: boom'\nexit {code}\n")
    script.chmod(0o755)
    res = proj.build_ue5_project(project / "Demo.uproject")
    assert res["ok"] is ok and "boom" in res["errors"][0]


# ---- commands --------------------------------------------------------------


@pytest.fixture
def editor(monkeypatch):
    """Commands talk to this instead of Unreal. Set replies[...] by recipe name."""
    state = {"calls": [], "replies": {}}

    def run(project, code, args=None, name="", timeout=0):
        state["calls"].append((code, args))
        for key, reply in state["replies"].items():
            if key in code:
                return reply(args) if callable(reply) else reply
        return {"ok": True, "result": None}

    monkeypatch.setattr(cmds, "run_in_editor", run)
    monkeypatch.setattr(cmds, "sync_python", lambda p: None)
    monkeypatch.setattr(cmds.time, "sleep", lambda s: None)
    return state


def _run(*args: str):
    return CliRunner().invoke(args[0], [str(a) for a in args[1:]])


def _hits(near: list, far: list):
    def swing(args):
        hits = near if args["d"] < 300 else far
        Path(args["o"]).parent.mkdir(parents=True, exist_ok=True)
        Path(args["o"]).write_text(json.dumps({"hits": hits, "damage": float(len(hits))}))
        return {"ok": True, "result": None}

    return swing


@pytest.mark.parametrize(
    ("near", "far", "code"),
    [([1], [], 0), ([], [], 1), ([1], [1], 1)],
    ids=["real-hit", "never-hits", "false-hit"],
)
def test_hittest_verdict(project, editor, near, far, code):
    editor["replies"]["p.swing"] = _hits(near, far)
    assert _run(cmds.ue5_hittest, project, "/Game/M").exit_code == code
    assert sum("p.end()" in c for c, _ in editor["calls"]) == 2  # play mode is always left


def test_hittest_without_report_fails(project, editor, monkeypatch):
    clock = iter(range(0, 10_000, 30))
    monkeypatch.setattr(cmds.time, "time", lambda: next(clock))
    r = _run(cmds.ue5_hittest, project, "/Game/M")
    assert r.exit_code != 0 and "no report" in r.output


@pytest.mark.parametrize(("ok", "code"), [(True, 0), (False, 1)])
def test_moveset_exit_code(project, editor, tmp_path, ok, code):
    spec = tmp_path / "s.json"
    spec.write_text("{}")
    editor["replies"]["m.build"] = {"ok": True, "result": {"ok": ok}}
    assert _run(cmds.ue5_moveset, project, spec).exit_code == code


def test_recipe_error_is_shown(project, editor, tmp_path):
    spec = tmp_path / "s.json"
    spec.write_text("{}")
    editor["replies"]["m.build"] = {"ok": False, "error": "kaput"}
    r = _run(cmds.ue5_moveset, project, spec)
    assert r.exit_code != 0 and "kaput" in r.output


def test_scene_takes_warmup_then_real_shots(project, editor, tmp_path, monkeypatch):
    from factory.pipelines import scene_spec

    monkeypatch.setattr(scene_spec, "resolve", lambda s: {"cameras": {"hero": {}}})
    monkeypatch.setattr(cmds, "_wait_for_shaders", lambda: None)
    editor["replies"]["s.shoot"] = lambda a: Path(a["p"]).write_text("png") and {"ok": True, "result": None}
    spec = tmp_path / "s.json"
    spec.write_text("{}")
    r = _run(cmds.ue5_scene, project, spec, "--shots", tmp_path / "out")
    assert r.exit_code == 0, r.output
    assert [p.name for p in (tmp_path / "out").iterdir()] == ["hero.png"]
    assert sum("s.shoot" in c for c, _ in editor["calls"]) == 2


def test_bad_scene_spec_is_explained(project, tmp_path):
    spec = tmp_path / "s.json"
    spec.write_text("{}")
    r = _run(cmds.ue5_scene, project, spec)
    assert r.exit_code != 0 and "missing" in r.output


def test_py_passes_args(project, editor, tmp_path):
    f = tmp_path / "a.py"
    f.write_text("RESULT = ARGS")
    assert _run(cmds.ue5_py, project, f, "--args", '{"a": 1}').exit_code == 0
    assert editor["calls"][0][1] == {"a": 1}


def test_stop_without_editor(project):
    assert "No editor" in _run(cmds.ue5_editor, project, "--stop").output


def test_stop_escalates_when_frozen(project, monkeypatch):
    cmds._editor_pid_file(project).parent.mkdir(parents=True, exist_ok=True)
    cmds._editor_pid_file(project).write_text("4242")
    sent, clock = [], iter(range(0, 10_000, 10))
    monkeypatch.setattr(cmds, "editor_running", lambda p: cmds.signal.SIGKILL not in sent)
    monkeypatch.setattr(cmds.os, "killpg", lambda pid, sig: sent.append(sig))
    monkeypatch.setattr(cmds.time, "sleep", lambda s: None)
    monkeypatch.setattr(cmds.time, "time", lambda: next(clock))
    assert "stopped" in _run(cmds.ue5_editor, project, "--stop").output
    assert sent == [cmds.signal.SIGTERM, cmds.signal.SIGKILL]


@pytest.mark.parametrize(("ram", "vram", "word"), [(1.0, 20000, "RAM"), (64.0, 100, "GPU0")])
def test_editor_refuses_when_memory_is_short(project, monkeypatch, ram, vram, word):
    monkeypatch.setattr(cmds, "editor_running", lambda p: False)
    monkeypatch.setattr(cmds, "get_system_memory_gb", lambda: {"mem_available_gb": ram})
    monkeypatch.setattr(cmds, "free_comfyui_vram", lambda: True)
    monkeypatch.setattr(cmds, "query_gpus", lambda: [{"index": 0, "mem_free_mb": vram}])
    monkeypatch.setattr(cmds.time, "sleep", lambda s: None)
    r = _run(cmds.ue5_editor, project)
    assert r.exit_code != 0 and word in r.output


def test_editor_already_running(project, monkeypatch):
    monkeypatch.setattr(cmds, "editor_running", lambda p: True)
    assert "already" in _run(cmds.ue5_editor, project).output
    assert "Close the editor" in _run(cmds.ue5_build, project).output


@pytest.mark.parametrize(("ok", "code"), [(True, 0), (False, 1)])
def test_build_command(project, monkeypatch, ok, code):
    monkeypatch.setattr(cmds, "editor_running", lambda p: False)
    monkeypatch.setattr(cmds, "sync_overlay", lambda p: None)
    monkeypatch.setattr(cmds, "build_ue5_project", lambda p: {"ok": ok})
    assert _run(cmds.ue5_build, project).exit_code == code


def test_mcp_command(monkeypatch):
    asked = []

    class Fake:
        def tool(self, name, args=None):
            asked.append((name, args))
            if name == "describe_toolsets":
                return json.dumps({"toolsets": {"t": {"tools": [{"name": "t.go", "description": "Go"}]}}})
            if name == "describe_tools":
                return json.dumps({"tools": {"t.go": {"name": "t.go", "description": "Go", "inputSchema": {}}}})
            return name

    monkeypatch.setattr(cmds, "UnrealMCP", Fake)
    assert "list_toolsets" in _run(cmds.ue5_mcp, "list").output
    assert "go: Go" in _run(cmds.ue5_mcp, "describe", "t").output
    assert ("describe_toolsets", {"toolset_names": ["t"]}) in asked
    assert "inputSchema" in _run(cmds.ue5_mcp, "describe", "t", "go").output
    assert ("describe_tools", {"tool_names": ["t.go"]}) in asked
    assert "call_tool" in _run(cmds.ue5_mcp, "call", "t", "go").output
    assert _run(cmds.ue5_mcp, "call").exit_code != 0


# ---- downloads, models, sounds ---------------------------------------------


def test_search_needs_every_word(monkeypatch):
    monkeypatch.setattr(polyhaven_worker, "_get", lambda p: {"a": {"name": "Stone Wall", "download_count": 1}, "b": {"name": "Stone"}, "c": {"name": "stone wall big", "download_count": 9}})
    assert [h["id"] for h in polyhaven_worker.search("textures", "stone", "wall")] == ["c", "a"]
    with pytest.raises(ValueError):
        polyhaven_worker.search("sounds", "x")


def test_model_download_fetches_includes(tmp_path, monkeypatch):
    got = []
    gltf = {"url": "https://dl.polyhaven.org/m.gltf", "include": {"textures/a.jpg": {"url": "https://dl.polyhaven.org/a.jpg"}}}
    monkeypatch.setattr(polyhaven_worker, "_get", lambda p: {"gltf": {"1k": {"gltf": gltf}}})
    monkeypatch.setattr(polyhaven_worker, "_fetch", lambda u, d, m: got.append(d.name))
    (tmp_path / "rock_1k").mkdir()
    assert polyhaven_worker.download("rock", "1k", tmp_path)["license"] == "CC0-1.0"
    assert got == ["m.gltf", "a.jpg"]
    with pytest.raises(ValueError, match="available"):
        polyhaven_worker.download("rock", "8k", tmp_path)
    with pytest.raises(ValueError, match="bad asset id"):
        polyhaven_worker.download("../x")


def test_fetch_verifies_checksum_and_host(tmp_path, monkeypatch):

    class Stream:
        def __enter__(self):
            return httpx.Response(200, content=b"data", request=httpx.Request("GET", "https://x"))

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(polyhaven_worker.httpx, "stream", lambda *a, **k: Stream())
    with pytest.raises(ValueError, match="checksum"):
        polyhaven_worker._fetch("https://dl.polyhaven.org/a", tmp_path / "a", "0" * 32)
    assert not (tmp_path / "a").exists()
    polyhaven_worker._fetch("https://dl.polyhaven.org/a", tmp_path / "a", None)
    assert (tmp_path / "a").read_bytes() == b"data"


def test_prepare_model_runs_blender_once(tmp_path, monkeypatch):
    runs = []

    def blender(script, args, timeout):
        runs.append(1)
        (Path(args[1]) / "prepared.json").write_text(json.dumps([{"file": str(tmp_path / "x.glb"), "size_m": [1, 1, 1]}]))

    monkeypatch.setattr(model_prep_worker, "_run_blender_script", blender)
    monkeypatch.setattr(model_prep_worker, "mask_leaves", lambda p: 0)
    for _ in range(2):
        assert len(model_prep_worker.prepare_model(tmp_path / "m.gltf")) == 1
    assert len(runs) == 1


def test_sfx_set_trims_every_variant(tmp_path, monkeypatch):
    import contextlib

    import numpy as np
    import soundfile as sf

    app = tmp_path / "app"
    (app / ".venv/bin").mkdir(parents=True)
    (app / ".venv/bin/python").write_text("")
    monkeypatch.setattr(sfx_worker, "APP", app)
    monkeypatch.setattr(sfx_worker, "acquire_gpu0", lambda *a, **k: contextlib.nullcontext())

    class Done:
        returncode, stdout, stderr = 0, "", ""

    def fake(cmd, **k):
        for j in json.loads(Path(cmd[3]).read_text()):
            x = np.zeros((48000 * 2, 2), np.float32)
            x[24000:30000] = 0.4
            sf.write(j["out"], x, 48000)
        return Done()

    monkeypatch.setattr(sfx_worker.subprocess, "run", fake)
    spec = tmp_path / "s.json"
    spec.write_text(json.dumps({"events": [{"id": "hit", "prompt": "bang", "seconds": 0.5, "variants": 2}]}))
    out = sfx_worker.generate_sfx_set(spec, tmp_path / "o")
    assert len(out["events"]["hit"]) == 2
    data, sr = sf.read(out["events"]["hit"][0])
    assert len(data) / sr <= 0.5
