"""The top-down fighting game kind ("kind": "brawler"): spec checks, move checks against baked clips, arena packing."""
import copy
import json
from pathlib import Path

import pytest

from factory.config import REPO_ROOT
from factory.pipelines import web_brawler as wb


def _move(clip, inp, kind="normal", **kw):
    return {"clip": clip, "input": inp, "kind": kind, "damage": 50, "tier": "light", "guard": "mid", "on_hit": "stun", **kw}


def _game() -> dict:
    hero = {
        "jab": _move("jab", "LP"),
        "palm": _move("palm_cast", "236P", "special", projectile={"speed": 9, "range": 12, "damage": 60, "size": 0.35}),
        "rush": _move("tide_rush", "236236P", "super", meter=100, tier="crit_finisher"),
        "throw": _move("throw", "LP+LK", "throw", guard="unblockable", on_hit="knockdown"),
    }
    return {
        "kind": "brawler",
        "title": "Cloudstep Terrace",
        "chars": {"hero": "chars/hero.json", "thug": "chars/thug.json"},
        "fighters": {
            "jin": {"char": "hero", "name": "Jin", "hp": 1000, "walk": 2.2, "run": 5.0, "moves": "hero"},
            "thug": {"char": "thug", "name": "Enforcer", "hp": 400, "walk": 2.0, "run": 4.5, "moves": "thug", "ai": {"skill": 0.4}},
        },
        "movesets": {"hero": hero, "thug": {"jab": _move("jab", "LP")}},
        "player": "jin",
        "arena": {"lighting": "golden", "floor": "medieval_blocks_05", "radius": 9, "props": []},
        "waves": [{"name": "Gate", "enemies": [{"fighter": "thug", "count": 2}]}, {"name": "Rival", "boss": "thug"}],
    }


def test_a_good_spec_passes():
    wb.validate(_game())


def test_a_fireball_can_change_with_the_button():
    g = _game()
    g["movesets"]["hero"]["palm"]["projectile"]["by_button"] = {"HP": {"look": "crimson", "speed": 12}}
    wb.validate(g)


def test_named_combos_pass():
    g = _game()
    g["fighters"]["jin"]["combos"] = [{"name": "One-two", "seq": ["jab", "jab"]}]
    wb.validate(g)


def test_an_ex_special_and_combo_routes_pass():
    g = _game()
    g["movesets"]["hero"]["palm"]["ex"] = {"damage": 90, "on_hit": "knockdown", "invuln": [0, 0.3], "cancel": ["special", "super"],
                                           "projectile": {"look": "ember", "speed": 14, "damage": 90}}
    g["fighters"]["jin"]["routes"] = [{"how": "2LK 2LP › 236P", "note": "the low confirm"}]
    wb.validate(g)


@pytest.mark.parametrize("path, value, words", [
    (("movesets", "hero", "jab", "ex"), {"damage": 60}, "ex"),
    (("movesets", "hero", "palm", "ex"), {}, "ex"),
    (("movesets", "hero", "palm", "ex"), {"on_hit": "explode"}, "ex"),
    (("movesets", "hero", "palm", "ex"), {"colour": "red"}, "ex"),
    (("movesets", "hero", "palm", "ex"), {"damage": -5}, "ex"),
    (("movesets", "hero", "palm", "ex"), {"invuln": [0.3, 0.1]}, "ex"),
    (("movesets", "hero", "palm", "ex"), {"projectile": {"look": "rainbow"}}, "ex"),
    (("movesets", "hero", "palm", "ex"), {"cancel": ["teleport"]}, "ex"),
    (("fighters", "jin", "routes"), "LP LP HP", "routes"),
    (("fighters", "jin", "routes"), [{"note": "no how"}], "routes"),
])
def test_a_bad_ex_or_route_is_named(path, value, words):
    test_a_bad_value_is_named(path, value, words)


@pytest.mark.parametrize("path, value, words", [
    (("player",), "nobody", "player"),
    (("fighters", "jin", "char"), "ghost", "chars"),
    (("fighters", "jin", "moves"), "none", "movesets"),
    (("fighters", "jin", "hp"), 0, "hp"),
    (("movesets", "hero", "jab", "tier"), "huge", "tier"),
    (("movesets", "hero", "jab", "guard"), "sideways", "guard"),
    (("movesets", "hero", "jab", "on_hit"), "explode", "on_hit"),
    (("movesets", "hero", "jab", "input"), "LP+HK+Start", "input"),
    (("movesets", "hero", "palm", "input"), "2486P", "input"),
    (("movesets", "hero", "jab", "kind"), "magic", "kind"),
    (("arena", "lighting"), "disco", "lighting"),
    (("arena", "radius"), 2, "radius"),
    (("waves",), [], "waves"),
    (("fighters", "jin", "palette"), "neon", "palette"),
    (("recover",), 1.5, "recover"),
    (("movesets", "hero", "palm", "projectile", "look"), "rainbow", "look"),
    (("movesets", "hero", "palm", "projectile", "by_button"), {"XP": {"look": "crimson"}}, "by_button"),
    (("movesets", "hero", "palm", "projectile", "by_button"), {"HP": {"look": "rainbow"}}, "by_button"),
    (("movesets", "hero", "palm", "projectile", "by_button"), {"HP": {"speed": -1}}, "by_button"),
    (("movesets", "hero", "palm", "projectile", "by_button"), {"HP": {"colour": 1}}, "by_button"),
    (("fighters", "jin", "combos"), [{"name": "Gone", "seq": ["jab", "nope"]}], "combos"),
    (("fighters", "jin", "combos"), [{"name": "Short", "seq": ["jab"]}], "combos"),
    (("fighters", "jin", "combos"), [{"seq": ["jab", "jab"]}], "combos"),
    (("fighters", "jin", "combos"), "jab jab", "combos"),
])
def test_a_bad_value_is_named(path, value, words):
    g = _game()
    node = g
    for k in path[:-1]:
        node = node[k]
    node[path[-1]] = value
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(g)


