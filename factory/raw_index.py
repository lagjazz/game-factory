"""Searchable SQLite index of raw downloaded asset packs & files (default: /mnt/mybook/Assets).

Unlike `factory.asset_lib` (which tracks converted, game-ready GLB/WAV assets in `asset-library/ready/`),
this module indexes the raw source repository so `gf raw find` can locate Unreal packs, Unity packages,
FBX animations, characters, environments, VFX, textures, and sounds in milliseconds before extracting/converting.
"""
from __future__ import annotations

import json
import os
import re
import sqlite3
import time
from collections import Counter
from pathlib import Path
from typing import Any

from factory.config import PATHS

ARCHIVE_EXTS = {".rar", ".zip", ".7z", ".unitypackage", ".tar", ".gz"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".tga", ".bmp", ".exr", ".hdr", ".tif", ".tiff"}
MODEL_EXTS = {".fbx", ".glb", ".gltf", ".obj", ".blend", ".max", ".dae", ".usd", ".usdc", ".usda", ".stl"}
ANIM_EXTS = {".imotion", ".bvh", ".rlmotion"}
AUDIO_EXTS = {".wav", ".ogg", ".mp3", ".flac", ".aif", ".aiff"}
ENGINE_EXTS = {".uasset", ".umap", ".uproject", ".gdshader", ".tscn", ".tres", ".gd", ".prefab", ".mat"}
VIDEO_EXTS = {".mp4", ".mov", ".webm", ".gif", ".avi"}

CATEGORY_ALIASES = {
    "enviroment": "environment",
    "env": "environment",
    "envs": "environment",
    "chars": "character",
    "char": "character",
    "anims": "animation",
    "anim": "animation",
    "models": "model",
    "sounds": "sound",
    "sfx": "sound",
    "audio": "sound",
    "textures": "texture",
    "tex": "texture",
    "blueprints": "blueprint",
    "bp": "blueprint",
    "addons": "addon",
}


def normalize_category(cat: str) -> str:
    c = (cat or "").strip().lower()
    return CATEGORY_ALIASES.get(c, c)


def _tokenize(text: str) -> str:
    """Split CamelCase, underscores, hyphens, and punctuation while keeping Chinese text searchable."""
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", text)
    s = re.sub(r"[_\-./\\()\[\]{},:+]+", " ", s)
    return " ".join(s.lower().split())


def _classify_ext(ext: str, rel_parts: tuple[str, ...]) -> str:
    if ext in ARCHIVE_EXTS:
        return "archive"
    if ext in ANIM_EXTS:
        return "animation"
    if ext in MODEL_EXTS:
        # FBX under animation/ is an animation clip; elsewhere a 3D model
        if rel_parts and normalize_category(rel_parts[0]) == "animation":
            return "animation"
        return "model"
    if ext in AUDIO_EXTS:
        return "audio"
    if ext in IMAGE_EXTS:
        return "preview" if ext in (".png", ".jpg", ".jpeg", ".webp") else "texture"
    if ext in ENGINE_EXTS:
        return "uasset" if ext in (".uasset", ".umap") else "engine"
    if ext in VIDEO_EXTS:
        return "video"
    return "other"


def _engine_hint(rel_str: str, exts: set[str]) -> str:
    low = rel_str.lower()
    if ".unitypackage" in exts or "unity" in low:
        return "unity"
    if ".gdshader" in exts or ".tscn" in exts or "godot" in low:
        return "godot"
    if ".imotion" in exts or "iclone" in low:
        return "iclone"
    if "mixamo" in low:
        return "mixamo"
    if ".uasset" in exts or ".umap" in exts or "unreal" in low or "ue4" in low or "ue5" in low or "brushify" in low or "niagara" in low:
        return "unreal"
    if ".fbx" in exts or ".obj" in exts or ".glb" in exts:
        return "fbx"
    return "generic"


