"""Several built games as the chapters of one: PROJECT/chapters.json and a folder per chapter, each a game project of its
own (game.json) -> PROJECT/dist: a page to choose from (kits/web/chapters) and every chapter's built game beside it.

chapters.json: {"title": "Sealbreaker 破印", "chapters": [{"dir": "one", "number": "第一章", "name": "还伞", "about": "...",
"picture": "/path/to/a/picture.png"}, ...]}. A chapter won leads on to the next (game.json "next", written here).
"reward": {"arm", "name", "note", "after": a chapter's dir}: what winning that chapter puts in the heroes' hands, in every chapter.
"""
from __future__ import annotations

import html
import json
import shutil
from collections.abc import Callable
from pathlib import Path
from typing import Any

from PIL import Image

PAGE = Path(__file__).resolve().parents[2] / "kits/web/chapters/index.html"


class ChaptersError(ValueError):
    """chapters.json is missing something or names what is not there."""


def load(project: Path) -> dict[str, Any]:
    path = project / "chapters.json"
    try:
        spec = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ChaptersError(f"{path}: {exc}") from exc
    rows = spec.get("chapters") if isinstance(spec, dict) else None
    if not isinstance(spec, dict) or not spec.get("title") or not isinstance(rows, list) or not rows:
        raise ChaptersError("chapters.json needs title and chapters")
    dirs = [r.get("dir") for r in rows]
    for i, r in enumerate(rows):
        for key in ("dir", "number", "name"):
            if not isinstance(r.get(key), str) or not r[key]:
                raise ChaptersError(f"chapters[{i}] needs {key}")
        if not r["dir"].isidentifier() or dirs.count(r["dir"]) > 1:
            raise ChaptersError(f"chapters[{i}].dir must be a plain folder name of its own")
        if not (project / r["dir"] / "game.json").is_file():
            raise ChaptersError(f"chapters[{i}]: no {r['dir']}/game.json")
        if "picture" in r and not Path(r["picture"]).is_file():
            raise ChaptersError(f"chapters[{i}].picture: no such file {r['picture']}")
    reward = spec.get("reward")
    if reward is not None and (not isinstance(reward, dict) or not all(isinstance(reward.get(k), str) and reward[k] for k in ("arm", "name", "after")) or reward["after"] not in dirs):
        raise ChaptersError("reward needs arm, name, and after: the dir of the chapter won for it")
    return spec


def link(project: Path, spec: dict[str, Any]) -> None:
    """Each chapter's game.json told its own name and the chapter after it."""
    rows = spec["chapters"]
    for r, after in zip(rows, [*rows[1:], None]):
        path = project / r["dir"] / "game.json"
        game = json.loads(path.read_text(encoding="utf-8"))
        want = {"chapter": r["dir"], **({"next": {"url": f"../{after['dir']}/", "name": f"{after['number']} · {after['name']}"}} if after else {}),
                **({"reward": spec["reward"]} if spec.get("reward") else {})}
        if {k: game.get(k) for k in ("chapter", "next", "reward") if k in game} != want:
            game = {k: v for k, v in game.items() if k not in ("next", "reward")}
            path.write_text(json.dumps({**game, **want}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def page(spec: dict[str, Any]) -> str:
    rows = [{**{k: r[k] for k in ("dir", "number", "name", "about") if k in r}, **({"picture": f"{r['dir']}.webp"} if "picture" in r else {})} for r in spec["chapters"]]
    data = json.dumps({"title": spec["title"], "chapters": rows}, ensure_ascii=False).replace("<", "\\u003c")
    return PAGE.read_text(encoding="utf-8").replace("/*CHAPTERS*/", data).replace("<title>chapters</title>", f"<title>{html.escape(spec['title'])}</title>")


def build(project: Path, build_game: Callable[[Path], dict[str, Any]]) -> dict[str, Any]:
    """Every chapter built and gathered under PROJECT/dist."""
    spec = load(project)
    link(project, spec)
    dist = project / "dist"
    made = project / ".dist_new"
    shutil.rmtree(made, ignore_errors=True)
    made.mkdir(parents=True)
    sizes = {}
    for r in spec["chapters"]:
        sizes[r["dir"]] = build_game(project / r["dir"])["size_mb"]
        shutil.copytree(project / r["dir"] / "dist", made / r["dir"], copy_function=_link_or_copy)
        if "picture" in r:
            Image.open(r["picture"]).convert("RGB").resize((1280, 720)).save(made / f"{r['dir']}.webp", quality=84)
    (made / "index.html").write_text(page(spec), encoding="utf-8")
    shutil.rmtree(dist, ignore_errors=True)
    made.rename(dist)
    return {"kind": "chapters", "chapters": sizes, "dist": str(dist)}


def _link_or_copy(src: str, dst: str) -> None:
    """A hard link where the disk allows: the chapters' files are not stored twice."""
    try:
        Path(dst).hardlink_to(src)
    except OSError:
        shutil.copy2(src, dst)
