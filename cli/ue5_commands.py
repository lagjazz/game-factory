"""`gf ue5-*` commands: the AAA track."""
from __future__ import annotations

import json
import os
import signal
import subprocess
import time
from pathlib import Path

import click

from factory.adapters.ue5_adapter import get_system_memory_gb, ue5_env
from factory.adapters.ue5_project import (
    KINDS,
    MCP_PORT,
    build_ue5_project,
    create_ue5_project,
    sync_overlay,
    sync_python,
    upgrade_project,
)
from factory.config import PATHS
from factory.scheduler.gpu_lock import free_comfyui_vram, query_gpus
from factory.utils.ue_jobs import EditorNotRunning, editor_running, run_in_editor
from factory.utils.ue_mcp import UnrealMCP, UnrealMCPError

MIN_FREE_RAM_GB = 8.0
MIN_FREE_VRAM_MB = 9000
DIR = click.Path(exists=True, file_okay=False, path_type=Path)


def _uproject(project: Path) -> Path:
    found = list(project.glob("*.uproject"))
    if len(found) != 1:
        raise click.ClickException(f"Expected one .uproject in {project}, found {len(found)}")
    return found[0].resolve()


def _editor_pid_file(project: Path) -> Path:
    return project / "Saved/gf_editor.pid"


@click.command("ue5-new")
@click.argument("project", type=click.Path(path_type=Path))
@click.option("--name", required=True, help="C++ module / project name, e.g. StormKeep")
@click.option("--kind", type=click.Choice(list(KINDS)), default="melee", show_default=True, help="melee = swords, third person; shooter = guns, first person")
@click.option("--build/--no-build", default=True)
def ue5_new(project: Path, name: str, kind: str, build: bool):
    """Create a UE C++ action-game project (Epic template + Game Factory combat module)."""
    res = create_ue5_project(project.resolve(), name, kind)
    if build:
        res["build"] = build_ue5_project(Path(res["project"]))
    click.echo(json.dumps(res, indent=2))
    if build and not res["build"]["ok"]:
        raise SystemExit(1)


@click.command("ue5-build")
@click.argument("project", type=DIR)
def ue5_build(project: Path):
    """Sync the factory C++/Python overlay into a project and compile it."""
    if editor_running(project.resolve()):
        raise click.ClickException("Close the editor first: gf ue5-editor PROJECT --stop")
    sync_overlay(project)
    res = build_ue5_project(_uproject(project))
    click.echo(json.dumps(res, indent=2))
    if not res["ok"]:
        raise SystemExit(1)


@click.command("ue5-upgrade")
@click.argument("project", type=DIR)
def ue5_upgrade(project: Path):
    """Move a project made with an older engine to this one, then compile it."""
    if editor_running(project.resolve()):
        raise click.ClickException("Close the editor first: gf ue5-editor PROJECT --stop")
    changes = upgrade_project(project)
    sync_overlay(project)
    res = build_ue5_project(_uproject(project))
    click.echo(json.dumps({**changes, **res}, indent=2))
    if not res["ok"]:
        raise SystemExit(1)


