"""`gf web-*`: 2D, 2.5D, 3D and tower defence games that run in a browser."""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import click
import httpx

from factory.pipelines import web_game
from factory.pipelines.scene_spec import SceneSpecError
from factory.workers.char_worker import CharSpecError, bake_character

DIR = click.Path(file_okay=False, path_type=Path)
FILE = click.Path(exists=True, dir_okay=False, path_type=Path)
USER_ERRORS = (web_game.GameSpecError, CharSpecError, SceneSpecError, ValueError, RuntimeError, OSError, subprocess.SubprocessError, httpx.HTTPError)


def _show(data: object) -> None:
    click.echo(json.dumps(data, indent=2, ensure_ascii=False))


@click.command("web-new")
@click.argument("project", type=DIR)
@click.option("--kind", type=click.Choice(web_game.KINDS), required=True)
def web_new(project: Path, kind: str):
    """Start a browser game: writes PROJECT/game.json, a complete example to edit."""
    try:
        click.echo(f"edit {web_game.new_game(project, kind)}, then: gf web-check {project}")
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc


@click.command("web-char")
@click.argument("spec", type=FILE)
@click.argument("out_dir", type=DIR)
def web_char(spec: Path, out_dir: Path):
    """Bake one character (rigged model + motions + weapon) to look at it alone; web-build does this by itself."""
    try:
        report = bake_character(json.loads(spec.read_text(encoding="utf-8")), out_dir)
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    _show(report)
    if report["problems"]:
        raise SystemExit(1)


@click.command("web-build")
@click.argument("project", type=DIR)
def web_build(project: Path):
    """game.json -> PROJECT/dist, a folder any web server can host."""
    try:
        _show(web_game.build_game(project))
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc


def run_check(project: Path, shots: Path, quick: bool = False) -> dict:
    spec = project / "game.json"
    kind = json.loads(spec.read_text(encoding="utf-8")).get("kind") if spec.is_file() else None
    part = "td/check.mjs" if kind == "td" else "check.mjs"
    script = project / "src" / part
    script.write_text((web_game.KIT / part).read_text(encoding="utf-8"), encoding="utf-8")
    env = {**os.environ, "CUDA_VISIBLE_DEVICES": "0"}
    run = subprocess.run(["node", str(script), str(project), str(shots), *(["quick"] if quick else [])], cwd=project, env=env, capture_output=True, text=True, timeout=900)
    lines = run.stdout.strip().splitlines()
    if run.returncode != 0 or not lines:
        raise RuntimeError(f"the check itself failed:\n{(run.stdout + run.stderr)[-2500:]}")
    return json.loads(lines[-1])


@click.command("web-check")
@click.argument("project", type=DIR)
@click.option("--build/--no-build", default=True, help="Build first (default)")
@click.option("--quick", is_flag=True, help="Tower defence: only let the bots play (seconds). Not enough to be done")
def web_check(project: Path, build: bool, quick: bool):
    """Gate: build, win it with a bot, run it in real Chrome, take pictures. Exit code 1 = not done."""
    project = project.resolve()
    try:
        built = web_game.build_game(project) if build else {}
        report = {**built, **run_check(project, project / "shots", quick)}
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    _show(report)
    if not report["ok"]:
        raise SystemExit(1)


@click.command("web-serve")
@click.argument("project", type=DIR)
@click.option("--port", default=8088, show_default=True)
@click.option("--lan", is_flag=True, help="Let other devices on the network open it (phone testing)")
def web_serve(project: Path, port: int, lan: bool):
    """Serve PROJECT/dist for playing. Stop with Ctrl-C."""
    dist = project / "dist"
    if not dist.is_dir():
        raise click.ClickException(f"no {dist}; run: gf web-build {project}")
    host = "0.0.0.0" if lan else "127.0.0.1"
    click.echo(f"http://{host}:{port}/")
    subprocess.run(["python3", "-m", "http.server", str(port), "--bind", host, "--directory", str(dist)], check=False)


COMMANDS = [web_new, web_char, web_build, web_check, web_serve]
