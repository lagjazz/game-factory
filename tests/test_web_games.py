"""Browser games: spec checks, packing, obstacles, scenery. No Blender, GPU or network."""
from __future__ import annotations

import copy
import json
import os
import subprocess
from pathlib import Path

import numpy as np
import pytest
from click.testing import CliRunner
from PIL import Image

from cli import web_commands as cmds
from factory.config import PATHS, REPO_ROOT
from factory.pipelines import web_game
from factory.workers import char_worker, web_art, web_env

KIT = REPO_ROOT / "kits/web"


def spec(kind: str) -> dict:
    return json.loads((KIT / "specs" / f"{kind}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("kind", web_game.KINDS)
def test_the_examples_are_valid(kind):
    web_game.validate(spec(kind))


def _broken(kind: str, change) -> str:
    game = copy.deepcopy(spec(kind))
    change(game)
    with pytest.raises(web_game.GameSpecError) as e:
        web_game.validate(game)
    return str(e.value)


@pytest.mark.parametrize(
    ("kind", "change", "says"),
    [
        ("2d", lambda g: g.pop("title"), "title"),
        ("2d", lambda g: g.update(kind="4d"), "kind"),
        ("2d", lambda g: g.update(player="nobody"), "nobody"),
        ("2d", lambda g: g["fighters"]["knight"].pop("hp"), "hp"),
        ("2d", lambda g: g["fighters"]["knight"].update(attacks=[]), "attacks"),
        ("2d", lambda g: g["fighters"]["knight"].update(char="x"), "chars"),
        ("2d", lambda g: g["level"].update(ground=[[0, 10, 0], [20, 90, 0]]), "jump 3.2"),
        ("2d", lambda g: g["level"].update(ground=[[0, 10, 0], [10, 90, 4]]), "jump 1.7"),
        ("2d", lambda g: g["level"].update(ground=[[9, 1, 0]]), "x0 < x1"),
        ("2d", lambda g: g["level"].update(goal=500), "goal"),
        ("2d", lambda g: g["level"]["enemies"].append({"fighter": "knight", "x": 5}), "must be one of"),
        ("2d", lambda g: g["art"]["props"].append({"picture": "nope", "x": 1}), "nope"),
        ("3d", lambda g: g["level"].update(arena=[5, 5, 0, 0]), "arena"),
        ("3d", lambda g: g["level"].update(start=[99, 0]), "start"),
        ("3d", lambda g: g["level"].update(waves=[[]]), "waves"),
        ("3d", lambda g: g["level"]["waves"][0][0].update(at=[99, 0]), "inside"),
        ("2.5d", lambda g: g.pop("scene"), "scene"),
    ],
)
def test_mistakes_are_named(kind, change, says):
    assert says in _broken(kind, change)


def test_new_game_and_bad_json(tmp_path):
    run = CliRunner().invoke(cmds.web_new, [str(tmp_path / "g"), "--kind", "2d"])
    assert run.exit_code == 0
    assert CliRunner().invoke(cmds.web_new, [str(tmp_path / "g"), "--kind", "2d"]).exit_code == 1
    (tmp_path / "g/game.json").write_text("{,")
    assert "not valid JSON" in CliRunner().invoke(cmds.web_build, [str(tmp_path / "g")]).output
    assert "web-new" in CliRunner().invoke(cmds.web_build, [str(tmp_path / "none")]).output
    assert CliRunner().invoke(cmds.web_serve, [str(tmp_path / "g")]).exit_code == 1


# ---- characters ------------------------------------------------------------


@pytest.fixture
def char(tmp_path, monkeypatch):
    for n in ("a.fbx", "greatsword_idle_great_sword_idle.fbx", "m.glb", "w.glb"):
        (tmp_path / n).write_text("")
    monkeypatch.setattr(char_worker, "PATHS", type("P", (), {"mixamo_raw_dir": tmp_path})())
    clips = {n: "a.fbx" for n in char_worker.NEEDED}
    return {"name": "hero", "model": str(tmp_path / "m.glb"), "clips": {**clips, "combo": {"fbx": "a.fbx", "attack": True, "split": ["a1", "a2"]}}}


def test_char_job_fills_defaults(char, tmp_path):
    job = char_worker.build_job({**char, "sprites": "2.5d"}, tmp_path)
    assert job["sprites"]["directions"] == 8
    assert [c["loop"] for c in job["clips"] if c["name"] in ("idle", "death")] == [True, False]
    assert char_worker.build_job(char, tmp_path)["sprites"] is None


@pytest.mark.parametrize(
    "change",
    [
        lambda c: c.update(name="bad name"),
        lambda c: c.update(model="/no/where.glb"),
        lambda c: c.update(weapon={"model": "/no.glb"}),
        lambda c: c["clips"].pop("death"),
        lambda c: c["clips"].update(idle="missing.fbx"),
        lambda c: c["clips"].update(idle={}),
        lambda c: c["clips"].pop("combo"),
        lambda c: c.update(sprites="5d"),
    ],
)
def test_char_mistakes(char, tmp_path, change):
    change(char)
    with pytest.raises(char_worker.CharSpecError):
        char_worker.build_job(char, tmp_path)


def test_a_soldier_holds_a_gun_and_needs_no_sword_swings(char, tmp_path):
    (tmp_path / "rifle_aim_idle.fbx").write_text("")
    soldier = {**char, "hold": "gun", "weapon": {"model": str(tmp_path / "w.glb"), "length": 0.9}, "grip_from": "rifle_aim_idle.fbx",
               "clips": {"idle": "a.fbx", "run": "a.fbx", "hurt": "a.fbx", "death": "a.fbx", "fire": "a.fbx"}}
    job = char_worker.build_job(soldier, tmp_path)
    assert job["hold"] == "gun"
    assert job["in_place"] is True  # the game moves a soldier: no clip carries him away
    assert char_worker.build_job(char, tmp_path)["hold"] == "blade"
    with pytest.raises(char_worker.CharSpecError, match="hold"):
        char_worker.build_job({**soldier, "hold": "bow"}, tmp_path)
    soldier["clips"].pop("death")
    with pytest.raises(char_worker.CharSpecError, match="death"):
        char_worker.build_job(soldier, tmp_path)


def test_a_fighter_strikes_with_bare_hands_and_feet(char, tmp_path):
    fighter = {**char, "hold": "fist", "clips": {"idle": "a.fbx", "run": "a.fbx", "hurt": "a.fbx", "death": "a.fbx",
                                                  "jab": {"fbx": "a.fbx", "attack": True},
                                                  "cyclone": {"fbx": "a.fbx", "attack": True, "hits": 3}}}
    job = char_worker.build_job(fighter, tmp_path)
    assert job["hold"] == "fist" and job["weapon"] is None
    assert job["in_place"] is True  # the game moves a fighter; a clip's own travel is kept as its root track only when asked
    assert next(c for c in job["clips"] if c["name"] == "cyclone")["hits"] == 3
    with pytest.raises(char_worker.CharSpecError, match="weapon"):
        char_worker.build_job({**fighter, "weapon": {"model": str(tmp_path / "w.glb")}}, tmp_path)
    with pytest.raises(char_worker.CharSpecError, match="hits"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "hits": 0}}}, tmp_path)
    with pytest.raises(char_worker.CharSpecError, match="hits"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "hits": 2, "split": ["a", "b"]}}}, tmp_path)
    with pytest.raises(char_worker.CharSpecError, match="attack"):
        char_worker.build_job({**fighter, "clips": {k: v for k, v in fighter["clips"].items() if k not in ("jab", "cyclone")}}, tmp_path)
    # a clip may name the limb that lands (a roundhouse's straight leg never "reaches out")
    named = char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "limb": "rfoot"}}}, tmp_path)
    assert next(c for c in named["clips"] if c["name"] == "jab")["limb"] == "rfoot"
    assert named["workers"].endswith("factory/workers")  # where char_blender.py finds strikes.py
    with pytest.raises(char_worker.CharSpecError, match="limb"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "limb": "tail"}}}, tmp_path)
    # fighting-game timing: a preset or four frame counts; checked here, not deep in Blender
    timed = char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "timing": "light"}}}, tmp_path)
    assert next(c for c in timed["clips"] if c["name"] == "jab")["timing"] == "light"
    with pytest.raises(char_worker.CharSpecError, match="timing"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "timing": "slowish"}}}, tmp_path)
    with pytest.raises(char_worker.CharSpecError, match="timing"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "cyclone": {"fbx": "a.fbx", "attack": True, "hits": 3, "timing": "light"}}}, tmp_path)
    # a fighter's fingers close into a fist, except in clips marked "hands": "open" (a palm strike, a throw)
    palm = char_worker.build_job({**fighter, "clips": {**fighter["clips"], "push": {"fbx": "a.fbx", "attack": True, "hands": "open"}}}, tmp_path)
    assert next(c for c in palm["clips"] if c["name"] == "push")["hands"] == "open"
    with pytest.raises(char_worker.CharSpecError, match="hands"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "push": {"fbx": "a.fbx", "attack": True, "hands": "claw"}}}, tmp_path)
    # a punch can have its elbows turned down (fist.elbow_turn); nothing else is accepted
    down = char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "elbows": "down"}}}, tmp_path)
    assert next(c for c in down["clips"] if c["name"] == "jab")["elbows"] == "down"
    with pytest.raises(char_worker.CharSpecError, match="elbows"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "elbows": "up"}}}, tmp_path)
    # a clip with a stick in the hands says how far each hand rolls onto it
    held = {"fbx": "a.fbx", "attack": True, "armed": [-85, 0]}
    with pytest.raises(char_worker.CharSpecError, match="point"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "swing": {"fbx": "a.fbx", "attack": True, "point": True}}}, tmp_path)
    thrust = char_worker.build_job({**fighter, "clips": {**fighter["clips"], "swing": {**held, "point": True}}}, tmp_path)["clips"]
    assert next(c for c in thrust if c["name"] == "swing")["point"] is True
    assert next(c for c in char_worker.build_job({**fighter, "clips": {**fighter["clips"], "swing": held}}, tmp_path)["clips"] if c["name"] == "swing")["armed"] == [-85, 0]
    for bad in (True, [10], [10, 400], "stick"):
        with pytest.raises(char_worker.CharSpecError, match="armed"):
            char_worker.build_job({**fighter, "clips": {**fighter["clips"], "swing": {**held, "armed": bad}}}, tmp_path)
    # an attack's upper body can be twisted (degrees about the vertical) and leaned (toward the fighter's left)
    turned = char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "torso": {"twist": -40, "lean": 8}}}}, tmp_path)
    assert next(c for c in turned["clips"] if c["name"] == "jab")["torso"] == {"twist": -40, "lean": 8}
    for bad in ({"twist": 90}, {"lean": -45}, {"bend": 5}, {}, "left", {"twist": "x"}):
        with pytest.raises(char_worker.CharSpecError, match="torso"):
            char_worker.build_job({**fighter, "clips": {**fighter["clips"], "jab": {"fbx": "a.fbx", "attack": True, "torso": bad}}}, tmp_path)
    with pytest.raises(char_worker.CharSpecError, match="torso"):
        char_worker.build_job({**fighter, "clips": {**fighter["clips"], "idle": {"fbx": "a.fbx", "torso": {"lean": 5}}}}, tmp_path)