@click.command("ue5-editor")
@click.argument("project", type=DIR)
@click.option("--stop", is_flag=True)
@click.option("--wait", default=600, help="Seconds to wait until MCP answers")
def ue5_editor(project: Path, stop: bool, wait: int):
    """Start (or --stop) one warm headless editor with MCP on port 8765."""
    project = project.resolve()
    pid_file = _editor_pid_file(project)
    if stop:
        if not pid_file.exists():
            raise click.ClickException("No editor started by gf for this project")
        pgid = int(pid_file.read_text())
        # A frozen editor ignores SIGTERM, so escalate. Check it is still running first: pids get reused.
        for sig, seconds in ((signal.SIGTERM, 30), (signal.SIGKILL, 15)):
            if not editor_running(project):
                break
            try:
                os.killpg(pgid, sig)
            except ProcessLookupError:
                break
            deadline = time.time() + seconds
            while editor_running(project) and time.time() < deadline:
                time.sleep(0.5)
        if editor_running(project):
            raise click.ClickException(f"The editor is still running and was not started by gf (recorded group {pgid})")
        pid_file.unlink()
        click.echo("stopped")
        return
    if editor_running(project):
        click.echo("already running")
        return
    free = get_system_memory_gb()["mem_available_gb"]
    if free < MIN_FREE_RAM_GB:
        raise click.ClickException(f"Only {free} GB RAM available, need {MIN_FREE_RAM_GB}")
    free_comfyui_vram()
    time.sleep(2)
    vram = next((g["mem_free_mb"] for g in query_gpus() if g.get("index") == 0), 0)
    if vram < MIN_FREE_VRAM_MB:
        raise click.ClickException(f"GPU0 has {vram} MB free, need {MIN_FREE_VRAM_MB}. Wait for the running GPU job.")
    sync_overlay(project)
    (project / "Saved/Logs").mkdir(parents=True, exist_ok=True)
    cmd = [
        "xvfb-run", "-a", str(PATHS.ue5_root / "Engine/Binaries/Linux/UnrealEditor"), str(_uproject(project)),
        "-RenderOffScreen", "-vulkan", "-GraphicsAdapter=0", "-unattended", "-nosplash", "-nop4", "-nosound",
        f"-ModelContextProtocolPort={MCP_PORT}", f"-abslog={project}/Saved/Logs/editor.log",
    ]  # fmt: skip
    with open(project / "Saved/Logs/editor_stdout.log", "w", encoding="utf-8") as fp:
        proc = subprocess.Popen(cmd, stdout=fp, stderr=subprocess.STDOUT, env=ue5_env(), start_new_session=True)
    pid_file.write_text(str(proc.pid))
    deadline = time.time() + wait
    while time.time() < deadline:
        if proc.poll() is not None:
            pid_file.unlink(missing_ok=True)
            raise click.ClickException(f"Editor exited with {proc.returncode}; see {project}/Saved/Logs/editor.log")
        try:
            UnrealMCP(timeout=10).tools()
            run_in_editor(project, "RESULT = 1", timeout=60)
            click.echo(f"ready: MCP http://127.0.0.1:{MCP_PORT}/mcp")
            return
        except (UnrealMCPError, EditorNotRunning, TimeoutError, OSError):
            time.sleep(3)
        except Exception as exc:  # editor is still loading; transport errors are expected
            if time.time() > deadline:
                raise click.ClickException(str(exc)) from exc
            time.sleep(3)
    raise click.ClickException(f"Editor not ready after {wait}s; see {project}/Saved/Logs/editor.log")


@click.command("ue5-py")
@click.argument("project", type=DIR)
@click.argument("script", type=click.Path(exists=True, dir_okay=False, allow_dash=True, path_type=Path))
@click.option("--args", "args_json", default="{}", help="JSON, visible to the script as ARGS")
@click.option("--timeout", default=600)
def ue5_py(project: Path, script: Path, args_json: str, timeout: int):
    """Run a Python file inside the warm editor. Set RESULT in the script to return a value."""
    code = click.get_text_stream("stdin").read() if str(script) == "-" else script.read_text(encoding="utf-8")
    try:
        sync_python(project)
        res = run_in_editor(project.resolve(), code, json.loads(args_json), str(script), timeout)
    except (EditorNotRunning, TimeoutError) as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(json.dumps(res, indent=2, ensure_ascii=False))
    if not res["ok"]:
        raise SystemExit(1)


def _job(project: Path, code: str, args: dict, timeout: float = 600.0) -> dict:
    sync_python(project)
    try:
        res = run_in_editor(project.resolve(), code, args, "gf_recipe", timeout)
    except (EditorNotRunning, TimeoutError) as exc:
        raise click.ClickException(str(exc)) from exc
    if not res["ok"]:
        raise click.ClickException(res["error"])
    return res


@click.command("ue5-moveset")
@click.argument("project", type=DIR)
@click.argument("spec", type=click.Path(exists=True, dir_okay=False, path_type=Path))
def ue5_moveset(project: Path, spec: Path):
    """Weapon + animations from one JSON spec (see kits/ue5-aaa/specs/greatsword.json)."""
    from factory import asset_lib

    args = {"spec": asset_lib.expand(json.loads(spec.read_text(encoding="utf-8")), spec.parent)}
    code = "import gf_ue.moveset as m\nRESULT = m.build(ARGS['spec'])"
    report = _job(project, code, args, 1800.0)["result"]
    click.echo(json.dumps(report, indent=2))
    if not report["ok"]:
        raise SystemExit(1)