def test_inputs_read_like_a_fighting_game():
    assert wb.parse_input("236P") == {"air": False, "charge": None, "motion": "236", "button": "P"}
    assert wb.parse_input("j.HK") == {"air": True, "charge": None, "motion": "", "button": "HK"}
    assert wb.parse_input("[4]6HP") == {"air": False, "charge": "4", "motion": "6", "button": "HP"}
    assert wb.parse_input("LP+LK")["button"] == "LP+LK"
    with pytest.raises(wb.BrawlerSpecError):
        wb.parse_input("999P")


def test_the_player_needs_a_special_and_a_super():
    g = _game()
    del g["movesets"]["hero"]["rush"]
    with pytest.raises(wb.BrawlerSpecError, match="super"):
        wb.validate(g)
    g = _game()
    del g["movesets"]["hero"]["palm"]
    with pytest.raises(wb.BrawlerSpecError, match="special"):
        wb.validate(g)


def test_a_super_costs_meter_and_two_moves_may_not_share_an_input():
    g = _game()
    del g["movesets"]["hero"]["rush"]["meter"]
    with pytest.raises(wb.BrawlerSpecError, match="meter"):
        wb.validate(g)
    g = _game()
    g["movesets"]["hero"]["jab2"] = _move("jab", "LP")
    with pytest.raises(wb.BrawlerSpecError, match="same input"):
        wb.validate(g)


def test_a_wave_names_known_fighters():
    g = _game()
    g["waves"][0]["enemies"][0]["fighter"] = "ghost"
    with pytest.raises(wb.BrawlerSpecError, match="ghost"):
        wb.validate(g)
    g = _game()
    g["waves"][1]["boss"] = "ghost"
    with pytest.raises(wb.BrawlerSpecError, match="ghost"):
        wb.validate(g)


def _baked():
    hit = {"window": [0.1, 0.2], "limb": "lfist", "reach": 0.8, "low": 1.3}
    hero = {"clips": {"jab": {"hits": [hit]}, "palm_cast": {"hits": [hit]}, "tide_rush": {"hits": [hit, hit, hit]},
                      "throw": {"hits": [hit]}, "idle": {}}}
    return {"hero": hero, "thug": {"clips": {"jab": {"hits": [hit]}}}}


def test_every_move_plays_a_baked_attack_clip():
    wb.check_moves(_game(), _baked())
    baked = _baked()
    del baked["hero"]["clips"]["tide_rush"]
    with pytest.raises(wb.BrawlerSpecError, match="tide_rush"):
        wb.check_moves(_game(), baked)
    baked = _baked()
    baked["hero"]["clips"]["jab"] = {}
    with pytest.raises(wb.BrawlerSpecError, match="attack"):
        wb.check_moves(_game(), baked)


def test_arena_props_and_floor_are_packed(tmp_path, monkeypatch):
    src = tmp_path / "lib/props/zjj_temple.glb"
    src.parent.mkdir(parents=True)
    src.write_bytes(b"GLB")
    monkeypatch.setattr(wb, "_web_glb", lambda a, b: b.write_bytes(a.read_bytes()))
    maps = {}
    for k in ("diff", "nor", "arm"):
        maps[k] = tmp_path / f"floor_{k}.jpg"
        maps[k].write_bytes(b"JPG")
    monkeypatch.setattr(wb, "_floor_maps", lambda fid: {"maps": {k: str(v) for k, v in maps.items()}, "size_m": 2.0})
    monkeypatch.setattr(wb, "_texture", lambda s, out, size: ((out / (Path(s).stem + ".webp")).write_bytes(b"W"), Path(s).stem + ".webp")[1])
    monkeypatch.setattr(wb, "_sky", lambda lighting, out: {"hdr": "sky.hdr", "background": "sky.webp"})
    g = _game()
    g["arena"]["props"] = [{"model": str(src), "at": [3, 4, 0], "yaw": 90, "scale": 1.2},
                           {"model": str(src), "at": [-3, 4, 0]}]
    arena = wb.pack_arena(g, tmp_path, tmp_path / "out")
    assert arena["radius"] == 9 and arena["lighting"] == "golden"
    assert arena["props"] == [{"glb": "zjj_temple.glb", "at": [3, 4, 0], "yaw": 90, "scale": 1.2},
                              {"glb": "zjj_temple.glb", "at": [-3, 4, 0], "yaw": 0, "scale": 1.0}]
    assert (tmp_path / "out/zjj_temple.glb").read_bytes() == b"GLB"
    assert arena["floor"]["size_m"] == 2.0 and arena["floor"]["diff"].endswith(".webp")
    g["arena"]["props"][0]["model"] = str(tmp_path / "nope.glb")
    with pytest.raises(wb.BrawlerSpecError, match="nope.glb"):
        wb.pack_arena(g, tmp_path, tmp_path / "out")


