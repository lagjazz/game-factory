"""gf look, gf sheet: pictures to judge models and pictures by, without hand-made scripts."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from PIL import Image

from factory.workers import look_worker


def _pictures(folder: Path, n: int) -> list[Path]:
    out = []
    for i in range(n):
        p = folder / f"p{i}.png"
        Image.new("RGB", (64, 48), (40 * i, 90, 120)).save(p)
        out.append(p)
    return out


def test_a_sheet_puts_pictures_in_rows_with_their_names(tmp_path):
    pics = _pictures(tmp_path, 5)
    out = look_worker.sheet(pics, tmp_path / "s.png", columns=3, cell=100)
    img = Image.open(out)
    assert img.size == (300, 2 * (75 + look_worker.LABEL))  # 64x48 pictures in cells 100 wide: 75 high
    assert img.getpixel((50, 40)) == (0, 90, 120)  # the first picture, top left
    assert img.getpixel((250, 150)) == (255, 255, 255)  # the sixth place is empty


def test_a_sheet_needs_pictures(tmp_path):
    with pytest.raises(ValueError, match="no pictures"):
        look_worker.sheet([], tmp_path / "s.png")


def test_look_renders_five_views_into_one_sheet(tmp_path, monkeypatch):
    model = tmp_path / "m.glb"
    model.write_bytes(b"glb")

    def blender(script, args, timeout):
        prefix = Path(args[1])
        for i in range(5):
            Image.new("RGB", (32, 32), (i * 50, 0, 0)).save(f"{prefix}_{i}.png")
        return "noise\nLOOK " + json.dumps({"size": [4.4, 2.1, 2.5], "tris": 16000, "objects": 3}) + "\n"

    monkeypatch.setattr(look_worker, "_run_blender_script", blender)
    info = look_worker.look(model, tmp_path / "look.png", size=32)
    assert info["tris"] == 16000 and info["size"] == [4.4, 2.1, 2.5] and info["file"] == str(tmp_path / "look.png")
    assert Image.open(tmp_path / "look.png").width == 5 * 32
    assert not list(tmp_path.glob("look_*.png"))  # the single views are cleaned up


def test_concepts_draws_each_line_with_each_seed_once_and_makes_a_sheet(tmp_path, monkeypatch):
    from click.testing import CliRunner

    from cli import look_commands
    from cli.gf import main

    asked = []

    def draw(subject, dst, mode, seed):
        asked.append((subject, Path(dst).name, mode, seed))
        Image.new("RGB", (40, 40), "grey").save(dst)
        return {"ok": True}

    monkeypatch.setattr(look_commands, "generate_2d_asset", draw)
    (tmp_path / "list.txt").write_text("# kinds of ruin\nshop|a burned shop\n\nchurch | a broken church\n")
    (tmp_path / "out").mkdir()
    Image.new("RGB", (40, 40), "grey").save(tmp_path / "out/shop_23.png")  # made before: kept
    r = CliRunner().invoke(main, ["concepts", str(tmp_path / "list.txt"), str(tmp_path / "out"), "--seeds", "11,23", "--prefix", "ruin game asset,"])
    assert r.exit_code == 0, r.output
    assert [a[1] for a in asked] == ["shop_11.png", "church_11.png", "church_23.png"]
    assert asked[0][0] == "ruin game asset, a burned shop" and asked[0][2] == "3d_concept_prop"
    assert (tmp_path / "out/sheet.png").exists()
    bad = CliRunner().invoke(main, ["concepts", str(tmp_path / "list.txt"), str(tmp_path / "out"), "--seeds", "x"])
    assert bad.exit_code != 0


def test_sheet_and_look_commands(tmp_path, monkeypatch):
    from click.testing import CliRunner

    from cli import look_commands
    from cli.gf import main

    pics = _pictures(tmp_path, 3)
    r = CliRunner().invoke(main, ["sheet", str(tmp_path / "s.png"), *map(str, pics), "--columns", "2"])
    assert r.exit_code == 0 and (tmp_path / "s.png").exists()
    monkeypatch.setattr(look_commands, "look", lambda m, o, size: {"tris": 5, "file": str(o)})
    model = tmp_path / "m.glb"
    model.write_bytes(b"x")
    r = CliRunner().invoke(main, ["look", str(model), str(tmp_path / "l.png")])
    assert r.exit_code == 0 and '"tris": 5' in r.output


def test_a_sheet_of_wide_strips_wastes_no_room(tmp_path):
    strip = tmp_path / "strip.png"
    Image.new("RGB", (500, 100), "red").save(strip)
    img = Image.open(look_worker.sheet([strip, strip], tmp_path / "s.png", columns=1, cell=250))
    assert img.size == (250, 2 * (50 + look_worker.LABEL))
