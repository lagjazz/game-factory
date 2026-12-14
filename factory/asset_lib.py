"""The ready-to-use asset library: finished, game-ready models and sounds every game can share.

It lives in <asset-library>/ready (never in git: much of it is bought). Each asset has a card in catalog.json
saying what it is, where it came from and what its licence allows. Specs point at it with "lib:<kind folder>/<file>",
for example "lib:guns/shotgun_1.glb", so a game keeps working when the library moves (GF_ASSET_LIBRARY).
"""

from __future__ import annotations

import json
import re
import shutil
import time
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

from factory.config import PATHS

PREFIX = "lib:"
CATALOG = "catalog.json"
KINDS = {"char": "chars", "gun": "guns", "weapon": "weapons", "prop": "props", "vehicle": "vehicles",
         "building": "buildings", "sound": "sounds", "texture": "textures", "effect": "effects",
         "anim": "anims"}
LICENSES = {
    "bought": "a bought pack: personal use; never commit, upload or publish the files",
    "cc0": "public domain: anything goes",
    "royalty-free": "recorded sounds (Sonniss): games may use them, no credit needed",
    "ai-made": "made with generative AI: a published game must declare it as each store requires",
    "mixamo": "Adobe Mixamo: free in games, not as raw files",
    "own": "made here by code or by hand",
}
_NAME = re.compile(r"^[a-z0-9][a-z0-9_]{0,63}$")


class AssetLibError(ValueError):
    """Bad input for the library; the message says what to change."""


Describe = Callable[[Path, Path], dict[str, Any]]


def ready_dir() -> Path:
    return PATHS.asset_library / "ready"


def resolve(ref: str, base: Path | None = None, root: Path | None = None) -> Path:
    """lib:<path> -> the file in the library; an absolute path as it is; a relative one against base."""
    if not ref.startswith(PREFIX):
        p = Path(ref)
        return p if p.is_absolute() or base is None else base / p
    rel = ref[len(PREFIX):]
    p = Path(rel)
    if not rel or p.is_absolute() or ".." in p.parts:
        raise AssetLibError(f"{ref!r}: write lib:<kind folder>/<file>, e.g. lib:guns/shotgun_1.glb")
    return (root or ready_dir()) / p


def expand(value: Any, base: Path | None = None, root: Path | None = None) -> Any:
    """A copy of value (a spec) with every lib: string turned into an absolute path."""
    if isinstance(value, dict):
        return {k: expand(v, base, root) for k, v in value.items()}
    if isinstance(value, list):
        return [expand(v, base, root) for v in value]
    if isinstance(value, str) and value.startswith(PREFIX):
        return str(resolve(value, base, root))
    return value


def catalog(root: Path | None = None) -> dict[str, dict[str, Any]]:
    path = (root or ready_dir()) / CATALOG
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))["assets"]


def _save(cards: dict[str, dict[str, Any]], root: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    tmp = root / f"{CATALOG}.tmp"
    tmp.write_text(json.dumps({"version": 1, "licenses": LICENSES, "assets": dict(sorted(cards.items()))}, indent=1,
                              ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(root / CATALOG)


def _check_input(src: Path, kind: str, name: str, licenses: list[str], source: str) -> None:
    if kind not in KINDS:
        raise AssetLibError(f"kind {kind!r}: one of {', '.join(KINDS)}")
    if not _NAME.match(name):
        raise AssetLibError(f"name {name!r}: lower-case letters, digits and _ (e.g. assault_rifle_14)")
    bad = [x for x in licenses if x not in LICENSES]
    if bad or not licenses:
        raise AssetLibError(f"license {bad or licenses}: one or more of {', '.join(LICENSES)}")
    if not source.strip():
        raise AssetLibError("source: say where it came from (pack name, website or the gf command that made it)")
    if not src.exists():
        raise AssetLibError(f"no such file or folder: {src}")


def add(src: Path, kind: str, name: str, *, license: str | list[str], source: str, tags: Iterable[str] = (),
        note: str = "", root: Path | None = None, force: bool = False, no_ai: bool = False,
        extra: dict[str, Any] | None = None, describe: Describe | None = None) -> dict[str, Any]:
    """Copy a finished file (or a folder of sounds) into the library and write its card. Returns the card."""
    root = root or ready_dir()
    licenses = [license] if isinstance(license, str) else list(license)
    _check_input(src, kind, name, licenses, source)
    cards = catalog(root)
    if name in cards and not force:
        raise AssetLibError(f"{name!r} is already in the library ({cards[name]['ref']}); pick another name or pass --force")
    folder = root / KINDS[kind]
    folder.mkdir(parents=True, exist_ok=True)
    dst = folder / (name if src.is_dir() else f"{name}{src.suffix.lower()}")
    if name in cards:
        old = root / cards[name]["path"]
        if old.is_dir():
            shutil.rmtree(old)
        else:
            old.unlink(missing_ok=True)
    if src.is_dir():
        shutil.copytree(src, dst)
        files = [p for p in dst.rglob("*") if p.is_file()]
    else:
        shutil.copy2(src, dst)
        files = [dst]
    rel = dst.relative_to(root).as_posix()
    card: dict[str, Any] = {
        "name": name, "kind": kind, "path": rel, "ref": f"{PREFIX}{rel}", "license": licenses, "source": source,
        "tags": list(tags), "note": note, "bytes": sum(p.stat().st_size for p in files), "added": time.strftime("%Y-%m-%d"),
        **({"files": len(files)} if src.is_dir() else {}), **({"no_ai": True} if no_ai else {}), **(extra or {}),
    }
    if describe is not None and dst.suffix in (".glb", ".gltf", ".fbx"):
        preview = root / "previews" / f"{name}.png"
        preview.parent.mkdir(parents=True, exist_ok=True)
        facts = describe(dst, preview)
        card = {**card, **{k: facts[k] for k in ("triangles", "size_m") if k in facts}}
        if preview.exists():
            card = {**card, "preview": preview.relative_to(root).as_posix()}
    _save({**cards, name: card}, root)
    return card


def search(words: Iterable[str], kind: str | None = None, root: Path | None = None) -> list[dict[str, Any]]:
    """Cards that contain every word (in the name, kind, tags, note or source), best first."""
    want = [w.lower() for w in words]
    hits = []
    for card in catalog(root).values():
        if kind and card["kind"] != kind:
            continue
        name_tags = " ".join([card["name"], card["kind"], *card.get("tags", [])]).lower()
        text = " ".join([name_tags, card.get("note", ""), card.get("source", "")]).lower()
        if all(w in text for w in want):
            hits.append((-sum(w in name_tags for w in want), card["name"], card))
    return [c for *_, c in sorted(hits, key=lambda h: h[:2])]


def check(root: Path | None = None) -> list[str]:
    """Problems: a card whose file is gone, a file with no card, an unknown licence."""
    root = root or ready_dir()
    cards = catalog(root)
    problems = [f"{n}: file missing ({c['path']})" for n, c in cards.items() if not (root / c["path"]).exists()]
    problems += [f"{n}: unknown license {c['license']}" for n, c in cards.items() if any(x not in LICENSES for x in c["license"])]
    carded = {c["path"] for c in cards.values()}
    for folder in KINDS.values():
        for p in sorted((root / folder).glob("*")) if (root / folder).is_dir() else []:
            if p.relative_to(root).as_posix() not in carded:
                problems.append(f"{p.relative_to(root)}: no card (add it with gf assets add)")
    return problems