def test_the_example_game_is_valid():
    wb.validate(json.loads((REPO_ROOT / "kits/web/specs/brawler.json").read_text(encoding="utf-8")))


def test_brawler_is_a_web_kind_with_its_own_gate():
    from cli import web_commands
    from factory.pipelines import web_game

    assert "brawler" in web_game.KINDS
    g = copy.deepcopy(_game())
    web_game.validate(g)  # routed to web_brawler
    assert web_commands.CHECKS["brawler"] == "brawler/check.mjs"
    assert (REPO_ROOT / "kits/web/brawler/check.mjs").is_file() and (REPO_ROOT / "kits/web/brawler/main.js").is_file()


def test_a_move_may_lead_into_a_follow_up():
    g = _game()
    g["movesets"]["hero"]["rush"]["then"] = "rush_end"
    g["movesets"]["hero"]["rush_end"] = {k: v for k, v in _move("tide_final", "", "follow").items() if k != "input"}
    wb.validate(g)
    g["movesets"]["hero"]["rush"]["then"] = "nothing"
    with pytest.raises(wb.BrawlerSpecError, match="then"):
        wb.validate(g)
    g = _game()
    g["movesets"]["hero"]["lone"] = {k: v for k, v in _move("jab", "", "follow").items() if k != "input"}
    with pytest.raises(wb.BrawlerSpecError, match="lone"):
        wb.validate(g)  # nothing leads into it


def _street() -> dict:
    g = _game()
    g["arena"] = {
        "style": "street", "lighting": "neon", "floor": "concrete_floor_worn_001", "bounds": [13, 9],
        "yard": [17, 20],
        "props": [{"model": "a.glb", "at": [0, 6, 0], "glow": "#ff2bd6", "glow_power": 5, "cast": False}],
        "lights": [{"at": [-6, 2, 3], "color": "#ff2bd6", "power": 30, "range": 12, "streak": True}],
        "cables": [[-8, 0, 6, 8, 2, 7, 0.8]],
        "steam": [[-7, 1, 1.1]],
        "rain": 1.0,
    }
    return g


def test_a_street_arena_is_a_rectangle_with_lights():
    wb.validate(_street())


@pytest.mark.parametrize("key, value, words", [
    ("style", "beach", "style"),
    ("bounds", [3, 9], "bounds"),
    ("bounds", 9, "bounds"),
    ("lights", [{"at": [0, 0], "color": "#fff", "power": 3}], "lights"),
    ("lights", [{"at": [0, 0, 3], "color": "pink", "power": 3}], "color"),
    ("lights", [{"at": [0, 0, 3], "color": "#ffffff", "power": 0}], "power"),
    ("lights", [{"at": [0, 0, 3], "color": "#ffffff", "power": 1}] * 13, "12"),
    ("lights", [{"at": [0, 0, 3], "color": "#ffffff", "power": 1}] * 6, "real lights"),
    ("lights", [{"at": [0, 0, 3], "color": "#ffffff", "power": 1, "light": "no"}], "light"),
    ("cables", [[0, 0, 6, 1, 1]], "cables"),
    ("steam", [[0, 0]], "steam"),
    ("rain", 3, "rain"),
])
def test_a_bad_street_value_is_named(key, value, words):
    g = _street()
    g["arena"][key] = value
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(g)


def test_a_street_needs_no_radius_and_a_glow_must_be_a_colour():
    g = _street()
    assert "radius" not in g["arena"]
    g["arena"]["props"][0]["glow"] = "hot"
    with pytest.raises(wb.BrawlerSpecError, match="glow"):
        wb.validate(g)


def test_a_street_is_packed_with_its_lights_cables_and_glowing_props(tmp_path, monkeypatch):
    src = tmp_path / "a.glb"
    src.write_bytes(b"GLB")
    monkeypatch.setattr(wb, "_web_glb", lambda a, b: b.write_bytes(a.read_bytes()))
    monkeypatch.setattr(wb, "_floor_maps", lambda fid: {"maps": {k: str(src) for k in ("diff", "nor", "arm")}, "size_m": 2.0})
    monkeypatch.setattr(wb, "_texture", lambda s, out, size: "t.webp")
    monkeypatch.setattr(wb, "_sky", lambda lighting, out: {"hdr": "sky.hdr", "background": "sky.webp"})
    g = _street()
    arena = wb.pack_arena(g, tmp_path, tmp_path / "out")
    assert arena["style"] == "street" and arena["bounds"] == [13, 9] and arena["yard"] == [17, 20]
    assert arena["props"] == [{"glb": "a.glb", "at": [0, 6, 0], "yaw": 0, "scale": 1.0, "glow": "#ff2bd6", "glow_power": 5, "cast": False}]
    assert arena["lights"] == g["arena"]["lights"] and arena["cables"] == g["arena"]["cables"]
    assert arena["steam"] == [[-7, 1, 1.1]] and arena["rain"] == 1.0
    assert arena["wet"] is True  # a street is wet unless it says otherwise
    g["arena"]["wet"] = False  # a dry street by day: no puddles
    assert wb.pack_arena(g, tmp_path, tmp_path / "out")["wet"] is False
    g["arena"]["wet"] = "no"
    with pytest.raises(wb.BrawlerSpecError, match="wet"):
        wb.validate(g)


