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


@click.group("raw")
def raw():
    """Index & search raw source assets (/mnt/mybook/Assets): archives, FBX animations, Unreal/Unity packs."""


@raw.command("index")
@click.option("--root", type=click.Path(exists=True, file_okay=False, path_type=Path), default=None,
              help="Raw assets root directory (default: GF_RAW_ASSETS_ROOT or /mnt/mybook/Assets)")
def raw_index_cmd(root: Path | None):
    """Scan raw source assets and build/refresh the fast SQLite search index."""
    from factory import raw_index

    try:
        meta = raw_index.build_index(root=root)
    except FileNotFoundError as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(json.dumps(meta, indent=2, ensure_ascii=False))


@raw.command("stats")
@click.option("--json", "as_json", is_flag=True)
def raw_stats_cmd(as_json: bool):
    """Show summary counts and storage breakdown of the indexed raw asset library."""
    from factory import raw_index

    try:
        s = raw_index.stats()
    except FileNotFoundError as exc:
        raise click.ClickException(str(exc)) from exc
    if as_json:
        click.echo(json.dumps(s, indent=2, ensure_ascii=False))
        return
    click.echo(f"Raw Assets Root : {s.get('root')}")
    click.echo(f"Indexed At      : {s.get('built_at')}")
    click.echo(f"Total Packs     : {s.get('pack_count')}  |  Total Files: {s.get('file_count')}  |  Size: {s.get('total_gb')} GB")
    click.echo("\nPacks by Category:")
    for row in s.get("packs_by_category", []):
        click.echo(f"  {row['category']:<16} {row['n']:>5} packs  ({row['gb']:>7.2f} GB)")


@raw.command("find")
@click.argument("words", nargs=-1)
@click.option("--category", "-c", default=None, help="Filter category (environment, character, animation, model, vfx, sound, texture, blueprint, addon)")
@click.option("--files", "search_files_mode", is_flag=True, help="Search individual files (FBX/uasset/wav/png) instead of packs")
@click.option("--kind", "-k", default=None, help="With --files: filter kind (archive, model, animation, uasset, audio, texture, preview, engine)")
@click.option("--ext", default=None, help="With --files: filter extension (e.g. fbx, wav, uasset)")
@click.option("--engine", default=None, help="For packs: filter engine hint (unreal, unity, godot, mixamo, iclone, fbx)")
@click.option("--limit", "-n", default=25, show_default=True, type=int)
@click.option("--json", "as_json", is_flag=True)
def raw_find_cmd(words: tuple[str, ...], category: str | None, search_files_mode: bool, kind: str | None,
                 ext: str | None, engine: str | None, limit: int, as_json: bool):
    """Search raw source packs or files by English/Chinese keywords, e.g. `gf raw find container` or `gf raw find 机器人`."""
    from factory import raw_index

    try:
        if search_files_mode or kind or ext:
            hits = raw_index.search_files(words, category=category, kind=kind, ext=ext, limit=limit)
        else:
            hits = raw_index.search_packs(words, category=category, engine=engine, limit=limit)
    except FileNotFoundError as exc:
        raise click.ClickException(str(exc)) from exc

    if as_json:
        click.echo(json.dumps(hits, indent=2, ensure_ascii=False))
        return
    if not hits:
        raise click.ClickException(f"no raw assets match {' '.join(words) or '(all)'}; try fewer words or --files")
    for h in hits:
        if "format" in h:
            prev = f"  [preview: {Path(h['preview_path']).name}]" if h.get("preview_path") else ""
            click.echo(f"[{h['category']}/{h['subcategory'] or '-'}] {h['name']} ({h['format']}, {h['engine']}, {h['size_mb']} MB){prev}\n    {h['path']}")
        else:
            click.echo(f"[{h['category']}/{h['kind']}] {h['name']} ({h['size_mb']} MB)\n    {h['path']}")
    click.echo(f"\nShowing {len(hits)} match(es).")


COMMANDS = (assets, raw)
