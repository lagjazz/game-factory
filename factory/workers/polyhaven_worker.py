"""Download CC0 photo-scanned textures, models and HDRIs from Poly Haven (no account needed)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse

import httpx

from factory.config import PATHS

API = "https://api.polyhaven.com"
DOWNLOAD_HOST = "dl.polyhaven.org"
# Deliberately generic: never identify the user or the project to a third party.
_HEADERS = {"User-Agent": "asset-fetch/1.0"}
KINDS = ("textures", "models", "hdris")
MAX_FILE_BYTES = 1 << 30


def library_dir() -> Path:
    return PATHS.apps_root / "asset-library/polyhaven"


def _get(path: str) -> dict:
    r = httpx.get(f"{API}{path}", headers=_HEADERS, timeout=60)
    r.raise_for_status()
    return r.json()


def search(kind: str, *words: str) -> list[dict]:
    """Every word must appear in the id, name, tags or categories."""
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {KINDS}")
    hits = []
    for aid, meta in _get(f"/assets?t={kind}").items():
        hay = " ".join([aid, meta.get("name", ""), *meta.get("tags", []), *meta.get("categories", [])]).lower()
        if all(w.lower() in hay for w in words):
            hits.append({"id": aid, "name": meta.get("name"), "downloads": meta.get("download_count", 0)})
    return sorted(hits, key=lambda h: -h["downloads"])


def _files(asset_id: str, kinds: tuple[str, ...] = KINDS) -> dict:
    """File list of one asset; a wrong id gets suggestions instead of a bare 404."""
    if not asset_id.replace("_", "").replace("-", "").isalnum():
        raise ValueError(f"bad asset id: {asset_id!r}")
    try:
        return _get(f"/files/{asset_id}")
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code != 404:
            raise
    raise ValueError(f"Poly Haven has nothing called {asset_id!r}; similar {kinds[0]}: {', '.join(similar(asset_id, kinds)) or 'none'}")


def similar(asset_id: str, kinds: tuple[str, ...]) -> list[str]:
    """Ids sharing the most words with a wrong one."""
    words = [w for w in asset_id.lower().split("_") if len(w) > 2 and not w.isdigit()]
    score: dict[str, int] = {}
    for kind in kinds:
        for w in words:
            for hit in search(kind, w):
                score[hit["id"]] = score.get(hit["id"], 0) + (3 if w in hit["id"].lower() else 1)
    return sorted(score, key=lambda i: -score[i])[:8]


def safe_target(root: Path, rel: str) -> Path:
    """Remote file names are untrusted: refuse anything that could land outside root."""
    p = PurePosixPath(rel)
    if p.is_absolute() or ".." in p.parts or "\\" in rel or not p.parts:
        raise ValueError(f"unsafe path from server: {rel!r}")
    target = (root / Path(*p.parts)).resolve()
    if not target.is_relative_to(root.resolve()):
        raise ValueError(f"unsafe path from server: {rel!r}")
    return target


def _fetch(url: str, dst: Path, md5: str | None) -> None:
    u = urlparse(url)
    if u.scheme != "https" or u.hostname != DOWNLOAD_HOST:
        raise ValueError(f"unexpected download host: {url}")
    if dst.exists() and (md5 is None or hashlib.md5(dst.read_bytes()).hexdigest() == md5):
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    part = dst.with_name(dst.name + ".part")
    digest, total = hashlib.md5(), 0
    with httpx.stream("GET", url, headers=_HEADERS, timeout=300) as r, open(part, "wb") as fp:
        r.raise_for_status()
        for chunk in r.iter_bytes(1 << 20):
            total += len(chunk)
            if total > MAX_FILE_BYTES:
                part.unlink()
                raise ValueError(f"{url} exceeds {MAX_FILE_BYTES} bytes")
            digest.update(chunk)
            fp.write(chunk)
    # glTF manifests are rewritten per-resolution upstream, so only a present hash can be enforced.
    if md5 and digest.hexdigest() != md5:
        part.unlink()
        raise ValueError(f"checksum mismatch for {url}")
    part.replace(dst)


def download(asset_id: str, resolution: str = "2k", root: Path | None = None) -> dict:
    """Fetch one asset. Models/textures arrive as glTF + maps; HDRIs as .hdr."""
    files = _files(asset_id, ("models", "hdris"))
    out = (root or library_dir()) / f"{asset_id}_{resolution}"
    if "hdri" in files:
        entry = files["hdri"][resolution]["hdr"]
        main = safe_target(out, PurePosixPath(urlparse(entry["url"]).path).name)
        _fetch(entry["url"], main, entry.get("md5"))
    else:
        if resolution not in files.get("gltf", {}):
            raise ValueError(f"{asset_id} has no glTF at {resolution}; available: {list(files.get('gltf', {}))}")
        entry = files["gltf"][resolution]["gltf"]
        main = safe_target(out, PurePosixPath(urlparse(entry["url"]).path).name)
        _fetch(entry["url"], main, None)
        for rel, inc in entry.get("include", {}).items():
            _fetch(inc["url"], safe_target(out, rel), inc.get("md5"))
    info = {"id": asset_id, "resolution": resolution, "license": "CC0-1.0", "source": f"https://polyhaven.com/a/{asset_id}", "file": str(main)}
    (out / "SOURCE.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    return info


# Poly Haven map name -> our short name. nor_dx because Unreal uses DirectX normals; arm = AO/Rough/Metal packed.
TEXTURE_MAPS = {"Diffuse": "diff", "nor_dx": "nor", "arm": "arm", "Displacement": "disp"}


def download_texture_set(asset_id: str, resolution: str = "2k", root: Path | None = None) -> dict:
    """Fetch one tiling surface as plain JPGs ready for Unreal. Returns {"maps": {diff, nor, arm, disp}, "size_m"}."""
    files = _files(asset_id, ("textures",))
    out = (root or library_dir()) / f"{asset_id}_{resolution}_maps"
    maps: dict[str, str] = {}
    for remote, short in TEXTURE_MAPS.items():
        entry = files.get(remote, {}).get(resolution, {}).get("jpg")
        if entry is None:
            if short in ("diff", "nor", "arm"):
                raise ValueError(f"{asset_id} has no {remote} at {resolution}")
            continue
        dst = out / f"T_{asset_id}_{short}.jpg"
        _fetch(entry["url"], dst, entry.get("md5"))
        maps[short] = str(dst)
    meta = _get(f"/info/{asset_id}")
    # dimensions are millimetres of real surface covered by one tile
    size_m = round(max(meta.get("dimensions", [2000])) / 1000.0, 2)
    info = {"id": asset_id, "license": "CC0-1.0", "source": f"https://polyhaven.com/a/{asset_id}", "size_m": size_m, "maps": maps}
    (out / "SOURCE.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    return info
