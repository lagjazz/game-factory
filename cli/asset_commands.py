"""`gf` commands for assets, audio and the workflow guides."""
from __future__ import annotations

import json
from pathlib import Path

import click

from factory.config import REPO_ROOT

FILE = click.Path(exists=True, dir_okay=False, path_type=Path)
OUT = click.Path(path_type=Path)
GUIDES = REPO_ROOT / "docs/guides"


def _show(data: object) -> None:
    click.echo(json.dumps(data, indent=2, ensure_ascii=False))


@click.command("guide")
@click.argument("topic", required=False)
def guide(topic: str | None):
    """Print a workflow guide. Without TOPIC: list them. Read the matching one before starting work."""
    files = sorted(GUIDES.glob("*.md"))
    if topic is None:
        for f in files:
            click.echo(f"{f.stem:22} {f.read_text(encoding='utf-8').splitlines()[0].lstrip('# ')}")
        return
    hits = [f for f in files if topic.lower() in f.stem.lower()]
    if len(hits) != 1:
        raise click.ClickException(f"{len(hits)} guides match {topic!r}; have: {', '.join(f.stem for f in files)}")
    click.echo(hits[0].read_text(encoding="utf-8"))


@click.command("asset-qa")
@click.argument("glb", type=FILE)
@click.option("--metallic", is_flag=True, help="The object really is metal")
@click.option("--tiling", is_flag=True, help="Uses tiling materials (modular kit): skip atlas checks")
def asset_qa(glb: Path, metallic: bool, tiling: bool):
    """Gate 2-Q: normals, UV islands, UV coverage, textures. Exit code 1 = do not ship this asset."""
    from factory.qa.gate_asset_quality import evaluate_asset_quality

    report = evaluate_asset_quality(glb, metallic=metallic, tiling=tiling)
    for c in report["checks"]:
        click.echo(f"{'PASS' if c['passed'] else 'FAIL'}  {c['name']}: {c['detail']}" + ("" if c["passed"] else f"\n      FIX: {c['fix']}"))
    click.echo(report["status"])
    if not report["passed"]:
        raise SystemExit(1)


@click.command("uv-prep")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
@click.option("--faces", default=60000, show_default=True)
def uv_prep(src: Path, dst: Path, faces: int):
    """Weld, decimate and unwrap a raw generated mesh."""
    from factory.workers.uv_worker import prepare_uv_mesh

    _show(prepare_uv_mesh(src, dst, target_faces=faces))


@click.command("normal-bake")
@click.argument("high", type=FILE)
@click.argument("low", type=FILE)
@click.argument("dst", type=OUT)
def normal_bake(high: Path, low: Path, dst: Path):
    """Bake HIGH's detail into a normal map on LOW (CPU, safe while the GPU is busy)."""
    from factory.workers.uv_worker import bake_normals_from_high

    _show(bake_normals_from_high(high, low, dst))


@click.command("modkit")
@click.argument("out_dir", type=OUT)
def modkit(out_dir: Path):
    """Build the modular castle kit (walls, arches, towers, roofs, ground) with Blender."""
    from factory.workers.modkit_worker import build_modkit

    _show(build_modkit(out_dir))


@click.command("weapon-prep")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
@click.option("--length", default=1.30, show_default=True, help="Total length in metres")
@click.option("--grip", default=0.20, show_default=True, help="Grip position, 0 = pommel, 1 = tip")
def weapon_prep(src: Path, dst: Path, length: float, grip: float):
    """Put the origin on the grip, the blade on +Z in Unreal, and scale to LENGTH."""
    from factory.workers.blender_worker import canonicalize_weapon_glb

    _show(canonicalize_weapon_glb(src, dst, target_length_m=length, grip_ratio=grip, auto_orient=True))


@click.group("polyhaven")
def polyhaven():
    """Free CC0 scanned surfaces, plants and rocks."""


