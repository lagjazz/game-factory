"""game.json -> a playable browser folder. 2d, 2.5d and 3d sword fights share one rule book; td is tower defence, shooter a
top-down squad shooter, fps a first-person shooter, brawler a top-down fighting action RPG (each its own runtime)."""
from __future__ import annotations

import hashlib
import itertools
import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

from factory import asset_lib
from factory.config import PATHS, REPO_ROOT
from factory.pipelines import (
    brawler_arms,
    brawler_fair,
    web_brawler,
    web_fps,
    web_shooter,
    web_td,
)
from factory.workers import shooter_props
from factory.workers.char_worker import SPRITE_PRESETS, bake_character
from factory.workers.td_env import build_td_env
from factory.workers.td_units import build_td_units
from factory.workers.town_kit import build_town_kit
from factory.workers.web_art import build_art
from factory.workers.web_env import build_env

KIT = REPO_ROOT / "kits/web"
KINDS = ("2d", "2.5d", "3d", "td", "shooter", "fps", "brawler")
WEBKIT = PATHS.apps_root / "webkit"
SOUNDS = ("swing", "hit", "hurt", "step", "fall", "dodge", "alert", "cry", "ambience", "music")
DEFAULT_SOUNDS = {
    "swing": "sword_swing", "hit": "blade_hit_body", "hurt": "blade_hit_metal",
    "step": "footstep_stone", "fall": "body_fall", "dodge": "sword_swing",
    "alert": "undead_alert", "cry": "undead_death", "ambience": "wind_storm",
}
# used when the sound library (gf sfx-set kits/ue5-aaa/specs/recorded_sfx.json) is not installed
FALLBACK_SOUNDS = {"blade_hit_body": "sword_hit_armor", "blade_hit_metal": "sword_hit_flesh"}


class GameSpecError(ValueError):
    """game.json is wrong; the message says which key to change."""


def _need(where: str, obj: dict[str, Any], *keys: str) -> None:
    missing = [k for k in keys if k not in obj]
    if missing:
        raise GameSpecError(f"{where} is missing: {', '.join(missing)}")


def _check_fighters(game: dict[str, Any]) -> None:
    for name, f in game["fighters"].items():
        where = f"fighters.{name}"
        _need(where, f, "char", "hp", "speed", "attacks")
        if not f["attacks"]:
            raise GameSpecError(f"{where}.attacks is empty")
        for n, a in enumerate([*f["attacks"], *([f["heavy"]] if "heavy" in f else [])]):
            _need(f"{where} attack {n}", a, "clip", "damage")
    if game["player"] not in game["fighters"]:
        raise GameSpecError(f"player {game['player']!r} is not in fighters ({', '.join(game['fighters'])})")


def _check_enemy(where: str, name: Any, game: dict[str, Any]) -> None:
    if name not in game["fighters"] or name == game["player"]:
        have = ", ".join(k for k in game["fighters"] if k != game["player"])
        raise GameSpecError(f"{where}: fighter {name!r} must be one of: {have}")


def _check_side(game: dict[str, Any]) -> None:
    level = game["level"]
    _need("level", level, "start", "ground", "enemies", "goal")
    grounds = sorted(level["ground"])
    for g in [*grounds, *level.get("platforms", [])]:
        if len(g) != 3 or g[0] >= g[1]:
            raise GameSpecError(f"level.ground/platforms entry {g} must be [x0, x1, top] with x0 < x1")
    for a, b in itertools.pairwise(grounds):
        if b[0] - a[1] > 3.2:
            raise GameSpecError(f"gap from {a[1]} to {b[0]} is {b[0] - a[1]:.1f} m; the hero can jump 3.2 m")
        if b[2] - a[2] > 1.7:
            raise GameSpecError(f"step up at x={b[0]} is {b[2] - a[2]:.1f} m; the hero can jump 1.7 m")

    def on_ground(x: float) -> bool:
        return any(g[0] + 0.5 <= x <= g[1] - 0.5 for g in grounds)

    for where, x in [("start", level["start"][0]), ("goal", level["goal"]), *((f"enemies[{i}]", e.get("x")) for i, e in enumerate(level["enemies"]))]:
        if x is None or not on_ground(x):
            spans = ", ".join(f"{g[0]}-{g[1]}" for g in grounds)
            raise GameSpecError(f"level.{where}: x={x} is not on the ground; it must be at least 0.5 inside one of: {spans}")
    for i, e in enumerate(level["enemies"]):
        _check_enemy(f"level.enemies[{i}]", e.get("fighter"), game)
    pictures = game.get("art", {}).get("pictures", {})
    for i, p in enumerate(game.get("art", {}).get("props", [])):
        if p.get("picture") not in pictures:
            raise GameSpecError(f"art.props[{i}].picture {p.get('picture')!r} is not in art.pictures")