def test_sheet_keeps_every_frame_and_the_feet(tmp_path):
    files = []
    for i in range(3):
        img = Image.new("RGBA", (64, 64))
        img.paste((250, 10 + i * 60, 0, 255), (20 + i, 10, 30 + i, 50))
        files.append(tmp_path / f"{i}.png")
        img.save(files[-1])
    box = char_worker.union_box(files, 64)
    assert box == (18, 8, 34, 52)
    row = char_worker.pack_sheet(files, tmp_path / "s.webp", (32.0, 50.0), box)
    assert (row["w"], row["h"], row["cols"], row["origin"]) == (16, 44, 3, [14.0, 42.0])
    assert Image.open(tmp_path / "s.webp").size == (48, 44)
    Image.new("RGBA", (8, 8)).save(files[0])
    with pytest.raises(RuntimeError):
        char_worker.union_box(files[:1], 8)


def test_sheet_too_big(tmp_path):
    f = tmp_path / "a.png"
    Image.new("RGBA", (2000, 2000), "red").save(f)
    with pytest.raises(char_worker.CharSpecError):
        char_worker.pack_sheet([f] * 5, tmp_path / "s.webp", (0, 0), (0, 0, 2000, 2000))


def test_bake_collects_the_files(char, tmp_path, monkeypatch):
    out = tmp_path / "out"

    def blender(script, args, timeout):
        job = json.loads(Path(args[0]).read_text())
        clips = {"idle": {"duration": 1, "sprite_frames": 2}, "a1": {"duration": 1, "window": [0.2, 0.4], "reach": 1.5, "sprite_frames": 2}}
        for c in clips:
            for i in range(2):
                img = Image.new("RGBA", (448 * 2, 448 * 2))
                img.paste((9, 9, 9, 255), (300, 300, 400, 500))
                img.save(out / f"frames/{c}_0_{i:02d}_c.png")
        (out / "bake.json").write_text(json.dumps({"clips": clips, "grip_agreement": 0.2, "feet": [0.5, 0.8]}))
        (out / "hero_raw.glb").write_text("")
        assert job["name"] == "hero"

    monkeypatch.setattr(char_worker, "_run_blender_script", blender)
    monkeypatch.setattr(char_worker, "_web_glb", lambda src, dst, *_: dst.write_text("glb"))
    report = char_worker.bake_character({**char, "weapon": {"model": str(tmp_path / "w.glb")}, "sprites": "2d"}, out)
    assert report["attacks"]["a1"]["reach_m"] == 1.5
    assert "grip_from" in report["problems"][0]
    assert sorted(p.name for p in out.iterdir()) == ["hero.glb", "hero.json", "hero_a1.webp", "hero_idle.webp"]