@click.command("ue5-hittest")
@click.argument("project", type=DIR)
@click.argument("montage")
@click.option("--near", default=130.0, help="Distance (cm) at which the swing must hit")
@click.option("--far", default=600.0, help="Distance (cm) at which the swing must miss")
def ue5_hittest(project: Path, montage: str, near: float, far: float):
    """Gate: play MONTAGE in PIE against a target that must be hit up close and missed far away."""
    verdict = {}
    for label, dist in (("near", near), ("far", far)):
        out = project.resolve() / f"Saved/GFJobs/hit_{label}.json"
        out.unlink(missing_ok=True)
        _job(project, "import gf_ue.pie as p\np.begin()", {})
        try:
            time.sleep(5)
            _job(project, "import gf_ue.pie as p\np.swing(ARGS['m'], ARGS['d'], ARGS['o'])", {"m": montage, "d": dist, "o": str(out)})
            deadline = time.time() + 60
            while not out.exists() and time.time() < deadline:
                time.sleep(0.5)
        finally:
            _job(project, "import gf_ue.pie as p\np.end()", {})
            time.sleep(4)
        if not out.exists():
            raise click.ClickException(f"no report for {label}; see {project}/Saved/Logs/editor.log")
        verdict[label] = json.loads(out.read_text(encoding="utf-8"))
    near_r, far_r = verdict["near"], verdict["far"]
    clean = "error" not in near_r and "error" not in far_r
    verdict["ok"] = clean and bool(near_r["hits"]) and near_r["damage"] > 0 and not far_r["hits"] and far_r["damage"] == 0
    click.echo(json.dumps(verdict, indent=2))
    if not verdict["ok"]:
        raise SystemExit(1)


@click.command("ue5-walktest")
@click.argument("project", type=DIR)
@click.option("--shots", type=click.Path(path_type=Path), default=None, help="also save run.png and attack.png here")
def ue5_walktest(project: Path, shots: Path | None):
    """Gate: run forward and press attack three times in PIE. Checks foot slide and that the combo chains."""
    out = project.resolve() / "Saved/GFJobs/walk.json"
    pics = {}
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
        pics = {str(shots.resolve() / "run.png"): 2.5, str(shots.resolve() / "attack.png"): 5.1}
    out.unlink(missing_ok=True)
    _job(project, "import gf_ue.pie as p\np.begin()", {})
    try:
        time.sleep(5)
        _job(project, "import gf_ue.pie as p\np.walk(ARGS['o'], clicks=ARGS['c'], shots=ARGS['s'])", {"o": str(out), "c": [4.5, 5.1, 5.9], "s": pics})
        deadline = time.time() + 60
        while not out.exists() and time.time() < deadline:
            time.sleep(0.5)
    finally:
        _job(project, "import gf_ue.pie as p\np.end()", {})
    if not out.exists():
        raise click.ClickException(f"no report; see {project}/Saved/Logs/editor.log")
    rep = json.loads(out.read_text(encoding="utf-8"))
    rep["ok"] = walk_verdict(rep)
    click.echo(json.dumps(rep, indent=2))
    if not rep["ok"]:
        raise SystemExit(1)


def walk_verdict(rep: dict) -> bool:
    """Moves, lifts its feet, does not skate, and three presses give three swings."""
    if "error" in rep or rep.get("slide_ratio") is None:
        return False
    return rep["moved_cm"] > 200 and rep["foot_lift_cm"] > 5 and rep["slide_ratio"] <= 0.2 and len(rep["combo_sections"]) >= 3