def test_a_street_may_pull_the_camera_back_within_reason(tmp_path, monkeypatch):
    g = _street()
    g["arena"]["camera"] = {"distance": 13, "pitch": 52}
    wb.validate(g)
    # a side-scrolling chapter looks from low down, at chest height, so the street's buildings fill the back
    g["arena"]["camera"] = {"distance": 13, "pitch": 18, "lift": 1.8}
    wb.validate(g)
    for bad in ({"distance": 40}, {"pitch": 89}, {"pitch": 10}, {"lift": 4}, {"zoom": 2}):
        g["arena"]["camera"] = bad
        with pytest.raises(wb.BrawlerSpecError, match="camera"):
            wb.validate(g)
    src = tmp_path / "a.glb"
    src.write_bytes(b"GLB")
    monkeypatch.setattr(wb, "_web_glb", lambda a, b: b.write_bytes(a.read_bytes()))
    monkeypatch.setattr(wb, "_floor_maps", lambda fid: {"maps": {k: str(src) for k in ("diff", "nor", "arm")}, "size_m": 2.0})
    monkeypatch.setattr(wb, "_texture", lambda s, out, size: "t.webp")
    monkeypatch.setattr(wb, "_sky", lambda lighting, out: {"hdr": "sky.hdr", "background": "sky.webp"})
    g["arena"]["camera"] = {"distance": 13}
    assert wb.pack_arena(g, tmp_path, tmp_path / "out")["camera"] == {"distance": 13}


def test_still_props_that_cast_no_shadow_are_baked_into_one_model(tmp_path, monkeypatch):
    """A street's walls are hundreds of module copies: baked into one model they draw in a handful of calls."""
    src = tmp_path / "wall.glb"
    src.write_bytes(b"GLB")
    sign = tmp_path / "sign.glb"
    sign.write_bytes(b"SIGN")
    monkeypatch.setattr(wb, "_web_glb", lambda a, b: b.write_bytes(a.read_bytes()))
    monkeypatch.setattr(wb, "_floor_maps", lambda fid: {"maps": {k: str(src) for k in ("diff", "nor", "arm")}, "size_m": 2.0})
    monkeypatch.setattr(wb, "_texture", lambda s, out, size: "t.webp")
    monkeypatch.setattr(wb, "_sky", lambda lighting, out: {"hdr": "sky.hdr", "background": "sky.webp"})
    baked = []

    def fake_bake(rows, dst):
        baked.append(rows)
        dst.write_bytes(b"BAKED")
    monkeypatch.setattr(wb, "bake_static", fake_bake)
    g = _street()
    g["arena"]["props"] = [
        {"model": str(src), "at": [0, 6, 0], "yaw": 90, "cast": False},
        {"model": str(src), "at": [3.6, 6, 0], "yaw": 90, "cast": False},
        {"model": str(sign), "at": [0, 6, 3], "glow": "#ff2bd6", "cast": False},
        {"model": str(sign), "at": [1, 1, 0]},
    ]
    arena = wb.pack_arena(g, tmp_path, tmp_path / "out")
    assert [r["at"] for r in baked[0]] == [[0, 6, 0], [3.6, 6, 0]]
    assert baked[0][0]["model"] == src and baked[0][0]["yaw"] == 90 and baked[0][0]["scale"] == 1.0
    assert arena["static"] == "arena_static.glb" and (tmp_path / "out/arena_static.glb").read_bytes() == b"BAKED"
    assert [p["glb"] for p in arena["props"]] == ["sign.glb", "sign.glb"]
    # the same rows from the same files: not baked again; models no row uses any more are swept out
    (tmp_path / "out/old_wall.glb").write_bytes(b"OLD")
    wb.pack_arena(g, tmp_path, tmp_path / "out")
    assert len(baked) == 1
    assert not (tmp_path / "out/old_wall.glb").exists() and (tmp_path / "out/sign.glb").exists()


def test_the_hit_sparks_are_packed_from_the_library(tmp_path, monkeypatch):
    lib = tmp_path / "lib"
    lib.mkdir()

    def fake(ref, project):
        p = lib / ref.split("/")[-1]
        p.write_bytes(b"png")
        return p

    monkeypatch.setattr(wb, "resolve_ref", fake)
    got = wb.pack_hit_fx(tmp_path / "out")
    assert set(got) == set(wb.HIT_FX)
    for name, url in got.items():
        assert url == f"./assets/fx/{name}.png"
        assert (tmp_path / "out" / f"{name}.png").read_bytes() == b"png"


def test_blows_sound_like_recorded_punches():
    # every tier of blow is a hit layered (fight_sfx.HITS) from punches recorded for it, carved from a bought pack by
    # kits/web/specs/brawler_carve.json; a block plays a recorded blocked punch. No sword impacts and no slap on a
    # blow: the user heard "a sharp high-frequency hiss" on a heavy punch, and the slap carried 34-64% of its energy
    # over 4 kHz (fight_sfx closes every hit at 4 kHz)
    import json
    from factory.workers import fight_sfx
    carve = json.loads((Path(__file__).resolve().parent.parent / "kits/web/specs/brawler_carve.json").read_text())
    for tier in ("light", "medium", "heavy", "crit"):
        assert wb.SOUNDS[tier] == f"hit_{tier}", tier
        assert tier in fight_sfx.HITS, tier
        for take, *_ in fight_sfx.HITS[tier]["layers"]:
            assert take in carve, (tier, take)
            assert "slap" not in carve[take] and "sword" not in carve[take].lower(), (tier, take)
    assert carve[wb.SOUNDS["block"]].startswith("punch_blocked")
    # the heavier, the deeper: heavy and finisher are built on the huge distorted punch, not the crisp gritty one
    assert fight_sfx.HITS["heavy"]["layers"][0][0] == fight_sfx.HITS["crit"]["layers"][0][0] == "punch_huge"
    assert carve["punch_huge"].startswith("punch_heavy_huge")
    # a fireball landing is a bright magic burst (no body thud under it), carved from the bought spell pack
    magic = json.loads((Path(__file__).resolve().parent.parent / "kits/web/specs/brawler_magic_carve.json").read_text())
    assert magic[wb.SOUNDS["ki_hit"]].startswith("Magic_Explosion_5")


