"""`gf web-*`: 2D, 2.5D, 3D and tower defence games that run in a browser."""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import click
import httpx

from factory.pipelines import web_chapters, web_game, web_shooter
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


@click.command("web-join")
@click.argument("out", type=DIR)
@click.argument("projects", type=DIR, nargs=-1, required=True)
def web_join(out: Path, projects: tuple[Path, ...]):
    """Shooter projects with the same soldiers and guns as one game: the first is level 1, the rest levels 2, 3...
    Writes OUT/game.json; build and check it as any game."""
    try:
        if (out / "game.json").exists():
            raise web_shooter.ShooterSpecError(f"{out}/game.json already exists; pick a new folder")
        game = web_shooter.join([web_game.load_game(p.resolve()) for p in projects])
        web_shooter.validate(game)
        out.mkdir(parents=True, exist_ok=True)
        (out / "game.json").write_text(json.dumps(game, ensure_ascii=False, indent=1), encoding="utf-8")
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(f"{out}/game.json: {1 + len(game['levels'])} levels. Next: gf web-check {out}")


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
    """game.json -> PROJECT/dist, a folder any web server can host. With chapters.json: every chapter, and a page to choose."""
    try:
        _show(_build(project))
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc


def _build(project: Path) -> dict:
    if (project / "chapters.json").is_file():
        return web_chapters.build(project.resolve(), web_game.build_game)
    return web_game.build_game(project)


def _check_chapters(project: Path) -> dict:
    """The gate for each chapter by itself, the built games as they stand in the whole."""
    out: dict = {"kind": "chapters", "ok": True, "problems": [], "chapters": {}}
    for row in web_chapters.load(project)["chapters"]:
        chapter = project / row["dir"]
        got = run_check(chapter, chapter / "shots")
        out["chapters"][row["dir"]] = got
        out["ok"] = out["ok"] and got["ok"]
        out["problems"] += [f"{row['dir']}: {p}" for p in got["problems"]]
    return out


def _node(project: Path, part: str, args: list[str], timeout: int = 900) -> dict:
    """Run a kit script (fresh from the kit) in the project with Chrome on GPU0; its last line is JSON."""
    script = project / "src" / part
    script.write_text((web_game.KIT / part).read_text(encoding="utf-8"), encoding="utf-8")
    env = {**os.environ, "CUDA_VISIBLE_DEVICES": "0"}
    run = subprocess.run(["node", str(script), *args], cwd=project, env=env, capture_output=True, text=True, timeout=timeout, check=False)
    lines = run.stdout.strip().splitlines()
    if run.returncode != 0 or not lines:
        raise RuntimeError(f"{part} itself failed:\n{(run.stdout + run.stderr)[-2500:]}")
    return json.loads(lines[-1])


CHECKS = {"td": "td/check.mjs", "shooter": "shooter/check.mjs", "fps": "fps/check.mjs", "brawler": "brawler/check.mjs"}  # gate per kind


def run_check(project: Path, shots: Path, quick: bool = False) -> dict:
    spec = project / "game.json"
    game = json.loads(spec.read_text(encoding="utf-8")) if spec.is_file() else {}
    kind = game.get("kind")
    part = CHECKS.get(kind, "check.mjs")
    # a shooter's gate plays every level, and a long route's games last longer: 16 bot games of up to 250 s a fight,
    # about a tenth of that in real time on a 30-enemy route (Night Quarter took ~30 min for 6 fights)
    levels = [game, *game.get("levels", [])] if kind == "shooter" else [game]
    fights = sum(len(level.get("fights", game.get("fights", []))) for level in levels)
    return _node(project, part, [str(project), str(shots), *(["quick"] if quick else [])], timeout=900 * len(levels) + 400 * fights)


def stale_dist(project: Path) -> Path | None:
    """A source file newer than the last good build (dist), or None. A failed build leaves the old dist behind."""
    index = project / "dist/index.html"
    if not index.exists():
        return project / "dist"
    built = index.stat().st_mtime
    for root in (project / "src", project / "public"):
        for p in root.rglob("*") if root.is_dir() else ():
            if p.is_file() and p.stat().st_mtime > built + 1:
                return p
    return None


