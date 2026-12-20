"""Twist bones at the shoulders and hips (factory/workers/twists.py): the skin there takes half a limb's roll."""
import numpy as np
import pytest

from factory.workers import twists


def quat(axis, deg):
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    h = np.radians(deg) / 2
    return (np.cos(h), *(a * np.sin(h)))


def test_the_twist_bone_owns_the_skin_at_the_joint_and_none_at_the_far_end():
    assert twists.share(0.0) == pytest.approx(1.0)
    assert twists.share(1.0) == pytest.approx(0.0)
    assert 0.3 < twists.share(0.5) < 0.7
    assert twists.share(-0.2) == pytest.approx(1.0) and twists.share(1.4) == pytest.approx(0.0)


def test_share_falls_all_the_way_along():
    t = np.linspace(0, 1, 21)
    s = [twists.share(x) for x in t]
    assert all(a >= b for a, b in zip(s, s[1:]))


def test_roll_is_the_turn_about_the_bone():
    """A bone's own axis is Y (Blender): a turn about Y is all roll, a turn about X none."""
    assert twists.roll(quat((0, 1, 0), 60)) == pytest.approx(np.radians(60), abs=1e-6)
    assert twists.roll(quat((1, 0, 0), 60)) == pytest.approx(0.0, abs=1e-6)
    swung = np.array(quat((1, 0, 0), 40))
    rolled = np.array(quat((0, 1, 0), -50))
    w1, x1, y1, z1 = swung
    w2, x2, y2, z2 = rolled
    q = (w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2, w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
         w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2)  # swing then roll
    assert twists.roll(q) == pytest.approx(np.radians(-50), abs=1e-6)


def test_the_twist_bone_turns_back_half_the_roll():
    q = twists.counter(quat((0, 1, 0), 80))
    assert twists.roll(q) == pytest.approx(np.radians(-40), abs=1e-6)
    assert np.allclose(twists.counter(quat((1, 0, 0), 50)), (1, 0, 0, 0), atol=1e-9)


def test_the_limbs_and_their_twist_bones():
    assert twists.LIMBS == {"Arm": ("ForeArm", "UpperArmTwist"), "UpLeg": ("Leg", "ThighTwist")}
    assert twists.HALF == 0.5