@click.command("ue5-playtest")
@click.argument("project", type=DIR)
@click.argument("level")
@click.option("--shots", type=click.Path(path_type=Path), default=None, help="save a screenshot of the first hits here")
@click.option("--seconds", type=float, default=60.0)
def ue5_playtest(project: Path, level: str, shots: Path | None, seconds: float):
    """Gate: a bot fights the enemies of a LEVEL made by ue5-scene (needs a "gameplay" block)."""
    out = project.resolve() / "Saved/GFJobs/fight.json"
    out.unlink(missing_ok=True)
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    _job(project, "import gf_ue.pie as p\np.begin(ARGS['l'], enemy=None)", {"l": level})
    try:
        time.sleep(8)
        args = {"o": str(out), "s": seconds, "d": str(shots.resolve()) if shots else None}
        _job(project, "import gf_ue.pie as p\np.fight(ARGS['o'], ARGS['s'], ARGS['d'])", args)
        deadline = time.time() + seconds + 60
        while not out.exists() and time.time() < deadline:
            time.sleep(0.5)
        time.sleep(1)  # let the last screenshot finish
    finally:
        _job(project, "import gf_ue.pie as p\np.end()", {})
    if not out.exists():
        raise click.ClickException(f"no report; see {project}/Saved/Logs/editor.log")
    rep = json.loads(out.read_text(encoding="utf-8"))
    rep["problems"] = fight_problems(rep)
    rep["ok"] = not rep["problems"]
    click.echo(json.dumps(rep, indent=2))
    if not rep["ok"]:
        raise SystemExit(1)


def fight_problems(rep: dict) -> list[str]:
    """Losing the fight is fine. A fight that never happens is not."""
    if "error" in rep:
        return [rep["error"]]
    if not rep["enemies"]:
        return ["no enemies: add gameplay.enemies to the scene spec"]
    out = []
    if max(rep["enemies_moved_cm"]) < 100:
        out.append("enemies never moved: navigation missing, check gameplay.arena")
    if not rep["enemies_attacked"]:
        out.append("enemies never attacked")
    if not rep["killed"] and rep["ended"] != "player died":
        out.append("nothing died: the player cannot reach or hurt the enemies")
    if rep["fps"] < 30:
        out.append(f"only {rep['fps']} fps")
    return out


@click.command("ue5-vfx")
@click.argument("project", type=DIR)
@click.argument("spec", type=click.Path(exists=True, dir_okay=False, path_type=Path))
def ue5_vfx(project: Path, spec: Path):
    """Make a Niagara effect from one JSON spec (see kits/ue5-aaa/specs/vfx_sparks.json)."""
    from factory.workers.ue_vfx import TOOLSET, VfxError, apply

    data = json.loads(spec.read_text(encoding="utf-8"))
    path = f"/Game/GF/VFX/{data['name']}"
    copy = (
        "import unreal\nL = unreal.EditorAssetLibrary\n"
        "if L.does_asset_exist(ARGS['p']): L.delete_asset(ARGS['p'])\n"
        "if L.duplicate_asset(ARGS['t'], ARGS['p']) is None: raise RuntimeError('no template ' + ARGS['t'])"
    )
    _job(project, copy, {"p": path, "t": data["template"]})
    try:
        mcp = UnrealMCP()

        def call(tool: str, args: dict):
            raw = mcp.tool("call_tool", {"toolset_name": TOOLSET, "tool_name": tool, "arguments": args})
            try:
                return json.loads(raw)["returnValue"]
            except (ValueError, KeyError):
                return raw

        changed = apply(call, f"{path}.{data['name']}", data)
    except (UnrealMCPError, VfxError) as exc:
        raise click.ClickException(str(exc)) from exc
    _job(project, "import unreal\nfrom gf_ue.assets import save\nsave(unreal.load_asset(ARGS['p']))", {"p": path})
    click.echo(json.dumps({"effect": path, "changed": changed}, indent=2))