@polyhaven.command("search")
@click.argument("kind", type=click.Choice(["textures", "models", "hdris"]))
@click.argument("words", nargs=-1, required=True)
def polyhaven_search(kind: str, words: tuple[str, ...]):
    """Ids whose name/tags contain every WORD, most downloaded first."""
    from factory.workers.polyhaven_worker import search

    for hit in search(kind, *words)[:30]:
        click.echo(hit["id"])


@polyhaven.command("get")
@click.argument("asset_id")
@click.option("--surface", is_flag=True, help="Tiling texture set for Unreal")
@click.option("--resolution", default="2k", show_default=True)
def polyhaven_get(asset_id: str, surface: bool, resolution: str):
    from factory.workers.polyhaven_worker import download, download_texture_set

    _show((download_texture_set if surface else download)(asset_id, resolution))


@click.command("sfx-set")
@click.argument("spec", type=FILE)
@click.argument("out_dir", type=OUT)
@click.option("--steps", default=50, show_default=True)
def sfx_set(spec: Path, out_dir: Path, steps: int):
    """Several variants of every sound in SPEC (see kits/ue5-aaa/specs/combat_sfx.json). Prompts use GPU0: close Unreal first."""
    from factory.scheduler.gpu_lock import GPU0BusyError
    from factory.workers.sfx_worker import generate_sfx_set

    try:
        _show(generate_sfx_set(spec, out_dir, steps=steps))
    except (GPU0BusyError, ValueError) as exc:
        raise click.ClickException(str(exc)) from exc


@click.command("sfx-find")
@click.argument("words", nargs=-1, required=True)
def sfx_find(words: tuple[str, ...]):
    """Search the downloaded sound library (file names are English): gf sfx-find sword metal."""
    from factory.workers import sfx_library as lib

    hits = lib.find(" ".join(words))
    if not hits:
        raise click.ClickException(f"nothing matches {' '.join(words)!r}; use fewer words")
    for p in hits[:20]:
        x = lib.read(p)
        click.echo(f"{len(x) / lib.SR:6.1f} s  {len(lib.split_takes(x, lib.SR)):3d} takes  {p.name}")


@click.command("sfx-carve")
@click.argument("src", type=click.Path(exists=True, file_okay=False, path_type=Path))
@click.argument("names", type=FILE)
@click.argument("out_dir", type=OUT, required=False)
def sfx_carve(src: Path, names: Path, out_dir: Path | None):
    """Sounds out of a bought Unreal pack: NAMES is {"name": "asset_name_pattern*"}; each becomes name_01.wav ... in OUT_DIR (default: the game sound library)."""
    import json

    from factory.config import PATHS
    from factory.workers.uasset_audio import carve_set

    try:
        made = carve_set(src, json.loads(names.read_text(encoding="utf-8")), out_dir or PATHS.data_root / "staging/sfx_combat")
    except ValueError as exc:
        raise click.ClickException(str(exc)) from exc
    for name, files in made.items():
        click.echo(f"{name}: {len(files)}")


@click.command("motion")
@click.argument("prompt")
@click.argument("out_dir", type=OUT)
@click.option("--seconds", default=3.0, show_default=True)
@click.option("--samples", default=3, show_default=True, help="Takes to choose from")
@click.option("--seed", default=1, show_default=True)
def motion(prompt: str, out_dir: Path, seconds: float, samples: int, seed: int):
    """Text to motion (Kimodo): PROMPT in English -> FBX takes for `gf ue5-moveset`. Uses GPU0: close Unreal first."""
    from factory.scheduler.gpu_lock import GPU0BusyError
    from factory.workers.kimodo_worker import generate_motion

    try:
        _show([str(p) for p in generate_motion(prompt, out_dir, seconds, samples, seed)])
    except (GPU0BusyError, ValueError) as exc:
        raise click.ClickException(str(exc)) from exc


COMMANDS = (motion, guide, asset_qa, uv_prep, normal_bake, modkit, weapon_prep, polyhaven, sfx_set, sfx_find, sfx_carve)