def _check_arena(game: dict[str, Any]) -> None:
    level = game["level"]
    _need("level", level, "start", "arena", "waves")
    x0, y0, x1, y1 = level["arena"]
    if x0 >= x1 or y0 >= y1:
        raise GameSpecError("level.arena must be [x0, y0, x1, y1] with x0 < x1 and y0 < y1")

    def inside(p: list[float]) -> bool:
        return x0 + 0.5 <= p[0] <= x1 - 0.5 and y0 + 0.5 <= p[1] <= y1 - 0.5

    if not inside(level["start"]):
        raise GameSpecError("level.start must be inside level.arena")
    if not level["waves"] or not all(level["waves"]):
        raise GameSpecError("level.waves needs at least one wave and no empty ones")
    for i, wave in enumerate(level["waves"]):
        for j, e in enumerate(wave):
            _check_enemy(f"level.waves[{i}][{j}]", e.get("fighter"), game)
            if not inside(e.get("at", [1e9, 1e9])):
                raise GameSpecError(f"level.waves[{i}][{j}].at must be inside level.arena")
    if "scene" not in game:
        raise GameSpecError("scene is missing (a scene JSON as in guide 04, or the path of one)")


def validate(game: dict[str, Any]) -> None:
    if game.get("kind") == "brawler":
        try:
            return web_brawler.validate(game)
        except web_brawler.BrawlerSpecError as exc:
            raise GameSpecError(str(exc)) from exc
    if game.get("kind") == "fps":
        try:
            return web_fps.validate(game)
        except web_fps.FpsSpecError as exc:
            raise GameSpecError(str(exc)) from exc
    if game.get("kind") == "shooter":
        try:
            return web_shooter.validate(game)
        except web_shooter.ShooterSpecError as exc:
            raise GameSpecError(str(exc)) from exc
    if game.get("kind") == "td":
        try:
            return web_td.validate(game)
        except web_td.TdSpecError as exc:
            raise GameSpecError(str(exc)) from exc
    _need("game.json", game, "kind", "title", "player", "fighters", "chars", "level")
    if game["kind"] not in KINDS:
        raise GameSpecError(f"kind must be one of {', '.join(KINDS)}")
    _check_fighters(game)
    for name, f in game["fighters"].items():
        if f["char"] not in game["chars"]:
            raise GameSpecError(f"fighters.{name}.char {f['char']!r} is not in chars ({', '.join(game['chars'])})")
    (_check_side if game["kind"] == "2d" else _check_arena)(game)


def _load_ref(ref: Any, project: Path) -> dict[str, Any]:
    """A JSON object, or the path of one: in the project, or in the factory."""
    if isinstance(ref, dict):
        return ref
    for base in (project, REPO_ROOT):
        p = base / str(ref)
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    raise GameSpecError(f"no such file: {ref}")


# the baker (runs in Blender) and the plain-numpy modules it imports: a change in any of them bakes again
BAKER = ("char_blender.py", "strikes.py", "hinge.py", "timing.py", "fist.py", "torso.py")


def _files_in(value: Any, base: Path) -> list[Path]:
    """Every string in a spec that names an existing file (lib: references and paths)."""
    if isinstance(value, dict):
        return [f for v in value.values() for f in _files_in(v, base)]
    if isinstance(value, list):
        return [f for v in value for f in _files_in(v, base)]
    if isinstance(value, str) and value:
        try:
            p = asset_lib.resolve(value, base)
        except asset_lib.AssetLibError:
            return []
        return [p] if p.is_file() else []
    return []


def bake_stamp(spec: dict[str, Any], base: Path) -> str:
    """What a character's bake depends on: its spec, the baker's code, and each model and clip file it names
    (path, size, time), so a clip replaced under the same name is baked again."""
    workers = REPO_ROOT / "factory/workers"
    code = {m: hashlib.sha256((workers / m).read_bytes()).hexdigest() for m in BAKER}
    files = sorted({f"{f.resolve()} {f.stat().st_size} {f.stat().st_mtime_ns}" for f in _files_in(spec, base)})
    return json.dumps([spec, code, files], sort_keys=True)


