"""Feet off the ground keep a shoe's shape: the ankle and toes may only bend so far from rest."""
import numpy as np
import pytest

from factory.workers import feet


def quat(axis, deg):
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    h = np.radians(deg) / 2
    return (np.cos(h), *(a * np.sin(h)))


def angle(q):
    return np.degrees(2 * np.arccos(min(1.0, abs(q[0]))))


def test_a_small_bend_is_kept():
    q = quat((1, 0, 0), 20)
    assert np.allclose(feet.limit(q, 30), q)


def test_a_big_bend_is_cut_to_the_limit_about_the_same_axis():
    q = feet.limit(quat((1, 2, 0), 80), 30)
    assert angle(q) == pytest.approx(30, abs=0.01)
    ax = np.array(q[1:]) / np.linalg.norm(q[1:])
    assert np.allclose(ax, np.array([1, 2, 0]) / np.sqrt(5))


def test_the_long_way_round_is_the_short_way():
    q = tuple(-v for v in quat((0, 0, 1), 70))
    assert angle(feet.limit(q, 30)) == pytest.approx(30, abs=0.01)


def test_weight_blends_from_the_clip_to_the_limit():
    q = quat((1, 0, 0), 80)
    assert np.allclose(feet.limit(q, 30, 0.0), q)
    assert angle(feet.limit(q, 30, 0.5)) == pytest.approx(55, abs=0.5)


@pytest.mark.parametrize("h,w", [(0.05, 0.0), (feet.LIFT[0], 0.0), (feet.LIFT[1], 1.0), (1.0, 1.0)])
def test_the_limit_comes_in_as_the_foot_leaves_the_floor(h, w):
    assert feet.weight(h) == pytest.approx(w)


def test_weight_is_smooth_between():
    lo, hi = feet.LIFT
    assert 0 < feet.weight((lo + hi) / 2) < 1


def test_limits_name_foot_and_toe_bones():
    assert set(feet.LIMITS) == {"Foot", "ToeBase"}
    assert feet.LIMITS["ToeBase"] < feet.LIMITS["Foot"] <= 35
