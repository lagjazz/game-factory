import io
import tarfile

import pytest

from factory.workers.unitypackage import UnityPackageError, extract, listing


def _pack(tmp_path, entries, lead=""):
    """entries: {guid: (pathname, bytes or None for a folder)}; lead: "./" as some packs write their names"""
    pkg = tmp_path / "p.unitypackage"
    with tarfile.open(pkg, "w:gz") as tar:
        for guid, (path, data) in entries.items():
            for name, body in (("pathname", path.encode() + b"\n00"), ("asset", data)):
                if body is None:
                    continue
                info = tarfile.TarInfo(f"{lead}{guid}/{name}")
                info.size = len(body)
                tar.addfile(info, io.BytesIO(body))
    return pkg


def test_files_come_out_under_their_real_names(tmp_path):
    pkg = _pack(tmp_path, {"a1": ("Assets/Guns/Rifle_1/Models/Rifle_1.FBX", b"fbx"), "b2": ("Assets/Guns/Rifle_1/Textures/R.png", b"png"), "c3": ("Assets/Guns", None)})
    out = tmp_path / "out"
    got = extract(pkg, out)
    assert (out / "Guns/Rifle_1/Models/Rifle_1.FBX").read_bytes() == b"fbx"
    assert (out / "Guns/Rifle_1/Textures/R.png").read_bytes() == b"png"
    assert len(got) == 2
    assert sorted(listing(pkg)) == ["Guns", "Guns/Rifle_1/Models/Rifle_1.FBX", "Guns/Rifle_1/Textures/R.png"]


def test_only_what_matches(tmp_path):
    pkg = _pack(tmp_path, {"a1": ("Assets/Guns/Rifle_1/Models/Rifle_1.FBX", b"x"), "b2": ("Assets/Guns/Pistol_1/Models/Pistol_1.FBX", b"y")})
    got = extract(pkg, tmp_path / "out", ["*Rifle_1*"])
    assert [p.name for p in got] == ["Rifle_1.FBX"]


@pytest.mark.parametrize("bad", ["Assets/../../evil.txt", "/etc/evil", "Assets/a/../../../evil"])
def test_a_path_out_of_the_folder_is_refused(tmp_path, bad):
    pkg = _pack(tmp_path, {"a1": (bad, b"x")})
    with pytest.raises(UnityPackageError, match="outside"):
        extract(pkg, tmp_path / "out")
    assert not (tmp_path / "evil.txt").exists()


def test_a_link_inside_is_never_followed(tmp_path):
    pkg = tmp_path / "p.unitypackage"
    with tarfile.open(pkg, "w:gz") as tar:
        info = tarfile.TarInfo("a1/pathname")
        info.size = 12
        tar.addfile(info, io.BytesIO(b"Assets/x.txt"))
        link = tarfile.TarInfo("a1/asset")
        link.type = tarfile.SYMTYPE
        link.linkname = "/etc/passwd"
        tar.addfile(link)
    assert extract(pkg, tmp_path / "out") == []


def test_names_written_with_a_leading_dot_slash_are_read(tmp_path):
    pkg = _pack(tmp_path, {"a1": ("Assets/Tanks/Tank.fbx", b"fbx")}, lead="./")
    assert listing(pkg) == ["Tanks/Tank.fbx"]
    assert (tmp_path / "out/Tanks/Tank.fbx").exists() if extract(pkg, tmp_path / "out") else False
