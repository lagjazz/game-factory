"""Fighting-game timing for a baked strike: startup, active, a hold at full extension, recovery."""
import pytest

from factory.workers import timing


def test_presets_are_fighting_game_frames():
    light, heavy = timing.frames("light"), timing.frames("heavy")
    assert light["startup"] < heavy["startup"] and light["recovery"] < heavy["recovery"]
    assert set(light) == {"startup", "active", "hold", "recovery"}


def test_frames_take_a_dict_and_reject_nonsense():
    assert timing.frames({"startup": 5, "active": 2, "hold": 1, "recovery": 9})["startup"] == 5
    with pytest.raises(ValueError):
        timing.frames("enormous")
    with pytest.raises(ValueError):
        timing.frames({"startup": 5})
    with pytest.raises(ValueError):
        timing.frames({"startup": -1, "active": 2, "hold": 1, "recovery": 9})


def test_plan_maps_each_phase_onto_its_source_part():
    # source: 30 frames, the blow goes out from frame 12 to frame 16
    src, win = timing.plan(30, 12, 16, {"startup": 8, "active": 4, "hold": 4, "recovery": 20}, fps=30)
    s, a, h = 4, 2, 2  # 60 Hz frames at 30 fps
    assert win == [s, s + a]
    assert src[0] == 0 and src[-1] == 29
    assert src[s] == pytest.approx(12) and src[s + a] == pytest.approx(16)
    assert all(x <= y for x, y in zip(src, src[1:]))  # time never runs back
    held = src[s + a : s + a + h + 1]
    assert max(held) - min(held) <= 1.0  # the hold barely moves: the limb stays out
    assert len(src) == s + a + h + 10 + 1


def test_plan_keeps_at_least_one_frame_per_phase():
    src, win = timing.plan(20, 5, 9, {"startup": 1, "active": 1, "hold": 0, "recovery": 1}, fps=30)
    assert win[1] - win[0] >= 1 and win[0] >= 1
    assert src[-1] == 19


def test_plan_rejects_a_window_outside_the_clip():
    with pytest.raises(ValueError):
        timing.plan(10, 6, 12, timing.frames("light"), fps=30)


def test_back_is_where_the_limb_starts_home():
    reach = [0.5, 0.3, 0.1, 0.7, 0.8, 0.8, 0.84, 0.83, 0.8, 0.7, 0.6, 0.5]
    assert timing.back(reach, 4) == 9  # still out (0.8+) through frame 8; frame 9 has come a quarter of the way back
    assert timing.back([0.2, 0.9, 0.2], 1) == 2
    assert timing.back([0.2, 0.9, 0.9], 1) == 2  # never comes back: the end of the clip


def test_plan_squeezes_a_long_extension_into_the_hold():
    t = {"startup": 10, "active": 4, "hold": 4, "recovery": 20}
    src, win = timing.plan(30, 8, 12, t, fps=30, back=24)
    held = src[win[1] : win[1] + 3]
    assert held[0] == pytest.approx(12) and held[-1] == pytest.approx(24)  # the source's 12 frames out pass in the hold
    assert src[win[1] + 2 :][0] == pytest.approx(24) and src[-1] == 29


def test_the_flow_never_jolts():
    t = timing.frames("heavy")
    src, win = timing.plan(60, 24, 30, t, fps=60, back=36)
    speed = [b - a for a, b in zip(src, src[1:])]
    assert min(speed) >= 0
    top = max(speed)
    # straight pieces went from the wind-up's pace to the blow's in one frame; now no frame changes pace by half the top
    assert max(abs(b - a) for a, b in zip(speed, speed[1:])) < 0.5 * top
    assert src[win[0]] == pytest.approx(24) and src[win[1]] == pytest.approx(30)
    assert speed[-1] < speed[-6]  # it settles into the guard
