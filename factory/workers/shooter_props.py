"""The shooter's prop models -> assets/props: what kits/web/specs/shooter_props.json names, packed for the browser.

Each kind (barrier, car, sandbag, rubble, ...) may have several models; the view (kits/web/shooter/props.js) fits
one to each piece of cover or prop of that kind. A kind with no model, or whose model is not in the library yet,
keeps the simple shape the view draws itself, so a build never waits for a model.
"""
from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

from factory import asset_lib
from factory.config import REPO_ROOT

TABLE = REPO_ROOT / "kits/web/specs/shooter_props.json"
WORKS_TABLE = REPO_ROOT / "kits/web/specs/works_props.json"  # crates and machines of the works maps
PORT_TABLE = REPO_ROOT / "kits/web/specs/port_props.json"  # containers, cranes, the ship: only for a game with a port


def _default_pack(src: Path, dst: Path) -> None:
    from factory.workers.char_worker import _web_glb

    _web_glb(src, dst)


def pack(table: dict[str, list[str]], out: Path, pack: Callable[[Path, Path], None] | None = _default_pack, root: Path | None = None) -> dict[str, Any]:
    """Pack every model of the table that exists into out as <kind>_<i>.glb; write out/props.json."""
    out.mkdir(parents=True, exist_ok=True)
    props: dict[str, list[str]] = {}
    missing: list[str] = []
    for kind, refs in table.items():
        for ref in refs:
            src = asset_lib.resolve(ref, root=root)
            if not src.is_file():
                missing.append(ref)
                continue
            name = f"{kind}_{len(props.get(kind, []))}.glb"
            dst, stamp = out / name, out / f"{name}.from"
            want = f"{src.resolve()} {src.stat().st_mtime_ns}"
            if not dst.exists() or not stamp.exists() or stamp.read_text(encoding="utf-8") != want:
                pack(src, dst)
                stamp.write_text(want, encoding="utf-8")
            props.setdefault(kind, []).append(name)
    (out / "props.json").write_text(json.dumps(props, indent=1), encoding="utf-8")
    return {"props": props, "missing": missing}


def pack_kit(out: Path, port: bool = False, works: bool = False) -> dict[str, Any]:
    table = json.loads(TABLE.read_text(encoding="utf-8"))
    if port:
        table |= json.loads(PORT_TABLE.read_text(encoding="utf-8"))
    if works:
        table |= json.loads(WORKS_TABLE.read_text(encoding="utf-8"))
    return pack(table, out)
