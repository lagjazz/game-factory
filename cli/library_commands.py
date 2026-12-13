"""`gf assets`: the shared library of finished, game-ready models and sounds (see gf guide 19)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import click

from factory import asset_lib

SRC = click.Path(exists=True, path_type=Path)


def _describe(model: Path, out: Path) -> dict[str, Any]:
    """Size, triangles and a preview sheet from gf look; an unreadable model just gets no preview."""
    from factory.workers.look_worker import look

    try:
        info = look(model, out, size=200)
    except (RuntimeError, OSError, ValueError) as exc:
        click.echo(f"  (no preview: {str(exc).splitlines()[0][:120]})", err=True)
        return {}
    return {"triangles": info.get("tris"), "size_m": info.get("size")}


def _line(card: dict[str, Any]) -> str:
    size = "x".join(f"{v:.2f}" for v in card["size_m"]) + " m" if card.get("size_m") else ""
    tris = f"{card['triangles']} tris" if card.get("triangles") else ""
    lic = ",".join(card["license"]) + (" no-AI" if card.get("no_ai") else "")
    bits = "  ".join(b for b in (size, tris, lic) if b)
    return f"{card['ref']:<44} {bits}\n    {card.get('note') or ''} [{', '.join(card.get('tags', []))}] from {card['source']}"


@click.group("assets")
def assets():
    """The shared library of finished assets (asset-library/ready): find one, then write its lib: reference in a spec."""


@assets.command("list")
@click.option("--kind", type=click.Choice(sorted(asset_lib.KINDS)), default=None)
def list_cmd(kind: str | None):
    """Every asset (or every one of a kind)."""
    cards = asset_lib.search([], kind=kind)
    for card in cards:
        click.echo(_line(card))
    click.echo(f"{len(cards)} assets in {asset_lib.ready_dir()}")


@assets.command("search")
@click.argument("words", nargs=-1, required=True)
@click.option("--kind", type=click.Choice(sorted(asset_lib.KINDS)), default=None)
@click.option("--json", "as_json", is_flag=True, help="Cards as JSON")
def search_cmd(words: tuple[str, ...], kind: str | None, as_json: bool):
    """Assets whose name, tags, note or source contain every word, e.g. gf assets search soldier masked."""
    cards = asset_lib.search(words, kind=kind)
    if as_json:
        click.echo(json.dumps(cards, indent=1, ensure_ascii=False))
        return
    for card in cards:
        click.echo(_line(card))
    if not cards:
        raise click.ClickException(f"nothing matches {' '.join(words)}; try fewer words or gf assets list")


@assets.command("add")
@click.argument("src", type=SRC)
@click.option("--kind", type=click.Choice(sorted(asset_lib.KINDS)), required=True)
@click.option("--name", required=True, help="lower_case name, e.g. assault_rifle_14")
@click.option("--license", "licenses", multiple=True, required=True, type=click.Choice(sorted(asset_lib.LICENSES)),
              help="Repeat for mixed sets")
@click.option("--source", required=True, help="Where it came from: pack name, website, or the gf command that made it")
@click.option("--tag", "tags", multiple=True, help="Search words; repeat")
@click.option("--note", default="", help="One line: what it is good for")
@click.option("--no-ai", is_flag=True, help="Never give these files to an AI model (Sonniss sounds)")
@click.option("--set", "extra", multiple=True, help="Extra fact KEY=VALUE, e.g. length_m=0.9")
@click.option("--force", is_flag=True, help="Replace an asset with the same name")
@click.option("--no-preview", is_flag=True)
def add_cmd(src: Path, kind: str, name: str, licenses: tuple[str, ...], source: str, tags: tuple[str, ...], note: str,
            no_ai: bool, extra: tuple[str, ...], force: bool, no_preview: bool):
    """Copy a FINISHED file (or folder of sounds) into the library with its card. Look at it first (gf look)."""
    facts: dict[str, Any] = {}
    for item in extra:
        key, _, value = item.partition("=")
        try:
            facts[key] = json.loads(value)
        except json.JSONDecodeError:
            facts[key] = value
    try:
        card = asset_lib.add(src, kind, name, license=list(licenses), source=source, tags=tags, note=note, force=force,
                             no_ai=no_ai, extra=facts, describe=None if no_preview else _describe)
    except asset_lib.AssetLibError as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(_line(card))


@assets.command("check")
def check_cmd():
    """Gate: every card has its file, every file has a card, every licence is known."""
    problems = asset_lib.check()
    for p in problems:
        click.echo(p)
    click.echo(f"{len(asset_lib.catalog())} assets, {len(problems)} problems")
    if problems:
        raise SystemExit(1)


@assets.command("where")
@click.argument("ref")
def where_cmd(ref: str):
    """The file a lib: reference points at."""
    try:
        path = asset_lib.resolve(ref)
    except asset_lib.AssetLibError as exc:
        raise click.ClickException(str(exc)) from exc
    if not path.exists():
        raise click.ClickException(f"{ref} -> {path}: not there (gf assets search ...)")
    click.echo(str(path))


COMMANDS = (assets,)
