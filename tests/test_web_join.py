"""gf web-join: several shooter projects with the same soldiers and guns become one game, a level each."""
from __future__ import annotations

import copy
import json

from click.testing import CliRunner

from cli.web_commands import web_join
from factory.config import REPO_ROOT

EXAMPLE = json.loads((REPO_ROOT / "kits/web/specs/shooter.json").read_text(encoding="utf-8"))


def _project(root, name, **over):
    p = root / name
    p.mkdir()
    (p / "game.json").write_text(json.dumps({**copy.deepcopy(EXAMPLE), **over}))
    return p


def test_join_writes_one_game_with_the_rest_as_levels(tmp_path):
    a = _project(tmp_path, "street")
    b = _project(tmp_path, "town", title="Old Town")
    out = tmp_path / "campaign"
    run = CliRunner().invoke(web_join, [str(out), str(a), str(b)])
    assert run.exit_code == 0, run.output
    game = json.loads((out / "game.json").read_text())
    assert game["title"] == EXAMPLE["title"] and [lv["title"] for lv in game["levels"]] == ["Old Town"]
    assert "gf web-check" in run.output


def test_join_will_not_overwrite_a_game(tmp_path):
    a = _project(tmp_path, "street")
    b = _project(tmp_path, "town")
    run = CliRunner().invoke(web_join, [str(a), str(a), str(b)])
    assert run.exit_code != 0 and "already" in run.output


def test_join_names_what_differs(tmp_path):
    a = _project(tmp_path, "street")
    weapons = copy.deepcopy(EXAMPLE["weapons"])
    weapons[next(iter(weapons))]["damage"] = 99
    b = _project(tmp_path, "town", weapons=weapons)
    run = CliRunner().invoke(web_join, [str(tmp_path / "c"), str(a), str(b)])
    assert run.exit_code != 0 and "weapons differ" in run.output