def _level() -> dict:
    return {"name": "Lane", "start": [0, 2], "route": [[0, 0], [0, 60], [20, 80]],
            "walk": [{"route": True, "width": 8}, {"circle": [20, 80], "r": 10}, {"rect": [4, 28, 14, 36]},
                     {"path": [[0, 30], [-12, 40]], "width": 4}],
            "encounters": [{"name": "Market", "at": [0, 20], "r": 8,
                            "enemies": [{"fighter": "thug", "count": 2}], "boon": True},
                           {"name": "Plaza", "at": [20, 80], "r": 9, "boss": "thug"}]}


def test_a_chapter_level_needs_no_waves():
    g = _game()
    del g["waves"]
    g["level"] = _level()
    wb.validate(g)


@pytest.mark.parametrize("path,value,words", [
    (("route",), [[0, 0]], "route"),
    (("start",), [0], "start"),
    (("walk", 0), {"width": 8}, "walk"),
    (("walk", 1, "r"), 0, "walk"),
    (("walk", 3, "width"), 0, "walk"),
    (("encounters",), [], "encounters"),
    (("encounters", 0, "at"), [1], "at"),
    (("encounters", 0, "ring"), 10, "open"),  # fights are no longer ringed in: a stale ring is named, not ignored
    (("encounters", 0, "r"), 40, "r"),
    (("encounters", 1, "boss"), "ghost", "ghost"),
    (("encounters", 0, "from"), [[1]], "from"),
    (("recover",), 2, "recover"),
])
def test_a_bad_level_value_is_named(path, value, words):
    g = _game()
    del g["waves"]
    g["level"] = _level()
    node = g["level"]
    for k in path[:-1]:
        node = node[k]
    node[path[-1]] = value
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(g)


def test_a_game_needs_waves_or_a_level():
    g = _game()
    del g["waves"]
    with pytest.raises(wb.BrawlerSpecError, match="waves"):
        wb.validate(g)


def test_a_chapter_keeps_its_still_props_as_copies_not_one_baked_model(tmp_path, monkeypatch):
    """A 200 m chapter baked whole would be millions of vertices drawn every frame: its props stay instanced copies,
    which the runtime groups by stretch of ground so the ones out of view are skipped."""
    src = tmp_path / "wall.glb"
    src.write_bytes(b"GLB")
    monkeypatch.setattr(wb, "_web_glb", lambda a, b: b.write_bytes(a.read_bytes()))
    monkeypatch.setattr(wb, "_floor_maps", lambda fid: {"maps": {k: str(src) for k in ("diff", "nor", "arm")}, "size_m": 2.0})
    monkeypatch.setattr(wb, "_texture", lambda s, out, size: "t.webp")
    monkeypatch.setattr(wb, "_sky", lambda lighting, out: {"hdr": "sky.hdr", "background": "sky.webp"})
    monkeypatch.setattr(wb, "bake_static", lambda rows, dst: pytest.fail("a chapter is not baked"))
    g = _street()
    del g["waves"]
    g["level"] = _level()
    g["arena"]["props"] = [{"model": str(src), "at": [0, 6, 0], "yaw": 90, "cast": False},
                           {"model": str(src), "at": [0, 90, 0], "cast": False}]
    arena = wb.pack_arena(g, tmp_path, tmp_path / "out")
    assert "static" not in arena
    assert [(p["glb"], p["cast"]) for p in arena["props"]] == [("wall.glb", False), ("wall.glb", False)]


def test_a_chapter_may_hang_many_lamps_lit_a_few_at_a_time():
    g = _street()
    del g["waves"]
    g["level"] = _level()
    g["arena"]["lights"] = [{"at": [0, i * 4, 3], "color": "#ff2bd6", "power": 20} for i in range(60)]
    wb.validate(g)
    g["arena"]["lights"] = [{"at": [0, i, 3], "color": "#ff2bd6", "power": 20} for i in range(wb.MAX_CHAPTER_LIGHTS + 1)]
    with pytest.raises(wb.BrawlerSpecError, match="lights"):
        wb.validate(g)


