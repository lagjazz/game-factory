"""Files out of a Unity .unitypackage (a gzip tar of GUID folders, each with `asset` and `pathname`), under their
real names. Bought packs are not trusted: a name that would land outside the output folder is refused, and links
inside the archive are never written.
"""
from __future__ import annotations

import fnmatch
import tarfile
from pathlib import Path, PurePosixPath


class UnityPackageError(ValueError):
    """The package is broken or unsafe; the message says why."""


def _member(name: str) -> list[str]:
    """A member's name split into its parts; some packs write "./<guid>/asset"."""
    return name.removeprefix("./").split("/")


def _names(tar: tarfile.TarFile) -> dict[str, str]:
    """GUID -> path inside the project, without the leading Assets/."""
    out = {}
    for m in tar.getmembers():
        parts = _member(m.name)
        if len(parts) == 2 and parts[1] == "pathname" and m.isfile():
            raw = tar.extractfile(m).read().decode("utf-8", "replace").splitlines()[0].strip()
            out[parts[0]] = raw.removeprefix("Assets/")
    return out


def listing(pkg: Path) -> list[str]:
    """Every path the package holds, folders included."""
    with tarfile.open(pkg, "r:gz") as tar:
        return sorted(_names(tar).values())


def _safe(out: Path, rel: str) -> Path:
    p = PurePosixPath(rel)
    if p.is_absolute() or ".." in p.parts or not rel:
        raise UnityPackageError(f"{rel!r} would land outside {out}")
    dst = (out / Path(*p.parts)).resolve()
    if not dst.is_relative_to(out.resolve()):
        raise UnityPackageError(f"{rel!r} would land outside {out}")
    return dst


def extract(pkg: Path, out: Path, match: list[str] | None = None) -> list[Path]:
    """Write the files whose path matches any of the shell patterns (all when none) into out. Returns what was written."""
    written = []
    out.mkdir(parents=True, exist_ok=True)
    with tarfile.open(pkg, "r:gz") as tar:
        names = _names(tar)
        for m in tar.getmembers():
            parts = _member(m.name)
            if len(parts) != 2 or parts[1] != "asset" or parts[0] not in names:
                continue
            guid = parts[0]
            rel = names[guid]
            if match and not any(fnmatch.fnmatch(rel, pat) for pat in match):
                continue
            dst = _safe(out, rel)
            if not m.isfile():  # a link or a device: never written
                continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(m) as src, open(dst, "wb") as f:
                while chunk := src.read(1 << 20):
                    f.write(chunk)
            written.append(dst)
    return written