def test_an_elbow_turned_about_its_own_axis_is_a_problem(char, tmp_path, monkeypatch):
    out = tmp_path / "out"

    def blender(script, args, timeout):
        clips = {"idle": {"duration": 1, "elbow": 20}, "jab": {"duration": 1, "window": [0.2, 0.4], "reach": 1, "elbow": 140}}
        (out / "bake.json").write_text(json.dumps({"clips": clips, "grip_agreement": 1}))
        (out / "hero_raw.glb").write_text("")

    monkeypatch.setattr(char_worker, "_run_blender_script", blender)
    monkeypatch.setattr(char_worker, "_web_glb", lambda src, dst, *_: dst.write_text("glb"))
    report = char_worker.bake_character(char, out)
    assert report["problems"] == [char_worker.twisted({"jab": 140})]
    assert "jab" in report["problems"][0] and "idle" not in report["problems"][0]
    assert "elbow" not in json.loads((out / "hero.json").read_text())["clips"]["jab"]  # the game does not need it


def test_twisted_names_only_clips_over_the_limit():
    assert char_worker.twisted({}) is None
    assert char_worker.twisted({"a": 90}) is None
    assert "b 120°" in char_worker.twisted({"a": 30, "b": 120})
    held = frozenset({"swing"})  # a stick in the fists: the hand is rolled onto it, more is allowed
    assert char_worker.twisted({"swing": 132}, held) is None
    assert "swing 150°" in char_worker.twisted({"swing": 150}, held)


