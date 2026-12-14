"""The ready-to-use asset library: lib: references, cards, search and the check."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from factory import asset_lib
from factory.asset_lib import AssetLibError


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return tmp_path / "ready"


def _gun(tmp_path: Path, name: str = "g.glb") -> Path:
    f = tmp_path / "src" / name
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(b"glTF-gun")
    return f


def test_lib_references_point_into_the_library_and_cannot_leave_it(root, tmp_path):
    assert asset_lib.resolve("lib:guns/ar.glb", root=root) == root / "guns/ar.glb"
    assert asset_lib.resolve("/abs/x.glb", root=root) == Path("/abs/x.glb")
    assert asset_lib.resolve("rel/x.glb", base=tmp_path, root=root) == tmp_path / "rel/x.glb"
    for bad in ("lib:../secret", "lib:/etc/passwd", "lib:", "lib:guns/../../x"):
        with pytest.raises(AssetLibError):
            asset_lib.resolve(bad, root=root)


def test_expand_turns_every_lib_reference_into_a_path_without_touching_the_original(root):
    spec = {"model": "lib:chars/a.glb", "weapon": {"model": "lib:guns/b.glb", "length": 0.9}, "clips": ["x.fbx"], "n": 3}
    out = asset_lib.expand(spec, root=root)
    assert out["model"] == str(root / "chars/a.glb")
    assert out["weapon"] == {"model": str(root / "guns/b.glb"), "length": 0.9}
    assert out["clips"] == ["x.fbx"] and out["n"] == 3
    assert spec["model"] == "lib:chars/a.glb"  # unchanged


def test_add_copies_the_file_and_writes_a_card(root, tmp_path):
    card = asset_lib.add(_gun(tmp_path), "gun", "assault_rifle_1", license="bought", source="PBR Weapons Pack",
                         tags=["rifle", "modern"], note="0.9 m", root=root, extra={"length_m": 0.9})
    assert (root / "guns/assault_rifle_1.glb").read_bytes() == b"glTF-gun"
    assert card["ref"] == "lib:guns/assault_rifle_1.glb"
    saved = json.loads((root / "catalog.json").read_text())["assets"]["assault_rifle_1"]
    assert saved["license"] == ["bought"] and saved["kind"] == "gun" and saved["length_m"] == 0.9
    assert saved["tags"] == ["rifle", "modern"] and saved["bytes"] == len(b"glTF-gun")


def test_add_refuses_bad_input_and_does_not_overwrite_by_accident(root, tmp_path):
    gun = _gun(tmp_path)
    asset_lib.add(gun, "gun", "ar", license="bought", source="pack", root=root)
    with pytest.raises(AssetLibError, match="already"):
        asset_lib.add(gun, "gun", "ar", license="bought", source="pack", root=root)
    asset_lib.add(gun, "gun", "ar", license="cc0", source="pack", root=root, force=True)
    assert asset_lib.catalog(root)["ar"]["license"] == ["cc0"]
    for kwargs, msg in (({"kind": "spaceship"}, "kind"), ({"name": "Bad Name"}, "name"), ({"license": "stolen"}, "license"),
                        ({"source": ""}, "source")):
        args = {"kind": "gun", "name": "x", "license": "bought", "source": "pack", **kwargs}
        with pytest.raises(AssetLibError, match=msg):
            asset_lib.add(gun, args["kind"], args["name"], license=args["license"], source=args["source"], root=root)
    with pytest.raises(AssetLibError, match="no such"):
        asset_lib.add(tmp_path / "nope.glb", "gun", "y", license="bought", source="pack", root=root)


def test_a_folder_of_sounds_goes_in_whole(root, tmp_path):
    src = tmp_path / "sfx"
    src.mkdir()
    (src / "boom_01.wav").write_bytes(b"RIFF")
    (src / "boom_02.wav").write_bytes(b"RIFF")
    card = asset_lib.add(src, "sound", "combat", license=["royalty-free", "ai-made"], source="Sonniss + MOSS", root=root, no_ai=True)
    assert sorted(p.name for p in (root / "sounds/combat").iterdir()) == ["boom_01.wav", "boom_02.wav"]
    assert card["ref"] == "lib:sounds/combat" and card["no_ai"] is True and card["files"] == 2


def test_search_finds_by_words_and_kind(root, tmp_path):
    gun = _gun(tmp_path)
    asset_lib.add(gun, "gun", "shotgun_1", license="bought", source="PBR Weapons Pack", tags=["shotgun"], root=root)
    asset_lib.add(gun, "gun", "sniper_rifle_1", license="bought", source="PBR Weapons Pack", tags=["sniper", "rifle"], root=root)
    asset_lib.add(gun, "char", "trooper", license="bought", source="Sci-Fi Heroes", tags=["soldier", "masked"], root=root)
    assert [c["name"] for c in asset_lib.search(["rifle"], root=root)] == ["sniper_rifle_1"]
    assert [c["name"] for c in asset_lib.search(["masked", "soldier"], root=root)] == ["trooper"]
    assert {c["name"] for c in asset_lib.search([], kind="gun", root=root)} == {"shotgun_1", "sniper_rifle_1"}
    assert asset_lib.search(["dragon"], root=root) == []


def test_check_reports_missing_files_and_files_without_a_card(root, tmp_path):
    asset_lib.add(_gun(tmp_path), "gun", "ar", license="bought", source="pack", root=root)
    assert asset_lib.check(root) == []
    (root / "guns/ar.glb").unlink()
    (root / "guns/stray.glb").write_bytes(b"x")
    problems = asset_lib.check(root)
    assert any("ar" in p and "missing" in p for p in problems)
    assert any("stray.glb" in p and "no card" in p for p in problems)


def test_previews_and_sizes_come_from_the_describer(root, tmp_path):
    def describe(model: Path, out: Path) -> dict:
        out.write_bytes(b"png")
        return {"triangles": 1234, "size_m": [0.1, 0.2, 0.9]}

    card = asset_lib.add(_gun(tmp_path), "gun", "ar", license="bought", source="pack", root=root, describe=describe)
    assert card["triangles"] == 1234 and card["size_m"] == [0.1, 0.2, 0.9]
    assert (root / card["preview"]).read_bytes() == b"png"


def test_games_find_guns_and_characters_through_lib_references(tmp_path, monkeypatch):
    import shutil

    from factory.pipelines import web_game
    from factory.workers import char_worker

    root = tmp_path / "ready"
    asset_lib.add(_gun(tmp_path), "gun", "ar", license="bought", source="pack", root=root)
    monkeypatch.setattr(asset_lib, "ready_dir", lambda: root)
    monkeypatch.setattr(char_worker, "_web_glb", lambda src, dst: shutil.copy(src, dst))
    out = web_game.shooter_guns({"weapons": {"rifle": {"model": "lib:guns/ar.glb"}}}, tmp_path, tmp_path / "out")
    assert out["rifle"]["model"] == "guns/rifle.glb" and (tmp_path / "out/rifle.glb").exists()
    with pytest.raises(char_worker.CharSpecError, match="lib:"):
        char_worker.build_job({"name": "x", "model": "lib:../escape.glb"}, tmp_path)
    with pytest.raises(char_worker.CharSpecError, match="model"):
        char_worker.build_job({"name": "x", "model": "lib:chars/none.glb"}, tmp_path)


def test_a_folder_of_motions_goes_in_whole_and_its_clips_are_referenced_inside_it(root, tmp_path):
    src = tmp_path / "rifle"
    (src / "IP").mkdir(parents=True)
    (src / "IP/Walk_F_Loop_IP.fbx").write_bytes(b"x")
    card = asset_lib.add(src, "anim", "rifle_mocap", license="bought", source="a mocap pack, gf ue-anim", root=root)
    assert card["ref"] == "lib:anims/rifle_mocap" and card["files"] == 1
    assert asset_lib.resolve("lib:anims/rifle_mocap/IP/Walk_F_Loop_IP.fbx", root=root).exists()
    assert asset_lib.check(root) == []
