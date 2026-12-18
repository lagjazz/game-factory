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


def test_the_gate_gets_more_time_for_each_level(tmp_path, monkeypatch):
    from cli import web_commands

    (tmp_path / "game.json").write_text(json.dumps({"kind": "shooter", "fights": [{}, {}], "levels": [{}, {"fights": [{}] * 6}]}))
    (tmp_path / "src/shooter").mkdir(parents=True)
    seen = {}

    class Done:
        returncode, stdout, stderr = 0, '{"ok": true}', ""

    monkeypatch.setattr(web_commands.subprocess, "run", lambda cmd, **k: seen.update(k) or Done())
    web_commands.run_check(tmp_path, tmp_path / "shots")
    assert seen["timeout"] == 900 * 3 + 400 * (2 + 2 + 6)  # level 2 keeps level 1's fights; 16 bot games of up to 250 s a fight


def test_map_dress_runs_the_level_tool_and_keeps_the_old_game(tmp_path, monkeypatch):
    from click.testing import CliRunner
    from cli import web_commands

    (tmp_path / "game.json").write_text(json.dumps({"kind": "shooter"}))
    ran = []
    monkeypatch.setattr(web_commands, "_level", lambda p, args: ran.append(args) or {"ok": True, "cover": {"car": 4}, "props": 12})
    result = CliRunner().invoke(web_commands.map_dress, [str(tmp_path)])
    assert result.exit_code == 0, result.output
    assert ran == [["dress", str(tmp_path.resolve())]]
