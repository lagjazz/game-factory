import numpy as np
import pytest

import factory.workers.torso as torso


def test_envelope_rises_to_the_blow_holds_and_falls_back():
    w = torso.envelope(20, [6, 9])
    assert w[0] == 0 and w[-1] == 0
    assert np.all(w[6:10] == 1)
    assert np.all(np.diff(w[:7]) >= 0) and np.all(np.diff(w[9:]) <= 0)


def test_envelope_of_a_clip_that_starts_on_the_blow_starts_full():
    w = torso.envelope(10, [0, 3])
    assert w[0] == 1 and w[-1] == 0


def test_envelope_takes_several_blows_as_one_span():
    w = torso.envelope(30, [[5, 7], [15, 18]])
    assert np.all(w[5:19] == 1)


@pytest.mark.parametrize("n, win", [(0, [0, 1]), (10, [5, 2]), (10, [3, 12])])
def test_envelope_refuses_a_bad_window(n, win):
    with pytest.raises(ValueError):
        torso.envelope(n, win)


def test_shares_split_the_turn_across_the_spine():
    assert torso.shares(3) == pytest.approx([1 / 3] * 3)
    with pytest.raises(ValueError):
        torso.shares(0)