def _characters(game: dict[str, Any], project: Path, out: Path) -> dict[str, Any]:
    """Bake every character the game uses; unchanged ones are kept."""
    out.mkdir(parents=True, exist_ok=True)
    baked = {}
    for name, ref in game["chars"].items():
        spec = {**_load_ref(ref, project), "name": name}
        if game["kind"] in SPRITE_PRESETS:
            own = spec.get("sprites")
            spec["sprites"] = {**(own if isinstance(own, dict) else {}), "preset": game["kind"]}
        else:
            spec.pop("sprites", None)
        stamp, want = out / f"{name}.spec", bake_stamp(spec, project)
        if not stamp.exists() or stamp.read_text(encoding="utf-8") != want:
            # a directory of its own, because the baker clears its scratch folders
            work = project / ".bake" / name
            report = bake_character(spec, work)
            if report["problems"]:
                raise GameSpecError(f"chars.{name}: {'; '.join(report['problems'])}")
            for f in work.iterdir():
                shutil.copy2(f, out / f.name)
            stamp.write_text(want, encoding="utf-8")
        baked[name] = json.loads((out / f"{name}.json").read_text(encoding="utf-8"))
    if game["kind"] == "brawler":  # a move list per fighter, not attacks
        try:
            web_brawler.check_moves(game, baked)
        except web_brawler.BrawlerSpecError as exc:
            raise GameSpecError(str(exc)) from exc
        return baked
    for name, f in game.get("fighters", {}).items():
        clips = baked[f["char"]]["clips"]
        for a in [*f["attacks"], *([f["heavy"]] if "heavy" in f else [])]:
            if "window" not in clips.get(a["clip"], {}):
                have = ", ".join(k for k, v in clips.items() if "window" in v)
                raise GameSpecError(f"fighters.{name}: {a['clip']!r} is not an attack of {f['char']}; have: {have}")
    return baked


def shooter_guns(game: dict[str, Any], project: Path, out: Path) -> dict[str, Any]:
    """The shooter's gun models (gf gun-prep GLBs) packed for the browser into out; returns weapons pointing at them."""
    from factory.workers import char_worker

    weapons = {}
    for name, w in game["weapons"].items():
        if "model" not in w:
            weapons[name] = w
            continue
        src = asset_lib.resolve(w["model"], project)
        if not src.is_file():
            raise GameSpecError(f"weapons.{name}.model: no such file: {w['model']}")
        out.mkdir(parents=True, exist_ok=True)
        dst, stamp = out / f"{name}.glb", out / f"{name}.from"
        want = f"{src.resolve()} {src.stat().st_mtime_ns}"
        if not dst.exists() or not stamp.exists() or stamp.read_text(encoding="utf-8") != want:
            char_worker._web_glb(src, dst)
            stamp.write_text(want, encoding="utf-8")
        weapons[name] = {**w, "model": f"guns/{name}.glb"}
    return weapons


def shooter_art(game: dict[str, Any], project: Path, out: Path) -> dict[str, Any]:
    """The painting on a level's opening page ("art": a lib: or project picture), small enough for the web; returns the game naming it."""
    from PIL import Image

    def one(level: dict[str, Any], n: int) -> dict[str, Any]:
        if "art" not in level:
            return level
        src = asset_lib.resolve(level["art"], project)
        if not src.is_file():
            raise GameSpecError(f"level {n}: no such picture: {level['art']}")
        out.mkdir(parents=True, exist_ok=True)
        dst = out / f"level_{n}.jpg"
        if not dst.exists() or dst.stat().st_mtime_ns < src.stat().st_mtime_ns:
            Image.open(src).convert("RGB").save(dst, quality=84)
        return {**level, "art": f"story/{dst.name}"}

    return {**one(game, 1), **({"levels": [one(level, i) for i, level in enumerate(game["levels"], 2)]} if "levels" in game else {})}


