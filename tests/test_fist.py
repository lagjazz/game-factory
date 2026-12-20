"""A closed fist from the rest pose: each finger joint bends toward the palm about its own axis."""
import numpy as np
import pytest

from factory.workers import fist


def rot(axis, ang):
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(ang) * k + (1 - np.cos(ang)) * k @ k


# a T-pose: left hand along +x, right along -x, palms down (-z), thumbs forward (-y)
LEFT = {"hand": (0.0, 0, 0), "middle": (0.1, 0, 0), "thumb": (0.03, -0.03, 0)}
RIGHT = {"hand": (0.0, 0, 0), "middle": (-0.1, 0, 0), "thumb": (-0.03, -0.03, 0)}


@pytest.mark.parametrize("hand", [LEFT, RIGHT])
def test_palm_faces_down_in_a_t_pose(hand):
    n = fist.palm_normal(hand["hand"], hand["middle"], hand["thumb"], hand is RIGHT)
    assert n == pytest.approx([0, 0, -1], abs=1e-6)


@pytest.mark.parametrize("hand,d", [(LEFT, (1, 0, 0)), (RIGHT, (-1, 0, 0))])
def test_a_finger_curls_toward_the_palm(hand, d):
    n = fist.palm_normal(hand["hand"], hand["middle"], hand["thumb"], hand is RIGHT)
    axis = fist.curl_axis(d, n)
    tip = rot(axis, np.radians(80)) @ np.array(d, float)
    assert tip[2] < -0.9  # bent down into the palm, not up and back
    assert abs(tip[1]) < 1e-6  # and not sideways


def test_angles_close_every_finger_and_tuck_the_thumb():
    assert set(fist.ANGLES) == {"Index", "Middle", "Ring", "Pinky", "Thumb"}
    assert all(60 <= a <= 110 for f in ("Index", "Middle", "Ring", "Pinky") for a in fist.ANGLES[f])
    assert max(fist.ANGLES["Thumb"]) < 60


def test_the_thumb_folds_across_the_fingers():
    # a thumb only bent toward the palm sticks out below the fist; its base swings over the fingers first
    assert fist.ANGLES["Thumb"][0] >= 45
    assert len(fist.THUMB_MIX) == 3 and fist.THUMB_MIX[0] < 0.5 and all(0 <= m <= 1 for m in fist.THUMB_MIX)


def test_thumb_axis_mixes_curl_and_swing():
    n = np.array([0.0, 0, -1])
    d = np.array([0.0, -1, 0])
    a = fist.thumb_axis(d, n, 0.0)
    assert np.allclose(a, np.cross(n, d))
    assert np.allclose(fist.thumb_axis(d, n, 1.0), fist.curl_axis(d, n))


def test_twist_keeps_the_roll_and_drops_the_bend():
    # bone axis is local y: a roll about y with a wrist bend about x on top
    w, x, y, z = fist.twist((np.cos(0.4), 0.3, np.sin(0.4), 0.0))
    assert x == 0 and z == 0
    assert np.hypot(w, y) == pytest.approx(1.0)
    assert np.arctan2(y, w) == pytest.approx(0.4, abs=0.08)


def _elbow_angle(s, e, w, out):
    ax = (w - s) / np.linalg.norm(w - s)
    off = (e - s) - ax * ((e - s) @ ax)
    down = np.array([0, 0, -1.0]) - ax * -ax[2]
    down /= np.linalg.norm(down)
    o = out - ax * (out @ ax)
    o /= np.linalg.norm(o)
    return np.degrees(np.arctan2(off @ o, off @ down))


@pytest.mark.parametrize("ex,ez,want", [(0.12, 1.4, 20), (-0.12, 1.4, -15), (0.0, 1.25, 0), (0.04, 1.28, None)])
def test_elbow_turns_down_into_the_band(ex, ez, want):
    # right arm punching toward -y; outward is +x; the elbow starts out to the side, in, or already down
    s, w, out = np.array([0.0, 0, 1.4]), np.array([0.0, -0.55, 1.4]), np.array([1.0, 0, 0])
    e = np.array([ex, -0.25, ez])
    before = _elbow_angle(s, e, w, out)
    phi = fist.elbow_turn(s, e, w, out, lo=-15, hi=20)
    ax = (w - s) / np.linalg.norm(w - s)
    after = _elbow_angle(s, s + rot(ax, phi) @ (e - s), w, out)
    if want is None:  # already inside the band: left alone
        assert phi == 0 and -15 <= before <= 20
    else:
        assert after == pytest.approx(want, abs=0.5)


def test_a_straight_arm_has_no_elbow_to_turn():
    s, w = np.array([0.0, 0, 1.4]), np.array([0.0, -0.55, 1.4])
    assert fist.elbow_turn(s, (s + w) / 2 + [0.004, 0, 0], w, np.array([1.0, 0, 0]), lo=-15, hi=20) == 0