def test_a_street_may_stand_solid_blocks_behind_its_fronts(tmp_path, monkeypatch):
    """Building fronts are thin shells: a block of building behind each throws a solid shadow and gives a roof."""
    src = tmp_path / "a.glb"
    src.write_bytes(b"GLB")
    monkeypatch.setattr(wb, "_web_glb", lambda a, b: b.write_bytes(a.read_bytes()))
    monkeypatch.setattr(wb, "_floor_maps", lambda fid: {"maps": {k: str(src) for k in ("diff", "nor", "arm")}, "size_m": 2.0})
    monkeypatch.setattr(wb, "_texture", lambda s, out, size: "t.webp")
    monkeypatch.setattr(wb, "_sky", lambda lighting, out: {"hdr": "sky.hdr", "background": "sky.webp"})
    g = _street()
    g["arena"]["blocks"] = [[-9, 6, 9, 12, 15]]
    wb.validate(g)
    assert wb.pack_arena(g, tmp_path, tmp_path / "out")["blocks"] == [[-9, 6, 9, 12, 15]]
    for bad in ([[0, 0, 1, 1]], [[0, 0, 1, 1, 0]], "x"):
        g["arena"]["blocks"] = bad
        with pytest.raises(wb.BrawlerSpecError, match="blocks"):
            wb.validate(g)


def test_the_special_button_picks_a_move_by_its_assist():
    """SP (kits/web/brawler/inputs.js assisted): "5" alone, "6" toward, "4" away, "2" crouching for a super."""
    g = _game()
    g["movesets"]["hero"]["palm"]["assist"] = "5"
    g["movesets"]["hero"]["rush"]["assist"] = "2"
    wb.validate(g)
    for bad, words in (("9", "assist"), ("5x", "assist")):
        g["movesets"]["hero"]["palm"]["assist"] = bad
        with pytest.raises(wb.BrawlerSpecError, match=words):
            wb.validate(g)
    g = _game()
    g["movesets"]["hero"]["palm"]["assist"] = "2"
    with pytest.raises(wb.BrawlerSpecError, match="super"):
        wb.validate(g)
    g = _game()
    g["movesets"]["hero"]["jab"]["assist"] = "5"
    with pytest.raises(wb.BrawlerSpecError, match="special"):
        wb.validate(g)
    g = _game()
    g["movesets"]["hero"]["palm"]["assist"] = "5"
    g["movesets"]["hero"]["wheel"] = _move("gale_wheel", "214K", "special", assist="5")
    with pytest.raises(wb.BrawlerSpecError, match="same assist"):
        wb.validate(g)


def test_a_prop_that_breaks_stays_a_copy_and_keeps_its_break(tmp_path, monkeypatch):
    """"break" (kits/web/brawler/breakables.js): a crate the fighters can smash is never baked into the still model."""
    src = tmp_path / "crate.glb"
    src.write_bytes(b"GLB")
    monkeypatch.setattr(wb, "_web_glb", lambda a, b: b.write_bytes(a.read_bytes()))
    monkeypatch.setattr(wb, "_floor_maps", lambda fid: {"maps": {k: str(src) for k in ("diff", "nor", "arm")}, "size_m": 2.0})
    monkeypatch.setattr(wb, "_texture", lambda s, out, size: "t.webp")
    monkeypatch.setattr(wb, "_sky", lambda lighting, out: {"hdr": "sky.hdr", "background": "sky.webp"})
    monkeypatch.setattr(wb, "bake_static", lambda rows, dst: dst.write_bytes(b"BAKED"))
    g = _street()
    crate = {"hp": 20, "r": 0.45, "h": 0.9, "drop": "bun", "color": "#8a6a45"}
    g["arena"]["props"] = [{"model": str(src), "at": [1, 1, 0], "cast": False, "break": crate}]
    wb.validate(g)
    arena = wb.pack_arena(g, tmp_path, tmp_path / "out")
    assert arena["props"][0]["break"] == crate and not arena.get("static")


@pytest.mark.parametrize("bad", [{"hp": 0}, {"hp": "x"}, {"r": 5}, {"h": 0}, {"drop": "gold"}, {"color": "brown"}, {"size": 1}, "yes"])
def test_a_break_entry_is_checked(bad):
    g = _street()
    g["arena"]["props"] = [{"model": "crate.glb", "at": [1, 1, 0], "break": bad}]
    with pytest.raises(wb.BrawlerSpecError, match="break"):
        wb.validate(g)


@pytest.mark.parametrize("size,ok", [(0.9, True), (1.1, True), (0.5, False), (1.5, False), ("big", False)])
def test_a_fighter_may_be_a_little_smaller_or_bigger(size, ok):
    """"size": a weak thug a head shorter than the enforcers (kits/web/brawler/sim.js spawn: reach and head scale too)."""
    g = _game()
    g["fighters"][next(k for k in g["fighters"] if k != g["player"])]["size"] = size
    if ok:
        wb.validate(g)
    else:
        with pytest.raises(wb.BrawlerSpecError, match="size"):
            wb.validate(g)


def _scened(scenes):
    g = _game()
    del g["waves"]
    g["level"] = {**_level(), "scenes": scenes}
    return g


def test_a_chapter_may_have_scenes():
    """level.scenes (kits/web/brawler/scenes.js): lines at the start, as a group comes, after it falls."""
    hero = _game()["player"]
    wb.validate(_scened({"start": [{"who": "narrator", "say": "Dawn."}, {"who": hero, "as": "金", "say": "Go."}],
                         "meet:0": [{"who": hero, "say": "You."}], "after:1": [{"who": "narrator", "say": "End."}]}))


