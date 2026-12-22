"""SEALBREAKER's scenes keep to what its player asked for: nobody speaks, no camera in anyone's face, few words."""
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "tools"))
import sealbreaker_story as story  # noqa: E402

LINES = [(f"{name}/{key}[{i}]", line) for name, scenes in (("one", story.ONE), ("two", story.TWO)) for key, lines in scenes.items() for i, line in enumerate(lines)]


@pytest.mark.parametrize("where,line", LINES)
def test_nobody_speaks_and_a_caption_is_a_few_characters(where, line):
    assert line["who"] == "narrator" and "as" not in line and "voice_as" not in line, where
    assert len(line["say"]) <= story.CAPTION, where
    assert line["wait"] <= 7, where


@pytest.mark.parametrize("where,line", [(w, x) for w, x in LINES if "shot" in x])
def test_the_camera_keeps_away_from_the_models(where, line):
    s = line["shot"]
    for eye in (s["from"], s.get("to", s["from"])):
        assert math.hypot(eye[0], eye[1]) >= story.FAR, f"{where}: {eye}"
    # how tall a man stands in the picture: under two fifths of it
    near = min(math.dist(e, (0, 0, 1.0)) for e in (s["from"], s.get("to", s["from"])))
    assert 1.8 / (2 * near * math.tan(math.radians(s["fov"] / 2))) < 0.4, where


def test_a_chapter_is_told_in_a_minute_or_so():
    for scenes in (story.ONE, story.TWO):
        assert sum(x["wait"] for lines in scenes.values() for x in lines) < 75
        assert sum(len(x["say"]) for lines in scenes.values() for x in lines) <= 30