# ---- scenery ---------------------------------------------------------------


def test_mirror_and_edge():
    img = Image.fromarray(np.arange(12, dtype=np.uint8).reshape(2, 6))
    tile = np.array(web_art.mirror_tile(img))
    assert (tile[:, 5] == tile[:, 6]).all() and (tile[:, 0] == tile[:, -1]).all()
    edge = np.array(web_art.ragged_edge(Image.new("RGB", (64, 64), "green")))[..., 3]
    assert edge[0].min() == 255 and edge[-1].max() == 0


def test_pale_ground_is_dimmed():
    assert np.array(web_art.no_brighter(Image.new("RGB", (4, 4), (200, 200, 200)), 70)).max() <= 70
    assert np.array(web_art.no_brighter(Image.new("RGB", (4, 4), (40, 40, 40)), 70)).max() == 40


def test_wrong_asset_id_gets_suggestions(monkeypatch):
    import httpx

    from factory.workers import polyhaven_worker as ph

    def get(path):
        if path.startswith("/files"):
            r = httpx.Response(404, request=httpx.Request("GET", "https://x"))
            raise httpx.HTTPStatusError("404", request=r.request, response=r)
        return {"snow_02": {"name": "Snow"}}

    monkeypatch.setattr(ph, "_get", get)
    with pytest.raises(ValueError, match="snow_02"):
        ph.download_texture_set("snow_ground_01")
    with pytest.raises(ValueError, match="bad asset id"):
        ph.download("../etc")


