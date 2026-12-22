"""Finding the blows in a bare-handed fighting clip (factory/workers/strikes.py, used by char_blender.py)."""
import numpy as np
import pytest

from factory.workers import strikes

FPS = 30


def _jabs(times, n=36, chest=1.35):
    """Two fists: each listed time is a jab by alternate hands, out 0.45 m in 3 frames and back in 3."""
    left = np.tile([0.15, 0.2, chest], (n, 1)).astype(float)
    right = np.tile([0.15, -0.2, chest], (n, 1)).astype(float)
    for k, t in enumerate(times):
        hand = left if k % 2 == 0 else right
        for i, d in enumerate([0.15, 0.3, 0.45, 0.3, 0.15, 0.0]):
            hand[t + i, 0] += d
    return {"lfist": left.tolist(), "rfist": right.tolist()}


def test_a_retracting_hand_is_not_a_blow():
    # one-two-one, 7 frames apart: while one hand comes back the other goes out, so plain speed never drops
    limbs = _jabs([4, 11, 18])
    wins = strikes.find_blows(limbs, FPS)
    assert len(wins) == 3
    assert [w[0] for w in wins] == sorted(w[0] for w in wins)
    assert [strikes.striker(limbs, a, b) for a, b in wins] == ["lfist", "rfist", "lfist"]


def test_the_blow_is_the_way_out_not_the_way_back():
    limbs = _jabs([10])
    (a, b), = strikes.find_blows(limbs, FPS)
    assert 9 <= a <= 11 and 11 <= b <= 14  # the 3 frames out, not the 3 back


def test_a_still_clip_has_no_blow():
    limbs = {"lfist": [[0.2, 0.2, 1.3]] * 20, "rfist": [[0.2, -0.2, 1.3]] * 20}
    assert strikes.find_blows(limbs, FPS) == []


def test_a_kick_counts_from_the_hips():
    n = 30
    foot = np.tile([0.0, 0.1, 0.05], (n, 1)).astype(float)
    for i, (x, z) in enumerate([(0.2, 0.3), (0.45, 0.6), (0.7, 0.9), (0.75, 0.95), (0.5, 0.6), (0.2, 0.2)]):
        foot[12 + i] = [x, 0.1, z]
    limbs = {"rfoot": foot.tolist(), "lfoot": np.tile([0.0, -0.1, 0.05], (n, 1)).tolist()}
    wins = strikes.find_blows(limbs, FPS)
    assert len(wins) == 1 and strikes.striker(limbs, *wins[0]) == "rfoot"


def test_reach_and_lowest_point_of_a_blow():
    limbs = _jabs([10])
    hit = strikes.describe(limbs, 10, 13, FPS)
    assert hit["limb"] == "lfist" and hit["reach"] == pytest.approx(np.hypot(0.6, 0.2), abs=0.01)
    assert hit["low"] == pytest.approx(1.35, abs=0.01)


def test_a_blow_is_the_limb_reaching_out_from_its_shoulder_or_hip():
    # a combo clip that starts with the left hand still out: it comes back (no blow), then the right goes out, then
    # the left again. Measured from the guard pose the coming back would look like the blow.
    n = 30
    shoulder_l = np.tile([0.0, 0.2, 1.45], (n, 1))
    shoulder_r = np.tile([0.0, -0.2, 1.45], (n, 1))
    reach_l = [0.6, 0.6, 0.45, 0.3, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.35, 0.5, 0.65, 0.65] + [0.5] * 12
    reach_r = [0.2] * 6 + [0.35, 0.5, 0.65, 0.65, 0.5, 0.35, 0.2] + [0.2] * 17
    left = shoulder_l + np.array([[x, 0, -0.1] for x in reach_l])
    right = shoulder_r + np.array([[x, 0, -0.1] for x in reach_r])
    limbs = {"lfist": left.tolist(), "rfist": right.tolist()}
    roots = {"lfist": shoulder_l.tolist(), "rfist": shoulder_r.tolist()}
    wins = strikes.find_blows(limbs, FPS, roots=roots)
    assert [strikes.striker(limbs, a, b, roots) for a, b in wins] == ["rfist", "lfist"]
    assert wins[0][0] >= 5 and wins[1][0] >= 13