@click.command("ue5-scene")
@click.argument("project", type=DIR)
@click.argument("spec", type=click.Path(exists=True, dir_okay=False, path_type=Path))
@click.option("--shots", type=click.Path(file_okay=False, path_type=Path), help="Also render every camera into this folder")
def ue5_scene(project: Path, spec: Path, shots: Path | None):
    """Build a level from one JSON spec (see kits/ue5-aaa/specs/castle_court.json)."""
    from factory.pipelines.scene_spec import SceneSpecError, resolve

    try:
        full = resolve(json.loads(spec.read_text(encoding="utf-8")))
    except SceneSpecError as exc:
        raise click.ClickException(str(exc)) from exc
    res = _job(project, "import gf_ue.scene as s\nRESULT = s.build(ARGS['spec'])", {"spec": full}, 3600.0)
    report = dict(res["result"] or {})
    if full.get("gameplay", {}).get("enemies"):
        report["stuck_enemies"] = _bake_navigation(project, full["gameplay"]["enemies"])
    click.echo(json.dumps(report, indent=2))
    if report.get("stuck_enemies"):
        raise SystemExit(1)
    if not shots:
        return
    shots = shots.resolve()
    shots.mkdir(parents=True, exist_ok=True)
    # The first look from each camera is what triggers shader compilation; keep only the second round.
    for final in (False, True):
        for cam in full["cameras"]:
            png = shots / (f"{cam}.png" if final else f".warmup_{cam}.png")
            _shoot(project, cam, png)
            if final:
                click.echo(f"{'shot' if png.exists() else 'MISSING'}: {png}")
            else:
                png.unlink(missing_ok=True)
        _wait_for_shaders()


def _bake_navigation(project: Path, enemies: list) -> list[str]:
    for step in ("resize_navigation", "bake_navigation"):
        time.sleep(3)
        _job(project, f"import gf_ue.scene as s\ns.{step}()", {})
    time.sleep(5)
    return _job(project, "import gf_ue.scene as s\nRESULT = s.finish_navigation(ARGS['e'])", {"e": enemies})["result"]


def _shoot(project: Path, cam: str, png: Path) -> None:
    png.unlink(missing_ok=True)
    _job(project, "import gf_ue.shots as s\ns.shoot(ARGS['c'], ARGS['p'], delay=8.0)", {"c": f"GF_cam_{cam}", "p": str(png)})
    deadline = time.time() + 180
    while not png.exists() and time.time() < deadline:
        time.sleep(1)


def _wait_for_shaders(timeout: float = 900.0) -> None:
    """Compile workers exit when there is nothing left to compile."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        if subprocess.run(["pgrep", "ShaderCompileW"], capture_output=True).returncode != 0:
            return
        time.sleep(2)


def _describe(raw: str, tool: str | None) -> str:
    """One line per tool (describe_toolsets); the full schema, often 10k+ tokens, only for one tool (describe_tools)."""
    data = json.loads(raw)
    if tool is None:
        tools = [t for ts in data["toolsets"].values() for t in ts["tools"]]
        return "\n".join(f"{t['name'].rsplit('.', 1)[-1]}: {t['description'].strip().splitlines()[0]}" for t in tools)
    for name, t in data.get("tools", {}).items():
        if name.rsplit(".", 1)[-1] == tool:
            return json.dumps(t, indent=1)
    raise click.ClickException(f"no tool {tool!r} in this toolset")


@click.command("ue5-mcp")
@click.argument("action", type=click.Choice(["list", "describe", "call"]))
@click.argument("toolset", required=False)
@click.argument("tool", required=False)
@click.option("--args", "args_json", default="{}")
def ue5_mcp(action: str, toolset: str | None, tool: str | None, args_json: str):
    """Use Unreal's official MCP: list | describe TOOLSET [TOOL] | call TOOLSET TOOL --args '{...}'."""
    try:
        mcp = UnrealMCP()
        if action == "list":
            click.echo(mcp.tool("list_toolsets"))
        elif action == "describe":
            if not toolset:
                raise click.UsageError("describe needs a TOOLSET")
            if tool:
                raw = mcp.tool("describe_tools", {"tool_names": [f"{toolset}.{tool}"]})
            else:
                raw = mcp.tool("describe_toolsets", {"toolset_names": [toolset]})
            click.echo(_describe(raw, tool))
        else:
            if not toolset or not tool:
                raise click.UsageError("call needs TOOLSET and TOOL")
            payload = {"toolset_name": toolset, "tool_name": tool, "arguments": json.loads(args_json)}
            click.echo(mcp.tool("call_tool", payload))
    except UnrealMCPError as exc:
        raise click.ClickException(str(exc)) from exc


COMMANDS = (ue5_new, ue5_build, ue5_upgrade, ue5_editor, ue5_py, ue5_mcp, ue5_moveset, ue5_hittest, ue5_walktest, ue5_playtest, ue5_vfx, ue5_scene)