def test_art_is_painted_once(tmp_path, monkeypatch):
    painted = []

    def paint(prompt, dst, **k):
        painted.append(prompt)
        img = Image.new("RGBA", (k["width"], k["height"]), "red" if not k["rgba"] else (0, 0, 0, 0))
        if k["rgba"]:
            img.paste((9, 9, 9, 255), (100, 100, 400, 400))
        img.save(dst)

    for n in ("wall", "top"):
        Image.new("RGB", (32, 32), "grey").save(tmp_path / f"{n}.jpg")
    monkeypatch.setattr(web_art, "generate_2d_asset", paint)
    monkeypatch.setattr(web_art, "download_texture_set", lambda i, r: {"maps": {"diff": str(tmp_path / f"{i}.jpg")}, "size_m": 2})
    art = {"layers": [{"prompt": "sky", "depth": 0.1}, {"prompt": "trees", "depth": 0.3}], "ground": {"block": "wall", "top": "top"}, "pictures": {"t": {"prompt": "torch", "height": 2}}, "props": [{"picture": "t", "x": 1}, {"picture": "t", "x": 2}]}
    done = web_art.build_art(art, tmp_path / "c", tmp_path / "o")
    web_art.build_art(art, tmp_path / "c", tmp_path / "o")
    assert len(painted) == 3
    assert done["props"][1] == {"file": "art/t.webp", "height": 2, "x": 2}
    assert done["ground"]["size_m"] == 2 and done["layers"][1]["depth"] == 0.3


def test_a_picture_without_transparency_is_an_error(tmp_path, monkeypatch):
    monkeypatch.setattr(web_art, "generate_2d_asset", lambda p, dst, **k: Image.new("RGB", (8, 8)).save(dst))
    with pytest.raises(RuntimeError, match="transparent"):
        web_art.build_art({"pictures": {"t": {"prompt": "x", "height": 1}}}, tmp_path / "c", tmp_path / "o")


def test_obstacles():
    wall = web_env.piece_obstacles("wall", [0, 0, 0], 0, 1, [4, 1.3, 5])
    assert wall["boxes"] == [[-2, -0.65, 2, 0.65]]
    assert web_env.piece_obstacles("wall", [0, 0, 0], 90, 1, [4, 1.3, 5])["boxes"] == [[-0.65, -2, 0.65, 2]]
    gate = web_env.piece_obstacles("wall_gate", [0, 0, 0], 0, 1, [4, 1.3, 5])["boxes"]
    assert len(gate) == 2 and gate[0][2] < 0 < gate[1][0]
    assert web_env.piece_obstacles("tower", [1, 2, 0], 0, 1, [4, 4, 9])["circles"][0][:2] == [1, 2]
    for piece, z in (("floor", 0), ("wall", 5), ("tower_roof", 9)):
        assert web_env.piece_obstacles(piece, [0, 0, z], 0, 1, [4, 4, 5]) == {"boxes": [], "circles": []}


def test_scatter_is_seeded_and_keeps_out():
    item = {"area": [0, 0, 10, 10], "seed": 4, "keep_out": [[0, 0, 5, 10]]}
    a = web_env.scatter(item, 2, lambda x, y: 1.0, 50, [[8, 0, 10, 10]])
    assert a == web_env.scatter(item, 2, lambda x, y: 1.0, 50, [[8, 0, 10, 10]])
    assert len(a) == 50 and all(5 <= r[0] <= 8 and r[2] == 0.98 for _, r in a)


def test_expand_and_budget():
    assert web_env.expand({"at": [1, 2], "repeat": {"count": 3, "step": [4, 0, 0], "skip": [1]}}) == [[1, 2, 0], [9, 2, 0]]
    sizes = [web_env.tri_budget(h, 0) for h in (0.3, 1, 2, 9)]
    assert sizes == sorted(sizes)


def test_env_refuses_unknown_light(tmp_path):
    with pytest.raises(web_env.scene_spec.SceneSpecError, match="lighting"):
        web_env.build_env({"lighting": "disco"}, tmp_path)


# ---- building --------------------------------------------------------------