def test_a_named_limb_swinging_round_the_hip_is_found_by_its_speed():
    # a roundhouse: the straight leg swings in an arc about the hip, its length never changes
    n = 30
    hips = np.tile([0.0, 0.0, 0.95], (n, 1))
    ang = [0.0] * 10 + [0.3, 0.7, 1.1, 1.4, 1.5, 1.45, 1.2, 0.8, 0.4, 0.1] + [0.0] * 10
    foot = np.array([[0.9 * np.sin(a), -0.1, 0.95 - 0.9 * np.cos(a)] for a in ang])
    arm = np.tile([0.2, 0.2, 1.3], (n, 1)) + np.array([[0.004 * i, 0, 0] for i in range(n)])
    limbs = {"rfoot": foot.tolist(), "lfist": arm.tolist()}
    wins = strikes.find_blows({"rfoot": limbs["rfoot"]}, FPS, relative_to=hips.tolist())
    assert len(wins) == 1 and 9 <= wins[0][0] <= 12
    # the way back is as fast as the way out here: the blow is the first fast run, up to the top of the arc
    assert wins[0][1] <= 16


def test_a_spinning_kick_hits_each_time_the_foot_comes_round_in_front():
    """strikes.front_blows: a hurricane kick's foot circles the body; each pass in front is a blow of its own."""
    import math
    circle = [[math.cos(i * 2 * math.pi / 20), math.sin(i * 2 * math.pi / 20), 0.7] for i in range(50)]
    blows = strikes.front_blows(circle)
    assert len(blows) == 3  # frames 0-3, 17-23, 37-43, 57+ cut by the clip's end
    for a, b in blows:
        assert all(circle[i][0] > 0.5 for i in range(a, b))
    assert strikes.front_blows([[0.1, 0.0, 0.7]] * 10) == []


def test_a_flurry_seen_as_one_long_run_is_counted_as_its_punches():
    blows = strikes.flurry([[2, 4], [10, 52]], 6)
    assert len(blows) == 6 and blows[0][0] == 10 and blows[-1][1] <= 52
    assert all(a < b for a, b in blows) and all(x[1] < y[0] for x, y in zip(blows, blows[1:]))
    with pytest.raises(ValueError, match="do not fit"):
        strikes.flurry([[0, 9]], 6)


def test_a_blow_lands_at_full_stretch_not_on_its_way_or_back():
    out = [0.3, 0.3, 0.35, 0.5, 0.7, 0.85, 0.9, 0.9, 0.88, 0.7, 0.4, 0.3]
    a, b = strikes.landing(out, 2, 6, 2)
    assert (a, b) == (5, 8)
    assert strikes.landing([0.5] * 8, 2, 5, 2) == [2, 5]  # nothing stretches: left alone
    back = [0.3, 0.6, 0.9, 0.9, 0.7, 0.5, 0.3]
    assert strikes.landing(back, 1, 5, 1)[1] <= 3  # never while it comes home


def test_a_leg_swung_on_behind_is_not_out():
    root = [[0, 0, 1]] * 5
    tip = [[0.2, 0, 0.2], [0.6, 0, 0.9], [1.0, 0, 1.1], [0.2, 0.9, 1.0], [-0.9, 0.3, 0.6]]
    out = strikes.stretch(tip, root, 2)
    assert out.index(max(out)) == 2 and out[4] < 0


def test_an_uppercut_lands_on_its_way_up():
    out, high = [0.2, 0.4, 0.6, 0.7, 0.8], [0.8, 1.1, 1.4, 1.8, 2.1]
    a, b = strikes.landing(strikes.below(out, high), 0, 4, 1)
    assert high[a] <= strikes.HEAD and a == 2
    assert strikes.below([1, 2], [1.9, 2.0]) == [1, 2]