def shooter_mechs(game: dict[str, Any], project: Path, out: Path) -> list[str]:
    """The rigged machines (gf mech) the game names, copied for the browser."""
    out.mkdir(parents=True, exist_ok=True)
    for name, ref in game.get("mechs", {}).items():
        src = asset_lib.resolve(ref, project)
        if not src.is_file():
            raise GameSpecError(f"mechs.{name}: no such file: {ref}")
        dst = out / f"{name}.glb"
        if not dst.exists() or dst.stat().st_mtime_ns < src.stat().st_mtime_ns or dst.stat().st_size != src.stat().st_size:
            shutil.copyfile(src, dst)
    return sorted(game.get("mechs", {}))


def _stock_sounds(table: dict[str, str]) -> dict[str, str]:
    """The sounds of the table that exist on this machine."""
    lib = PATHS.sound_library
    picks = {name: next((r for r in (ref, FALLBACK_SOUNDS.get(ref)) if r and any(lib.glob(f"{r}_*.wav"))), None) for name, ref in table.items()}
    return {name: ref for name, ref in picks.items() if ref}


def _sounds(table: dict[str, Any], out: Path) -> dict[str, list[str]]:
    """Names from the sfx library, or files -> small ogg files. One silent name must not stop a build, so it is reported instead."""
    lib = PATHS.sound_library
    out.mkdir(parents=True, exist_ok=True)
    done: dict[str, list[str]] = {}
    for name in dict.fromkeys((*SOUNDS, *web_td.SOUNDS, *web_shooter.SOUNDS, *web_fps.SOUNDS, *web_brawler.SOUNDS)):  # every name some kind of game plays
        ref = table.get(name)
        if ref is None:
            continue
        files = [Path(ref)] if Path(ref).is_file() else sorted(lib.glob(f"{Path(str(ref)).name}_*.wav"))
        if not files:
            have = sorted({f.stem.rsplit("_", 1)[0] for f in lib.glob("*.wav")})
            raise GameSpecError(f"sounds.{name}: nothing called {ref!r}; leave it out, or use one of: {', '.join(have)}")
        done[name] = []
        for f in files:
            dst = out / f"{name}_{f.stem}.ogg"
            if not dst.exists() or dst.stat().st_mtime < f.stat().st_mtime:
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(f), "-c:a", "libvorbis", "-q:a", "4", str(dst)], check=True, timeout=120)
            done[name].append(f"./assets/sfx/{dst.name}")
    used = {Path(f).name for files in done.values() for f in files}
    for old in out.glob("*.ogg"):
        if old.name not in used:
            old.unlink()
    return done


def sync_kit(project: Path) -> None:
    """Engine code always comes from the factory, so a fix there reaches every game."""
    src = project / "src"
    shutil.rmtree(src, ignore_errors=True)
    for part in ("core", "flat2d", "three", "td", "shooter", "fps", "brawler"):
        shutil.copytree(KIT / part, src / part)
    shutil.copy2(KIT / "index.html", project / "index.html")
    shutil.copy2(KIT / "vite.config.js", project / "vite.config.js")
    (project / "package.json").write_text('{"type":"module","private":true}\n', encoding="utf-8")
    link = project / "node_modules"
    if not link.exists():
        link.symlink_to(WEBKIT / "node_modules")


def _run_vite(project: Path) -> None:
    run = subprocess.run([str(WEBKIT / "node_modules/.bin/vite"), "build", "--logLevel", "warn"], cwd=project, capture_output=True, text=True, timeout=300, check=False)
    if run.returncode != 0:
        raise RuntimeError(f"vite build failed:\n{(run.stdout + run.stderr)[-2500:]}")


def new_game(project: Path, kind: str) -> Path:
    if kind not in KINDS:
        raise GameSpecError(f"kind must be one of {', '.join(KINDS)}")
    if (project / "game.json").exists():
        raise GameSpecError(f"{project}/game.json already exists")
    project.mkdir(parents=True, exist_ok=True)
    shutil.copy2(KIT / "specs" / f"{kind}.json", project / "game.json")
    return project / "game.json"