@pytest.fixture
def game(tmp_path, monkeypatch):
    g = spec("2d")
    g["art"] = {}
    p = tmp_path / "g"
    p.mkdir()
    (p / "game.json").write_text(json.dumps(g))
    baked = []

    def bake(s, work):
        baked.append(s["name"])
        work.mkdir(parents=True)
        clips = {c: {"window": [0, 1]} for c in ("attack1", "attack2", "attack3", "heavy")}
        (work / f"{s['name']}.json").write_text(json.dumps({"clips": clips}))
        return {"problems": []}

    def vite(project):
        (project / "dist").mkdir(exist_ok=True)
        (project / "dist/index.html").write_text("x")

    monkeypatch.setattr(web_game, "bake_character", bake)
    monkeypatch.setattr(web_game, "_run_vite", vite)
    monkeypatch.setattr(web_game, "_sounds", lambda table, out: {k: [] for k in table})
    return p, baked


def test_build_bakes_each_character_once(game):
    project, baked = game
    web_game.build_game(project)
    import shutil

    shutil.rmtree(project / ".bake")
    report = web_game.build_game(project)
    assert baked == ["knight", "skeleton"]
    assert report["kind"] == "2d" and (project / "src/core/sim.js").exists()
    assert "chars" not in json.loads((project / "public/assets/game.json").read_text())


def test_build_refuses_a_move_that_is_not_an_attack(game):
    project, _ = game
    g = json.loads((project / "game.json").read_text())
    g["fighters"]["knight"]["attacks"][0]["clip"] = "dance"
    (project / "game.json").write_text(json.dumps(g))
    with pytest.raises(web_game.GameSpecError, match="dance"):
        web_game.build_game(project)


def test_sounds_need_files(tmp_path):
    with pytest.raises(web_game.GameSpecError, match="nothing called"):
        web_game._sounds({"hit": "no_such_sound"}, tmp_path)


@pytest.mark.parametrize(("ok", "code"), [(True, 0), (False, 1)])
def test_check_exit_code(tmp_path, monkeypatch, ok, code):
    monkeypatch.setattr(web_game, "build_game", lambda p: {"size_mb": 1})
    monkeypatch.setattr(cmds, "run_check", lambda p, s, q=False: {"ok": ok, "problems": []})
    assert CliRunner().invoke(cmds.web_check, [str(tmp_path)]).exit_code == code


def test_check_reports_its_own_crash(tmp_path, monkeypatch):
    (tmp_path / "src").mkdir()
    monkeypatch.setattr(cmds.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(a, 1, "", "boom"))
    with pytest.raises(RuntimeError, match="boom"):
        cmds.run_check(tmp_path, tmp_path)


