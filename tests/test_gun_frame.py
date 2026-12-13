import numpy as np
import pytest

from factory.workers.gun_frame import gun_frame


def _rifle(forward=(1, 0, 0), up=(0, 0, 1)):
    """Points of a toy rifle: a long thin barrel ahead, a tall stock behind, a magazine hanging down mid-way."""
    f, u = np.array(forward, float), np.array(up, float)
    s = np.cross(f, u)
    pts = []
    for x in np.linspace(-0.4, 0.5, 40):  # body and barrel along forward, 1 cm thick ahead, 12 cm tall behind
        h = 0.12 if x < -0.1 else 0.06 if x < 0.2 else 0.012
        for y in (-h / 2, h / 2):
            for z in (-0.02, 0.02):
                pts.append(f * x + u * y + s * z)
    for y in np.linspace(-0.25, -0.03, 10):  # the magazine
        pts.append(f * 0.05 + u * y)
    for y in np.linspace(-0.15, -0.03, 6):  # the pistol grip, behind it
        pts.append(f * -0.08 + u * y)
    return np.array(pts)


@pytest.mark.parametrize(("forward", "up"), [((1, 0, 0), (0, 0, 1)), ((0, -1, 0), (0, 0, 1)), ((0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, -1, 0))])
def test_finds_the_muzzle_way_and_the_top(forward, up):
    frame = gun_frame(_rifle(forward, up))
    assert np.allclose(frame["forward"], forward)
    assert np.allclose(frame["up"], up)


def test_length_and_grip():
    frame = gun_frame(_rifle())
    assert frame["length"] == pytest.approx(0.9, abs=0.01)
    # the grip: a third of the way from the stock's end, on the barrel's line
    assert frame["grip"][0] == pytest.approx(-0.4 + 0.9 * 0.33, abs=0.02)
    assert frame["muzzle"][0] == pytest.approx(0.5, abs=0.01)


def test_grip_share_can_be_given():
    assert gun_frame(_rifle(), grip=0.5)["grip"][0] == pytest.approx(0.05, abs=0.02)