def _init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        PRAGMA journal_mode=WAL;
        DROP TABLE IF EXISTS packs;
        DROP TABLE IF EXISTS files;
        DROP TABLE IF EXISTS meta;

        CREATE TABLE meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE packs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            subcategory TEXT NOT NULL,
            format TEXT NOT NULL,
            engine TEXT NOT NULL,
            path TEXT NOT NULL UNIQUE,
            size_bytes INTEGER NOT NULL,
            file_count INTEGER NOT NULL,
            preview_path TEXT NOT NULL,
            search_text TEXT NOT NULL
        );

        CREATE TABLE files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            stem TEXT NOT NULL,
            ext TEXT NOT NULL,
            kind TEXT NOT NULL,
            category TEXT NOT NULL,
            subcategory TEXT NOT NULL,
            pack_name TEXT NOT NULL,
            path TEXT NOT NULL UNIQUE,
            size_bytes INTEGER NOT NULL,
            mtime REAL NOT NULL,
            preview_path TEXT NOT NULL,
            search_text TEXT NOT NULL
        );

        CREATE INDEX idx_packs_cat ON packs(category);
        CREATE INDEX idx_packs_fmt ON packs(format);
        CREATE INDEX idx_files_cat ON files(category);
        CREATE INDEX idx_files_kind ON files(kind);
        CREATE INDEX idx_files_ext ON files(ext);
        """
    )


def build_index(
    root: Path | None = None,
    db_path: Path | None = None,
    summary_path: Path | None = None,
) -> dict[str, Any]:
    """Scan `root` (default /mnt/mybook/Assets) and build the SQLite index + JSON summary."""
    t0 = time.monotonic()
    root = (root or PATHS.raw_assets_root).resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"Raw assets root does not exist: {root}")
    db_path = db_path or PATHS.raw_assets_index
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if summary_path is None:
        summary_path = db_path.with_name("raw_assets_summary.json")

    file_rows: list[tuple[Any, ...]] = []
    pack_rows: list[tuple[Any, ...]] = []

    # Track unpacked folders (depth 2..3) that hold real asset files (not just archives)
    folder_stats: dict[Path, dict[str, Any]] = {}
    cat_counts: Counter[str] = Counter()
    kind_counts: Counter[str] = Counter()
    total_bytes = 0

    for dirpath, _dirnames, filenames in os.walk(root):
        dp = Path(dirpath)
        rel_dir = dp.relative_to(root)
        parts = rel_dir.parts
        category = normalize_category(parts[0]) if len(parts) >= 1 else "root"
        subcategory = parts[1] if len(parts) >= 2 else ""

        # Map stem -> preview image path within the same folder so archives link to their thumbnails
        previews: dict[str, str] = {}
        for fn in filenames:
            ext = Path(fn).suffix.lower()
            if ext in (".png", ".jpg", ".jpeg", ".webp"):
                previews[Path(fn).stem.lower()] = str(dp / fn)

        for fn in filenames:
            fp = dp / fn
            ext = fp.suffix.lower()
            stem = fp.stem
            try:
                st = fp.stat()
                sz = st.st_size
                mt = st.st_mtime
            except OSError:
                sz = 0
                mt = 0.0
            total_bytes += sz
            kind = _classify_ext(ext, parts)
            cat_counts[category] += 1
            kind_counts[kind] += 1
            preview = previews.get(stem.lower(), "")
            rel_file = str(fp.relative_to(root))
            pack_name = stem if ext in ARCHIVE_EXTS else (parts[1] if len(parts) >= 2 else parts[0] if parts else "")
            search_text = _tokenize(f"{category} {subcategory} {rel_file} {kind} {ext}")

            file_rows.append((
                fn, stem, ext, kind, category, subcategory, pack_name,
                str(fp), sz, mt, preview, search_text,
            ))

            if ext in ARCHIVE_EXTS:
                eng = _engine_hint(rel_file, {ext})
                p_search = _tokenize(f"{category} {subcategory} {stem} {eng} {ext} {rel_file}")
                pack_rows.append((
                    stem, category, subcategory, ext.lstrip("."), eng,
                    str(fp), sz, 1, preview, p_search,
                ))
            elif len(parts) >= 2 and kind in ("model", "animation", "uasset", "audio", "texture", "engine"):
                # Roll up unpacked asset packs at depth 2 (e.g. animation/GhostSamurai_Bundle)
                pack_dir = root / parts[0] / parts[1]
                st_entry = folder_stats.setdefault(pack_dir, {
                    "category": category,
                    "subcategory": parts[1],
                    "size_bytes": 0,
                    "file_count": 0,
                    "exts": set(),
                    "preview": "",
                })
                st_entry["size_bytes"] += sz
                st_entry["file_count"] += 1
                st_entry["exts"].add(ext)
                if not st_entry["preview"] and preview:
                    st_entry["preview"] = preview

    for pack_dir, info in sorted(folder_stats.items()):
        # Only register folder as a pack if it has unpacked assets (not solely archives)
        if info["file_count"] < 1:
            continue
        rel_p = str(pack_dir.relative_to(root))
        eng = _engine_hint(rel_p, info["exts"])
        name = pack_dir.name
        p_search = _tokenize(f"{info['category']} {name} {eng} {' '.join(sorted(info['exts']))} {rel_p}")
        pack_rows.append((
            name, info["category"], info["subcategory"], "folder", eng,
            str(pack_dir), info["size_bytes"], info["file_count"], info["preview"], p_search,
        ))

    tmp_db = db_path.with_suffix(".sqlite.tmp")
    if tmp_db.exists():
        tmp_db.unlink()
    conn = sqlite3.connect(str(tmp_db))
    try:
        _init_db(conn)
        conn.executemany(
            "INSERT OR REPLACE INTO packs(name,category,subcategory,format,engine,path,size_bytes,file_count,preview_path,search_text) VALUES (?,?,?,?,?,?,?,?,?,?)",
            pack_rows,
        )
        conn.executemany(
            "INSERT OR REPLACE INTO files(name,stem,ext,kind,category,subcategory,pack_name,path,size_bytes,mtime,preview_path,search_text) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            file_rows,
        )
        built_at = time.strftime("%Y-%m-%dT%H:%M:%S")
        meta = {
            "root": str(root),
            "built_at": built_at,
            "pack_count": len(pack_rows),
            "file_count": len(file_rows),
            "total_gb": round(total_bytes / (1024 ** 3), 2),
            "categories": dict(cat_counts.most_common()),
            "kinds": dict(kind_counts.most_common()),
        }
        conn.executemany("INSERT INTO meta(key,value) VALUES (?,?)", [(k, json.dumps(v, ensure_ascii=False)) for k, v in meta.items()])
        conn.commit()
    finally:
        conn.close()

    os.replace(tmp_db, db_path)
    meta["db_path"] = str(db_path)
    meta["elapsed_s"] = round(time.monotonic() - t0, 2)
    summary_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return meta


def _connect(db_path: Path | None = None) -> sqlite3.Connection:
    p = db_path or PATHS.raw_assets_index
    if not p.is_file():
        raise FileNotFoundError(f"Raw assets index not built yet ({p}). Run: gf raw index")
    conn = sqlite3.connect(str(p))
    conn.row_factory = sqlite3.Row
    return conn


def stats(db_path: Path | None = None) -> dict[str, Any]:
    conn = _connect(db_path)
    try:
        rows = conn.execute("SELECT key, value FROM meta").fetchall()
        out = {r["key"]: json.loads(r["value"]) for r in rows}
        pack_cats = conn.execute("SELECT category, COUNT(*) AS n, ROUND(SUM(size_bytes)/1073741824.0, 2) AS gb FROM packs GROUP BY category ORDER BY n DESC").fetchall()
        out["packs_by_category"] = [dict(r) for r in pack_cats]
        return out
    finally:
        conn.close()


def search_packs(
    words: list[str] | tuple[str, ...],
    *,
    category: str | None = None,
    fmt: str | None = None,
    engine: str | None = None,
    limit: int = 30,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Search indexed packs (archives + unpacked pack folders). Matches every word (English or Chinese)."""
    conn = _connect(db_path)
    try:
        where = ["1=1"]
        params: list[Any] = []
        if category:
            where.append("category = ?")
            params.append(normalize_category(category))
        if fmt:
            where.append("format = ?")
            params.append(fmt.lower().lstrip("."))
        if engine:
            where.append("engine = ?")
            params.append(engine.lower())
        for w in words:
            tok = w.strip().lower()
            if not tok:
                continue
            where.append("(search_text LIKE ? OR LOWER(name) LIKE ? OR LOWER(path) LIKE ?)")
            like = f"%{tok}%"
            params.extend([like, like, like])
        sql = f"""
            SELECT name, category, subcategory, format, engine, path, size_bytes, file_count, preview_path
            FROM packs
            WHERE {' AND '.join(where)}
            ORDER BY CASE WHEN preview_path != '' THEN 0 ELSE 1 END, size_bytes DESC
            LIMIT ?
        """
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()
        return [
            {
                **dict(r),
                "size_mb": round(r["size_bytes"] / (1024 * 1024), 1),
            }
            for r in rows
        ]
    finally:
        conn.close()


