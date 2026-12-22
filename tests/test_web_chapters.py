"""Several games as the chapters of one (factory/pipelines/web_chapters.py)."""
import json

import pytest
from PIL import Image

from factory.pipelines import web_chapters as wc


@pytest.fixture
def project(tmp_path):
    for d in ("one", "two"):
        (tmp_path / d).mkdir()
        (tmp_path / d / "game.json").write_text(json.dumps({"kind": "brawler", "title": d}), encoding="utf-8")
    Image.new("RGB", (64, 36), "red").save(tmp_path / "cover.png")
    spec = {"title": "Test 破印", "chapters": [{"dir": "one", "number": "第一章", "name": "还伞", "about": "<b>雨</b>", "picture": str(tmp_path / "cover.png")},
                                             {"dir": "two", "number": "第二章", "name": "点睛"}]}
    (tmp_path / "chapters.json").write_text(json.dumps(spec), encoding="utf-8")
    return tmp_path


def fake_build(chapter):
    (chapter / "dist").mkdir(exist_ok=True)
    (chapter / "dist" / "index.html").write_text(chapter.name, encoding="utf-8")
    return {"size_mb": 1.5}


def test_the_chapters_lie_side_by_side_behind_one_page(project):
    report = wc.build(project, fake_build)
    assert report["chapters"] == {"one": 1.5, "two": 1.5}
    assert (project / "dist/one/index.html").read_text() == "one"
    assert (project / "dist/one.webp").exists()
    text = (project / "dist/index.html").read_text(encoding="utf-8")
    assert "点睛" in text and "/*CHAPTERS*/" not in text
    assert "<b>雨" not in text  # nothing in the data can end the script or become markup


def test_a_chapter_leads_to_the_next_and_the_last_to_none(project):
    wc.build(project, fake_build)
    wc.build(project, fake_build)  # again: the same
    one, two = (json.loads((project / d / "game.json").read_text(encoding="utf-8")) for d in ("one", "two"))
    assert one["next"] == {"url": "../two/", "name": "第二章 · 点睛"}
    assert "next" not in two and two["chapter"] == "two"


@pytest.mark.parametrize("change, words", [
    (lambda s: s.pop("title"), "title"),
    (lambda s: s["chapters"][0].pop("name"), "needs name"),
    (lambda s: s["chapters"][1].update(dir="../x"), "folder name"),
    (lambda s: s["chapters"][1].update(dir="three"), "no three/game.json"),
    (lambda s: s["chapters"][1].update(dir="one"), "of its own"),
    (lambda s: s["chapters"][0].update(picture="/none.png"), "picture"),
])
def test_mistakes_are_named(project, change, words):
    spec = json.loads((project / "chapters.json").read_text(encoding="utf-8"))
    change(spec)
    (project / "chapters.json").write_text(json.dumps(spec), encoding="utf-8")
    with pytest.raises(wc.ChaptersError, match=words):
        wc.load(project)


def test_a_reward_reaches_every_chapter_and_leaves_when_dropped(tmp_path):
    for d in ("one", "two"):
        (tmp_path / d).mkdir()
        (tmp_path / d / "game.json").write_text("{}", encoding="utf-8")
    rows = [{"dir": d, "number": d, "name": d} for d in ("one", "two")]
    reward = {"arm": "iron", "name": "伞", "after": "two"}
    (tmp_path / "chapters.json").write_text(json.dumps({"title": "T", "chapters": rows, "reward": reward}), encoding="utf-8")
    wc.link(tmp_path, wc.load(tmp_path))
    games = [json.loads((tmp_path / d / "game.json").read_text(encoding="utf-8")) for d in ("one", "two")]
    assert [g["reward"] for g in games] == [reward, reward]
    wc.link(tmp_path, {"title": "T", "chapters": rows})
    assert "reward" not in json.loads((tmp_path / "one/game.json").read_text(encoding="utf-8"))
    (tmp_path / "chapters.json").write_text(json.dumps({"title": "T", "chapters": rows, "reward": {**reward, "after": "nine"}}), encoding="utf-8")
    with pytest.raises(wc.ChaptersError):
        wc.load(tmp_path)
