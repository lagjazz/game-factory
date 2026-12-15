"""`gf look`, `gf sheet`, `gf concepts`: pictures to judge models and ideas by (instead of hand-made scripts)."""
from __future__ import annotations

import json
from pathlib import Path

import click

from factory.workers.image2d_worker import generate_2d_asset
from factory.workers.look_worker import look, sheet
from factory.workers import prop_prep, tree_worker

FILE = click.Path(exists=True, dir_okay=False, path_type=Path)
OUT = click.Path(dir_okay=False, path_type=Path)


@click.command("look")
@click.argument("model", type=FILE)
@click.argument("out", type=OUT)
@click.option("--size", default=320, show_default=True, help="Pixels of each view")
def look_cmd(model: Path, out: Path, size: int):
    """A model (GLB/FBX) from the front (-y), right, back, left and top on one sheet, with its size in metres and triangles.

    Look at every generated or converted model before it goes into a game: is it whole, textured, facing -y, the right size?
    Models packed for the browser (meshopt) cannot be read: look at the source.
    """
    try:
        info = look(model, out, size=size)
    except (RuntimeError, OSError, ValueError) as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(json.dumps(info, indent=2))


@click.command("sheet")
@click.argument("out", type=OUT)
@click.argument("pictures", nargs=-1, required=True, type=FILE)
@click.option("--columns", default=6, show_default=True)
@click.option("--cell", default=220, show_default=True, help="Pixels of each picture")
def sheet_cmd(out: Path, pictures: tuple[Path, ...], columns: int, cell: int):
    """Several pictures on one sheet, each with its file name: to compare and choose."""
    click.echo(str(sheet(list(pictures), out, columns=columns, cell=cell)))


def _seeds(text: str) -> list[int]:
    try:
        return [int(s) for s in text.split(",") if s.strip()]
    except ValueError as exc:
        raise click.BadParameter(f"seeds are numbers such as 11,23, not {text!r}") from exc


@click.command("concepts")
@click.argument("listing", type=FILE)
@click.argument("out_dir", type=click.Path(file_okay=False, path_type=Path))
@click.option("--seeds", default="11,23", show_default=True, help="One picture per seed for every line")
@click.option("--prefix", default="", help="Put before every description, e.g. the style shared by all")
@click.option("--mode", default="3d_concept_prop", show_default=True, help="As gf gen2d --mode")
def concepts_cmd(listing: Path, out_dir: Path, seeds: str, prefix: str, mode: str):
    """Concept pictures for many things at once (GPU0): LISTING has one "name|description" per line (# for notes).

    Makes OUT_DIR/name_seed.png (kept if already there) and OUT_DIR/sheet.png of all to choose from.
    """
    numbers = _seeds(seeds)
    out_dir.mkdir(parents=True, exist_ok=True)
    made = []
    for line in listing.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        name, _, text = (part.strip() for part in line.partition("|"))
        if not text:
            raise click.ClickException(f"{listing.name}: a line is name|description, not {line!r}")
        for seed in numbers:
            dst = out_dir / f"{name}_{seed}.png"
            if not dst.exists():
                click.echo(f"drawing {dst.name}")
                generate_2d_asset(f"{prefix} {text}".strip(), dst, mode=mode, seed=seed)
            made.append(dst)
    click.echo(str(sheet(made, out_dir / "sheet.png", columns=2 * len(numbers))))


@click.command("views")
@click.argument("ref", type=FILE)
@click.argument("out_dir", type=click.Path(file_okay=False, path_type=Path))
@click.option("--view", "views", multiple=True, default=("left", "back", "right"), show_default=True, help="front front_right right back_right back back_left left front_left; repeat")
@click.option("--elevation", default="eye-level shot", show_default=True, help="low-angle shot, eye-level shot, elevated shot, high-angle shot")
@click.option("--distance", default="wide shot", show_default=True, help="close-up, medium shot, wide shot")
@click.option("--seed", default=7, show_default=True)
@click.option("--steps", default=8, show_default=True)
def views_cmd(ref: Path, out_dir: Path, views: tuple[str, ...], elevation: str, distance: str, seed: int, steps: int):
    """The object in REF seen from other sides (GPU0): OUT_DIR/{view}.png plus sheet.png, for multi-view 3D.

    Qwen-Image-Edit-2511 turns the camera with the multiple-angles LoRA. Look at the sheet: every view must
    show the same object (same windows, same damage) or the 3D model will be a mix of two.
    """
    from factory.workers.views_worker import make_views

    try:
        made = make_views(ref, out_dir, list(views), elevation, distance, seed, steps)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    click.echo(str(sheet([out_dir / "reference.png", *map(Path, made.values())], out_dir / "sheet.png", columns=len(made) + 1)))


@click.command("tree")
@click.argument("out", type=click.Path(dir_okay=False, path_type=Path))
@click.option("--preset", type=click.Choice(list(tree_worker.PRESETS)), default="street", show_default=True)
@click.option("--set", "changes", default="{}", help='JSON of parameters to change, e.g. \'{"height_m": 9, "density": 1}\'')
@click.option("--seed", type=int, default=1, show_default=True, help="Another seed = another tree of the same kind")
@click.option("--preview", type=click.Path(dir_okay=False, path_type=Path), help="A front picture of it")
def tree_cmd(out: Path, preset: str, changes: str, seed: int, preview: Path | None):
    """Grow a tree in Blender (no GPU, seconds): bark and full leaf crowns, GLB. Image-to-3D cannot make trees."""
    try:
        stats = tree_worker.grow(tree_worker.params(preset, json.loads(changes)), seed, out, preview)
    except (ValueError, RuntimeError, OSError) as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(json.dumps({"out": str(out), **stats}))


@click.command("prop-prep")
@click.argument("src", type=click.Path(exists=True, dir_okay=False, path_type=Path))
@click.argument("dst", type=click.Path(dir_okay=False, path_type=Path))
@click.option("--tris", type=int, default=8000, show_default=True, help="Triangles to keep (a car 12000, a drum 3000)")
@click.option("--texture", type=int, default=1024, show_default=True)
def prop_prep_cmd(src: Path, dst: Path, tris: int, texture: int):
    """A model from gf gen3d (100k+ triangles, 30 MB) -> a game prop: fewer triangles, webp textures. Then gf look it."""
    try:
        click.echo(json.dumps(prop_prep.prep(src, dst, tris, texture)))
    except (ValueError, RuntimeError, OSError) as exc:
        raise click.ClickException(str(exc)) from exc


COMMANDS = [look_cmd, tree_cmd, prop_prep_cmd, sheet_cmd, concepts_cmd, views_cmd]