def test_game_rules_in_javascript():
    """The simulation itself is tested in kits/web/tests."""
    vitest = PATHS.apps_root / "webkit/node_modules/.bin/vitest"
    if not vitest.exists():
        pytest.skip("webkit is not installed")
    run = subprocess.run([str(vitest), "run"], cwd=KIT, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stdout[-2000:]


def _castle() -> dict:
    return json.loads((Path(__file__).parents[1] / "kits/ue5-aaa/specs/castle_court.json").read_text())


def test_a_missing_scene_key_is_explained_with_an_example():
    from factory.pipelines.scene_spec import SceneSpecError, validate

    spec = {k: v for k, v in _castle().items() if k not in ("ground", "cameras")}
    with pytest.raises(SceneSpecError) as err:
        validate(spec)
    assert '"ground": {"surface":' in str(err.value) and '"cameras":' in str(err.value)
    assert "scene" in str(err.value)  # inside "scene", not beside it


def test_a_wall_texture_may_not_be_the_ground():
    from factory.pipelines.scene_spec import SceneSpecError, validate

    validate(_castle())
    with pytest.raises(SceneSpecError, match="forrest_ground_01"):
        validate({**_castle(), "ground": {"surface": "stone"}})


def test_missing_stock_sounds_are_skipped_but_a_named_one_is_an_error(tmp_path, monkeypatch):
    import dataclasses

    from factory.pipelines import web_game as wg

    monkeypatch.setattr(wg, "PATHS", dataclasses.replace(wg.PATHS, asset_library=tmp_path))
    lib = tmp_path / "ready/sounds/combat"
    lib.mkdir(parents=True)
    (lib / "boom_01.wav").write_bytes(b"x")
    monkeypatch.setattr(wg.subprocess, "run", lambda cmd, **k: Path(cmd[-1]).write_bytes(b"ogg"))
    out = tmp_path / "out"
    out.mkdir()
    (out / "hit_old_01.ogg").write_bytes(b"left over")
    assert wg._sounds({"hit": "boom", "alert": None}, out) == {"hit": ["./assets/sfx/hit_boom_01.ogg"]}
    assert not (out / "hit_old_01.ogg").exists()
    with pytest.raises(wg.GameSpecError, match="boom"):
        wg._sounds({"hit": "bang"}, out)


def test_a_character_is_baked_again_when_a_clip_file_changes_in_place(tmp_path):
    clip, model = tmp_path / "kick.fbx", tmp_path / "hero.glb"
    clip.write_bytes(b"one")
    model.write_bytes(b"m")
    char = {"model": str(model), "clips": {"idle": str(clip), "kick": {"fbx": "kick.fbx", "attack": True}}}
    first = web_game.bake_stamp(char, tmp_path)
    assert web_game.bake_stamp(char, tmp_path) == first
    os.utime(clip, ns=(1, 1))  # a new file under the same name
    clip.write_bytes(b"two!")
    assert web_game.bake_stamp(char, tmp_path) != first


def test_the_bake_stamp_covers_every_module_the_baker_imports():
    assert {"char_blender.py", "strikes.py", "hinge.py", "timing.py", "fist.py", "torso.py"} <= set(web_game.BAKER)


def test_a_spinning_kick_names_its_one_foot_to_find_each_pass_in_front(char, tmp_path):
    """"blows": "front" (char_blender: strikes.front_blows) needs the one limb that goes round."""
    clips = {"idle": "a.fbx", "run": "a.fbx", "hurt": "a.fbx", "death": "a.fbx"}
    wheel = {"fbx": "a.fbx", "attack": True, "blows": "front", "limb": "lfoot"}
    fighter = {**char, "hold": "fist", "clips": {**clips, "wheel": wheel}}
    assert char_worker.build_job(fighter, tmp_path)["clips"][-1]["blows"] == "front"
    for bad in ({**wheel, "blows": "round"}, {k: v for k, v in wheel.items() if k != "limb"}, {**wheel, "limb": ["lfoot", "rfoot"]}):
        with pytest.raises(char_worker.CharSpecError, match="blows"):
            char_worker.build_job({**fighter, "clips": {**clips, "wheel": bad}}, tmp_path)


def test_a_clip_may_be_lifted_off_the_ground(char, tmp_path):
    """"lift" (metres, char_blender): an airborne loop played higher, e.g. a spinning kick whose source spins low."""
    clips = {"idle": "a.fbx", "run": "a.fbx", "hurt": "a.fbx", "death": "a.fbx"}
    spin = {"fbx": "a.fbx", "attack": True, "flying": True, "lift": 0.45}
    fighter = {**char, "hold": "fist", "clips": {**clips, "spin": spin}}
    assert char_worker.build_job(fighter, tmp_path)["clips"][-1]["lift"] == 0.45
    for bad in ({**spin, "lift": -1}, {**spin, "lift": 3}, {**spin, "lift": "up"}, {k: v for k, v in spin.items() if k != "flying"}):
        with pytest.raises(char_worker.CharSpecError, match="lift"):
            char_worker.build_job({**fighter, "clips": {**clips, "spin": bad}}, tmp_path)


def test_a_flying_clip_may_drop_its_own_jump(char, tmp_path):
    """"level" (char_blender): a whole jump clip trimmed to its air part, its hips held at one height, because the game
    already moves the body up and down along its own jump."""
    clips = {"idle": "a.fbx", "run": "a.fbx", "hurt": "a.fbx", "death": "a.fbx"}
    kick = {"fbx": "a.fbx", "attack": True, "flying": True, "level": True, "trim": [0.3, 0.7]}
    fighter = {**char, "hold": "fist", "clips": {**clips, "jump_k": kick}}
    assert char_worker.build_job(fighter, tmp_path)["clips"][-1]["level"] is True
    for bad in ({**kick, "level": 1}, {k: v for k, v in kick.items() if k != "flying"}):
        with pytest.raises(char_worker.CharSpecError, match="level"):
            char_worker.build_job({**fighter, "clips": {**clips, "jump_k": bad}}, tmp_path)


def test_the_two_halves_of_a_throw_run_on_one_clock(char, tmp_path):
    """The hero's "throw" and every foe's "thrown" are one capture (grapple.js): cut alike, or the hands close on air."""
    specs = {p.stem: json.loads(p.read_text(encoding="utf-8"))["clips"] for p in (REPO_ROOT / "kits/web/chars").glob("brawler_*.json")}
    heroes = [specs[k]["throw"] for k in ("brawler_jin", "brawler_yan")]
    foes = [c["thrown"] for c in specs.values() if "thrown" in c]
    assert len(foes) >= 17
    assert {(tuple(c["trim"]), c["speed"]) for c in heroes + foes} == {((1.667, 4.067), 1.5)}
    clips = {"idle": "a.fbx", "run": "a.fbx", "hurt": "a.fbx", "death": "a.fbx", "jab": {"fbx": "a.fbx", "attack": True}}
    for bad, says in (({"turn": "left"}, "turn"), ({"slam": [2, 1]}, "slam"), ({"slam": [1, 2], "attack": True}, "slam")):
        with pytest.raises(char_worker.CharSpecError, match=says):
            char_worker.build_job({**char, "hold": "fist", "clips": {**clips, "t": {"fbx": "a.fbx", **bad}}}, tmp_path)


BROKEN_LOW_CLIPS = ("KB_crouch_p_LowKick_L", "KB_crouch_m_LowKickRound_R")


def test_no_fighter_folds_over_or_lies_down_in_a_low_kick():
    """Rendered sheets (2026-12): the crouching KB low kick folds the body until the head meets the knee, and the
    KB_crouch_m round kick lays the fighter flat on his face. No brawler uses them."""
    import json
    from pathlib import Path
    for path in sorted((Path(__file__).parent.parent / "kits/web/chars").glob("brawler_*.json")):
        clips = json.loads(path.read_text())["clips"]
        for name, clip in clips.items():
            fbx = clip if isinstance(clip, str) else clip.get("fbx", "")
            assert not any(b in fbx for b in BROKEN_LOW_CLIPS), f"{path.name} {name}"


def test_every_fighters_jump_kick_is_held_level_in_the_air():
    """The bosses' jump kicks had the same tucked take-off and landing squat as the hero's once had."""
    import json
    from pathlib import Path
    for path in sorted((Path(__file__).parent.parent / "kits/web/chars").glob("brawler_*.json")):
        clip = json.loads(path.read_text())["clips"].get("jump_kick")
        if isinstance(clip, dict):
            assert clip.get("flying") and clip.get("level") and clip.get("trim"), path.name


def test_the_heros_air_kicks_have_no_crouch_or_landing():
    """Jin's jump kicks come from whole jump clips; played in the air their take-off crouch and landing squat read as
    a hunch, so each is trimmed to its air part and held level (user, 2026-12: the jump kick lands hunched)."""
    import json
    from pathlib import Path
    clips = json.loads((Path(__file__).parent.parent / "kits/web/chars/brawler_jin.json").read_text())["clips"]
    for name in ("jump_kick", "jump_lkick"):
        clip = clips[name]
        assert clip.get("flying") and clip.get("level") and clip.get("trim"), name


def _glb(path, seconds):
    head = json.dumps({"accessors": [{"max": [seconds]}], "animations": [{"name": "jab", "samplers": [{"input": 0}]}]}).encode()
    path.write_bytes(b"glTF" + (2).to_bytes(4, "little") + (20 + len(head)).to_bytes(4, "little") + len(head).to_bytes(4, "little") + b"JSON" + head)
    return path


def test_poses_that_play_at_the_wrong_speed_are_a_problem(tmp_path):
    clips = {"jab": {"duration": 0.6, "rate": 1.0}}
    assert char_worker.off_speed(_glb(tmp_path / "a.glb", 0.6), clips) == []
    assert "jab" in char_worker.off_speed(_glb(tmp_path / "b.glb", 0.3), clips)[0]  # both heroes, for two days
    assert char_worker.off_speed(_glb(tmp_path / "c.glb", 0.72), {"jab": {"duration": 0.6, "rate": 1.2}}) == []


def test_a_fighter_is_baked_at_sixty_poses_a_second(tmp_path):
    clips = {k: "a.fbx" for k in ("idle", "run", "hurt", "death")} | {"jab": {"fbx": "a.fbx", "attack": True}}
    for wrong in (24, "60"):
        with pytest.raises(char_worker.CharSpecError):
            char_worker.build_job({"name": "f", "model": "m.glb", "hold": "fist", "clips": clips, "fps": wrong}, tmp_path)