def search_files(
    words: list[str] | tuple[str, ...],
    *,
    category: str | None = None,
    kind: str | None = None,
    ext: str | None = None,
    limit: int = 40,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Search individual files (FBX clips, uassets, textures, audio, previews) in the raw index."""
    conn = _connect(db_path)
    try:
        where = ["1=1"]
        params: list[Any] = []
        if category:
            where.append("category = ?")
            params.append(normalize_category(category))
        if kind:
            where.append("kind = ?")
            params.append(kind.lower())
        if ext:
            e = ext.lower()
            if not e.startswith("."):
                e = "." + e
            where.append("ext = ?")
            params.append(e)
        for w in words:
            tok = w.strip().lower()
            if not tok:
                continue
            where.append("(search_text LIKE ? OR LOWER(name) LIKE ? OR LOWER(path) LIKE ?)")
            like = f"%{tok}%"
            params.extend([like, like, like])
        sql = f"""
            SELECT name, ext, kind, category, subcategory, pack_name, path, size_bytes, preview_path
            FROM files
            WHERE {' AND '.join(where)}
            ORDER BY size_bytes DESC
            LIMIT ?
        """
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()
        return [
            {
                **dict(r),
                "size_mb": round(r["size_bytes"] / (1024 * 1024), 2),
            }
            for r in rows
        ]
    finally:
        conn.close()