def load_game(project: Path) -> dict[str, Any]:
    f = project / "game.json"
    if not f.is_file():
        raise GameSpecError(f"no {f}; start with: gf web-new {project} --kind 2d")
    try:
        game = json.loads(f.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise GameSpecError(f"game.json is not valid JSON: {exc}") from exc
    validate(game)
    return game


def build_game(project: Path) -> dict[str, Any]:
    """Everything: characters, scenery, sounds, code -> project/dist."""
    project = project.resolve()
    game = load_game(project)
    assets = project / "public/assets"
    assets.mkdir(parents=True, exist_ok=True)
    tower_defence = game["kind"] == "td"
    shooter = game["kind"] == "shooter"
    fps = game["kind"] == "fps"
    brawler = game["kind"] == "brawler"
    if (not tower_defence and not shooter and not fps) or ((shooter or fps) and game.get("chars")):
        _characters(game, project, assets / "chars")
    stock = _stock_sounds(
        web_brawler.SOUNDS if brawler else web_fps.SOUNDS if fps else web_td.SOUNDS if tower_defence
        else web_shooter.SOUNDS if shooter else DEFAULT_SOUNDS
    )
    out = {**game, "sounds": _sounds({**stock, **game.get("sounds", {})}, assets / "sfx")}
    report: dict[str, Any] = {"kind": game["kind"]}
    if brawler:
        try:
            out["arena"] = web_brawler.pack_arena(game, project, assets / "arena")
            out["hitfx"] = web_brawler.pack_hit_fx(assets / "fx")
            report["crowd"] = web_brawler.pack_crowd(game["arena"], project, assets / "crowd")
            web_brawler.pack_shops(game["arena"], assets / "shops")
            out["arms"] = brawler_arms.pack_arms(game, assets / "arms")
            out |= brawler_fair.pack_fair(game, assets)
            out |= web_brawler.pack_film(game, assets)
        except web_brawler.BrawlerSpecError as exc:
            raise GameSpecError(str(exc)) from exc
        report["arena_props"] = len(out["arena"]["props"])
    elif fps:
        packed = web_fps.pack_fps_assets(game, project, assets)
        out["models"] = packed["models"]
        out["ui"] = packed["ui"]
        out["music"] = packed["music"]
        out["textures"] = packed.get("textures", {})
        report["models"] = sorted(packed["models"].keys())
        report["music"] = sorted(packed["music"].keys())
    elif game["kind"] == "2d":
        out["art"] = build_art(game.get("art", {}), project / "art", assets / "art")
    elif shooter:  # the tower defence battlefield, its vehicles, the soldiers' guns
        out = shooter_art(out, project, assets / "story")
        out["weapons"] = shooter_guns(game, project, assets / "guns")
        report["mechs"] = shooter_mechs(game, project, assets / "mechs")
        levels = web_shooter.level_games(game)
        for i, level in enumerate(levels):  # each level its own ground, sky and light
            build_td_env(level["map"].get("theme", "field"), level.get("lighting", "dusk"), assets / "env" / str(i))
        report["real_models"] = sorted(build_td_units(web_shooter.vehicle_models(game), assets / "units"))
        props = shooter_props.pack_kit(assets / "props", port=any(level["map"].get("port") for level in levels), works=any(level["map"].get("works") for level in levels))  # detailed models for cars, barriers, trees...; the rest stay simple shapes
        report["props"] = sorted(props["props"])
        if props["missing"]:
            report["props_not_made_yet"] = props["missing"]
        # a generated town (gf level-make, or the operation's maps drawn in the browser): scanned plaster and brick, Blender windows and doors
        if game.get("operation") or any(level["map"].get("town") for level in levels):
            report["town_kit"] = sorted(build_town_kit(assets / "town")["pieces"])
    elif tower_defence:
        for i, level in enumerate(web_td.level_games(game)):  # each level its own ground, sky and plants
            build_td_env(level["map"].get("theme", "field"), level.get("lighting", "day"), assets / "env" / str(i))
        report["real_models"] = sorted(build_td_units(web_td.enemy_models(game), assets / "units"))
    else:
        scene = _load_ref(game["scene"], project)
        scene = {"level": "/Game/web", "cameras": {"a": {"at": [0, -20, 2], "look": [0, 0, 2]}}, "pieces": [], **scene}
        env = build_env(scene, assets / "env")
        report["plant_triangles"] = env["model_tris"]
        out["scene"] = "env"
    out.pop("chars", None)
    (assets / "game.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    sync_kit(project)
    _run_vite(project)
    dist = project / "dist"
    report["size_mb"] = round(sum(f.stat().st_size for f in dist.rglob("*") if f.is_file()) / 1e6, 1)
    report["dist"] = str(dist)
    return report