@pytest.mark.parametrize("scenes,words", [
    ({"later": [{"who": "narrator", "say": "x"}]}, "later"),
    ({"meet:9": [{"who": "narrator", "say": "x"}]}, "meet:9"),
    ({"start": []}, "start"),
    ({"start": [{"who": "nobody", "say": "x"}]}, "nobody"),
    ({"start": [{"who": "narrator", "say": ""}]}, "say"),
    ({"start": [{"who": "narrator", "say": "x", "voice": 1}]}, "voice"),
    ([], "scenes"),
])
def test_scenes_are_checked(scenes, words):
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(_scened(scenes))


def _foe(g):
    return g["fighters"][next(k for k in g["fighters"] if k != g["player"])]


def test_a_boss_may_hold_an_iron_umbrella_and_have_phases():
    """"shield" and "phases" (kits/web/brawler/umbrella.js): the iron-umbrella old man of the prologue."""
    g = _game()
    _foe(g)["shield"] = {"arc": 140, "breaks": 6, "rest": 120}
    _foe(g)["phases"] = [{"below": 0.5, "hazard": {"every": 150, "warn": 60, "r": 1.3, "damage": 60}}]
    wb.validate(g)


@pytest.mark.parametrize("key,value,words", [
    ("shield", {"arc": 400, "breaks": 6, "rest": 120}, "shield.arc"),
    ("shield", {"arc": 140, "breaks": 0, "rest": 120}, "shield.breaks"),
    ("shield", {"arc": 140, "breaks": 6, "rest": 120, "spin": 1}, "shield"),
    ("shield", 1, "shield"),
    ("phases", [{"below": 1.5}], "phases"),
    ("phases", [{"below": 0.5, "hazard": {"every": 5, "warn": 60, "r": 1.3, "damage": 60}}], "every"),
    ("phases", [{"below": 0.5, "hazard": {"every": 150, "warn": 60, "r": 1.3}}], "damage"),
    ("phases", [{"below": 0.3}, {"below": 0.6}], "phases"),
    ("phases", {}, "phases"),
])
def test_umbrella_and_phases_are_checked(key, value, words):
    g = _game()
    _foe(g)[key] = value
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(g)


def _two_heroes() -> dict:
    """A second playable hero (user, 2026-12: a woman fighter to choose, with her own moves)."""
    g = _game()
    g["fighters"]["yan"] = {"char": "hero", "name": "Yan", "hp": 1000, "walk": 2.6, "run": 5.8, "moves": "yan", "call": "燕"}
    g["movesets"]["yan"] = copy.deepcopy(g["movesets"]["hero"])
    g["heroes"] = ["jin", "yan"]
    return g


def test_a_game_may_offer_heroes_to_choose():
    wb.validate(_two_heroes())


@pytest.mark.parametrize("heroes,words", [
    ([], "heroes"),
    ("jin", "heroes"),
    (["jin", "nobody"], "nobody"),
    (["yan"], "player"),
    (["jin", "jin"], "twice"),
])
def test_heroes_are_checked(heroes, words):
    g = _two_heroes()
    g["heroes"] = heroes
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(g)


def test_every_hero_needs_a_special_and_a_super():
    g = _two_heroes()
    g["movesets"]["yan"] = {"jab": _move("jab", "LP")}
    with pytest.raises(wb.BrawlerSpecError, match="yan"):
        wb.validate(g)


def test_a_fighters_call_is_a_short_name():
    g = _two_heroes()
    g["fighters"]["yan"]["call"] = " "
    with pytest.raises(wb.BrawlerSpecError, match="call"):
        wb.validate(g)


def _two_hero_scenes(line: dict) -> dict:
    g = _two_heroes()
    del g["waves"]
    g["level"] = {**_level(), "scenes": {"start": [line]}}
    return g


def test_a_scene_line_may_have_words_for_another_hero():
    """by: what the line says when that hero plays (the thugs call a woman 丫头, not 小子)."""
    wb.validate(_two_hero_scenes({"who": "thug", "say": "小子，交钱。", "by": {"yan": "丫头，交钱。"}}))


@pytest.mark.parametrize("by,words", [
    ({"thug": "x"}, "thug"),
    ({"yan": ""}, "by.yan"),
    ("x", "by"),
])
def test_scene_by_is_checked(by, words):
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(_two_hero_scenes({"who": "thug", "say": "x", "by": by}))


# ---- a street that lives, and scenes shot like a film --------------------------------------------------------------

def _living(**arena) -> dict:
    g = _street()
    g["arena"].update(arena)
    return g


def test_a_street_may_live():
    wb.validate(_living(
        lighting="sunset", wet="puddles", shafts=[[4, 0, 2, 1]], shade=[[0, -12, 8, 6, -8, 12]],
        alive=[{"kind": "sign", "at": [1, 5, 4], "text": "凉茶", "size": [0.8, 1.6]}, {"kind": "pigeons", "at": [3, 0], "n": 6},
               {"kind": "washing", "at": [0, 5, 6], "to": [4, 5, 6]}],
        crowd=[{"who": "granny01", "at": [2, 4], "do": "talk"}, {"who": "man_33", "at": [2, 4], "do": "walk", "path": [[2, 4], [8, 4]]}]))