@click.command("web-check")
@click.argument("project", type=DIR)
@click.option("--build/--no-build", default=True, help="Build first (default)")
@click.option("--quick", is_flag=True, help="Tower defence: only let the bots play (seconds). Not enough to be done")
def web_check(project: Path, build: bool, quick: bool):
    """Gate: build, win it with a bot, run it in real Chrome, take pictures. Exit code 1 = not done."""
    project = project.resolve()
    try:
        built = _build(project) if build else {}
        if (project / "chapters.json").is_file():
            report = {**built, **_check_chapters(project)}
            _show(report)
            raise SystemExit(0 if report["ok"] else 1)
        if not build and (newer := stale_dist(project)) is not None:  # a build that just ran either worked or raised
            raise click.ClickException(f"{newer} is newer than {project / 'dist'}: the last build failed or is missing; run gf web-build {project} and fix what it says")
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
    from factory.workers.web_serve import make_server

    host = "0.0.0.0" if lan else "127.0.0.1"
    try:
        server = make_server(project, host, port)
    except OSError as exc:
        raise click.ClickException(f"port {port} is taken ({exc.strerror}): add --port with another number, e.g. --port {port + 4}") from exc
    click.echo(f"http://{host}:{port}/   stall reports go to {project / 'perf.log'}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


def _numbers(text: str | None) -> list[int] | None:
    """"2-5,8" -> [2, 3, 4, 5, 8]."""
    if not text:
        return None
    out: list[int] = []
    for part in text.split(","):
        lo, _, hi = part.partition("-")
        try:
            out += list(range(int(lo), int(hi or lo) + 1))
        except ValueError as exc:
            raise click.BadParameter(f"waves are numbers such as 3 or 2-5,8, not {text!r}") from exc
    return out


def _rewrite(project: Path, change) -> dict:
    """Change game.json through change(game) -> new game; the old one is kept as game.json.bak."""
    f = project / "game.json"
    try:
        new = change(json.loads(f.read_text(encoding="utf-8")))
    except (*USER_ERRORS, web_game.web_td.TdSpecError, json.JSONDecodeError) as exc:
        raise click.ClickException(str(exc)) from exc
    (project / "game.json.bak").write_text(f.read_text(encoding="utf-8"), encoding="utf-8")
    f.write_text(json.dumps(new, ensure_ascii=False, indent=2), encoding="utf-8")
    return new


@click.command("td-waves")
@click.argument("project", type=DIR)
@click.option("--level", default=1, show_default=True, help="Which level: 1 is game.json itself")
@click.option("--waves", "waves_text", help="Which waves, counted from 1: 9, 4-9 or 2,5-7. Default: all")
@click.option("--hp", default=1.0, help="Multiply each group's hp")
@click.option("--count", default=1.0, help="Multiply each group's count")
@click.option("--every", default=1.0, help="Multiply the gap between enemies (below 1: a denser column)")
@click.option("--boss", default=1.0, help="Multiply the wave boss's hp")
@click.option("--at-least", default=0, help="Raise all groups of a wave together until it has this many enemies")
def td_waves(project: Path, level: int, waves_text: str | None, hp: float, count: float, every: float, boss: float, at_least: int):
    """Tower defence: make some waves harder or easier in game.json (game.json.bak keeps the old one). Then run gf web-check --quick."""
    waves = _numbers(waves_text)
    new = _rewrite(project, lambda g: web_game.web_td.scale_waves(g, level=level, waves=waves, hp=hp, count=count, every=every, boss=boss, at_least=at_least))
    own = new if level == 1 else new["levels"][level - 2]
    for n, wave in enumerate(own["waves"], 1):
        groups = ", ".join(f'{g["count"]} {g["enemy"]} hp x{g.get("hp", 1)}' for g in wave["groups"])
        click.echo(f"wave {n}: {sum(g['count'] for g in wave['groups'])} enemies ({groups})")


@click.command("web-shot")
@click.argument("project", type=DIR)
@click.argument("out", type=click.Path(dir_okay=False, path_type=Path))
@click.option("--level", default=1, show_default=True)
@click.option("--wave", default=1, show_default=True, help="The bots play (at 3x) until this wave is on the road")
@click.option("--boss", is_flag=True, help="Look closely at the wave's boss")
@click.option("--at", "at", help="Look closely at this point on the ground: x,y in metres")
@click.option("--unit", help="Look closely at one enemy (name or model, such as walker) walking alone, with no waves")
@click.option("--near", default=22.0, show_default=True, help="Camera distance in metres for --boss and --at (14 close, 70 far)")
@click.option("--end", type=click.Choice(["win", "perfect", "lose"]),
              help="End the game at that wave as a win, a win without a life lost, or a loss; OUT shows the moment after, OUT_screen.png the end screen")
@click.option("--turn", default=0.0, help="Turn the view round by this many degrees first, as a right-drag in the game does")
@click.option("--frames", default=1, type=click.IntRange(1, 12), help="Several pictures 0.2 s apart, joined into OUT, to see something move")
def web_shot(project: Path, out: Path, level: int, wave: int, boss: bool, at: str | None, unit: str | None, near: float,
             end: str | None, turn: float, frames: int):
    """Tower defence: a 1600x900 picture of the built game (gf web-build first) at a level and wave."""
    project = project.resolve()
    if at is not None:
        try:
            x, y = (float(v) for v in at.split(","))
        except ValueError as exc:
            raise click.BadParameter(f"--at is x,y in metres such as 4,-2, not {at!r}") from exc
        focus = f"{x:g},{y:g}"
    elif unit:
        focus = f"unit:{unit}"
    else:
        focus = "boss" if boss else ""
    try:
        report = _node(project, "td/shot.mjs", [str(project), str(out.resolve()), str(level), str(wave), focus, f"{near:g}", end or "", f"{turn:g}", str(frames)], timeout=1500)
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    if frames > 1:
        _sheet_of_frames(out.resolve(), frames)
    _show(report)
    if report.get("errors"):
        raise SystemExit(1)


def _sheet_of_frames(out: Path, frames: int) -> None:
    """out_1.png ... out_N.png -> out.png, side by side; the single pictures go."""
    from factory.workers.look_worker import sheet

    pictures = [out.with_name(f"{out.stem}_{i}{out.suffix}") for i in range(1, frames + 1)]
    sheet(pictures, out, labels=[f"{i * 0.2:.1f} s" for i in range(frames)], columns=min(frames, 4), cell=800)
    for p in pictures:
        p.unlink(missing_ok=True)


@click.command("td-enemies")
@click.argument("project", type=DIR)
@click.option("--names", help="Which kinds, comma separated: soldier,jeep. Default: all")
@click.option("--hp", default=1.0, help="Multiply their hp")
@click.option("--speed", default=1.0, help="Multiply their speed")
@click.option("--bounty", default=1.0, help="Multiply the money each one gives (at least 1)")
def td_enemies(project: Path, names: str | None, hp: float, speed: float, bounty: float):
    """Tower defence: change kinds of enemy in game.json, for every level (game.json.bak keeps the old one)."""
    chosen = [n.strip() for n in names.split(",")] if names else None
    new = _rewrite(project, lambda g: web_game.web_td.scale_enemies(g, names=chosen, hp=hp, speed=speed, bounty=bounty))
    for name, e in new["enemies"].items():
        click.echo(f"{name}: hp {e['hp']}  speed {e['speed']}  bounty {e['bounty']}")


def _level(project: Path, args: list[str]) -> dict:
    """Run the shooter's level tool (kits/web/shooter/level/level.mjs) in the project, the kit freshly copied in."""
    if json.loads((project / "game.json").read_text(encoding="utf-8")).get("kind") != "shooter":
        raise click.ClickException("gf level-* works on shooter games (game.json kind \"shooter\")")
    web_game.sync_kit(project)
    return _node(project, "shooter/level/level.mjs", args, timeout=300)


@click.command("level-make")
@click.argument("project", type=DIR)
def level_make(project: Path):
    """PROJECT/level.json -> the town and the fights in PROJECT/game.json (guide 20). The first run keeps game.before-level.json."""
    project = project.resolve()
    if not (project / "level.json").is_file():
        raise click.ClickException(f"no {project / 'level.json'}: copy kits/web/specs/level.json (guide 20)")
    try:
        report = _level(project, ["make", str(project)])
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    _show(report)
    if not report["ok"]:
        raise SystemExit(1)


@click.command("level-check")
@click.argument("project", type=DIR)
def level_check(project: Path):
    """Gate for a shooter map: every place reachable, cover both ways, open ground, ways in. Draws PROJECT/shots/plan.png."""
    project = project.resolve()
    shots = project / "shots"
    try:
        report = _level(project, ["check", str(project), str(shots)])
        svg = Path(report["plan"])
        subprocess.run(["convert", str(svg), str(svg.with_suffix(".png"))], check=True, capture_output=True, timeout=120)
        report["plan"] = str(svg.with_suffix(".png"))
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    _show(report)
    if not report["ok"]:
        raise SystemExit(1)



@click.command("map-dress")
@click.argument("project", type=DIR)
def map_dress(project: Path):
    """A hand-made shooter map dressed like the towns: its low cover becomes sandbags, cars, crates and rubble (same
    height, same fights) and trees, drums and tanks stand on open ground. The first run keeps game.before-dress.json."""
    project = project.resolve()
    try:
        report = _level(project, ["dress", str(project)])
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    _show(report)
    if not report["ok"]:
        raise SystemExit(1)


@click.command("level-seeds")
@click.argument("project", type=DIR)
@click.option("--count", default=20, show_default=True, help="Try seeds 1 to COUNT")
def level_seeds(project: Path, count: int):
    """Try PROJECT/level.json with many seeds: after changing the generator every one must pass (guide 20)."""
    project = project.resolve()
    try:
        report = _level(project, ["seeds", str(project), str(count)])
    except USER_ERRORS as exc:
        raise click.ClickException(str(exc)) from exc
    _show(report)
    if not report["ok"]:
        raise SystemExit(1)


COMMANDS = [web_new, web_join, web_char, web_build, web_check, web_serve, web_shot, td_waves, td_enemies, level_make, level_check, level_seeds, map_dress]