@pytest.mark.parametrize("arena, words", [
    ({"alive": [{"kind": "dragon", "at": [0, 0]}]}, "kind must be one of"),
    ({"alive": [{"kind": "sign", "at": [0, 0, 3], "size": [1, 1]}]}, "needs text"),
    ({"alive": [{"kind": "washing", "at": [0, 0, 3], "to": "there"}]}, "to is a point"),
    ({"crowd": [{"who": "granny01"}]}, "needs who"),
    ({"crowd": [{"who": "granny01", "at": [0, 0], "do": "fly"}]}, "do must be one of"),
    ({"crowd": [{"who": "granny01", "at": [0, 0], "do": "walk"}]}, "needs path"),
    ({"shafts": [[1, 2]]}, "shafts"),
    ({"wet": "soaked"}, "puddles"),
    ({"seen": 400}, "seen"),
])
def test_what_lives_in_a_street_is_checked(arena, words):
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(_living(**arena))


def test_the_crowd_is_packed_with_the_motions_of_its_kinds(tmp_path, monkeypatch):
    lib = tmp_path / "lib"
    lib.mkdir()

    def source(ref, project):
        f = lib / ref.rsplit("/", 1)[-1]
        f.write_bytes(b"glb")
        return f

    monkeypatch.setattr(wb, "_source", source)
    out = tmp_path / "crowd"
    out.mkdir()
    (out / "old.glb").write_bytes(b"x")
    assert wb.pack_crowd({"crowd": [{"who": "granny01"}, {"who": "child01_m"}, {"who": "granny01"}]}, tmp_path, out) == 2
    assert sorted(f.name for f in out.iterdir()) == ["child01_m.glb", "clips_boy.glb", "clips_girl.glb", "granny01.glb"]


def test_a_gas_bottle_is_checked():
    g = _living()
    g["arena"]["props"] = [{"model": "lib:props/x.glb", "at": [0, 0, 0], "tint": "#d9b48a", "break": {"hp": 20, "boom": {"r": 2.5, "damage": 150}}}]
    wb.validate(g)
    g["arena"]["props"][0]["break"]["boom"]["r"] = 50
    with pytest.raises(wb.BrawlerSpecError, match="boom.r"):
        wb.validate(g)


def _film(line: dict) -> dict:
    g = _scened({"start": [line]})
    g["panels"] = {"rain": "rain.png"}
    return g


def test_a_scene_may_be_shot_like_a_film():
    wb.validate(_film({"who": "npc", "as": "四婆", "say": "趁热。", "shot": {"on": "hero", "from": [1, -2, 1.5], "to": [0, -2, 1.5], "look": [0, 0, 1.4]},
                       "act": {"hero": "act_stand"}, "panel": "rain", "cue": "rain"}))
    wb.validate(_film({"who": "narrator", "say": "", "wait": 2.5, "panel": ""}))


@pytest.mark.parametrize("line, words", [
    ({"who": "narrator", "say": ""}, "say"),  # no words and no length
    ({"who": "narrator", "say": "x", "wait": 90}, "wait"),
    ({"who": "narrator", "say": "x", "panel": "snow"}, "not in panels"),
    ({"who": "narrator", "say": "x", "shot": {"from": [1, 2]}}, "shot"),
    ({"who": "narrator", "say": "x", "shot": {"from": [1, 2, 3], "on": "nobody"}}, "shot.on"),
    ({"who": "narrator", "say": "x", "act": {"nobody": "wave"}}, "act.nobody"),
])
def test_a_film_line_is_checked(line, words):
    with pytest.raises(wb.BrawlerSpecError, match=words):
        wb.validate(_film(line))


def test_a_line_stays_as_long_as_its_voice_or_its_reading(tmp_path, monkeypatch):
    voices = tmp_path / "voice"
    voices.mkdir()
    (voices / "start_00.mp3").write_bytes(b"x")
    monkeypatch.setattr(wb, "_seconds", lambda path: 3.0)
    g = _scened({"start": [{"who": "narrator", "say": "那年，雨下得很大。", "voice_as": "tie"}, {"who": "narrator", "say": "一二三四", "cue": "rain"}, {"who": "narrator", "say": "old"}]})
    g["level"]["voices"] = str(voices)
    lines = wb.pack_film(g, tmp_path / "assets")["level"]["scenes"]["start"]
    assert lines[0]["voice"]["url"] == "./assets/voice/start_00.mp3" and lines[0]["hold"] == round((3.0 + wb.AFTER) * 60)
    assert "voice" not in lines[1] and lines[1]["hold"] == round((1.0 + 4 * wb.READ_CJK) * 60)
    assert "hold" not in lines[2]  # a plain line waits for the button


@pytest.mark.parametrize("pace", [0.2, 3, "slow", True])
def test_the_pace_of_the_fight_is_checked(pace):
    g = _street()
    g["pace"] = 0.9
    wb.validate(g)
    g["pace"] = pace
    with pytest.raises(wb.BrawlerSpecError, match="pace"):
        wb.validate(g)


def test_a_string_of_clips_and_a_flowing_move_are_checked():
    game, baked = _game(), _baked()
    who = next(iter(game["fighters"].values()))
    move = next(m for m in game["movesets"][who["moves"]].values() if m["kind"] == "normal")
    wb._check_move("m", {**move, "clips": [move["clip"], "other"], "flow": True})
    for bad in ({"clips": [move["clip"]]}, {"clips": ["other", move["clip"]]}, {"flow": 1}):
        with pytest.raises(wb.BrawlerSpecError, match=next(iter(bad))):
            wb._check_move("m", {**move, **bad})
    move["clips"] = [move["clip"], "nowhere"]
    with pytest.raises(wb.BrawlerSpecError, match="nowhere"):
        wb.check_moves(game, baked)
