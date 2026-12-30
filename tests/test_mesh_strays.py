"""Thinning a mesh can throw single vertices far out; they are brought back before anything is measured."""
import numpy as np
import pytest

from factory.workers.mesh_strays import check_upright, pull_back


def box(n: int = 400) -> np.ndarray:
    return np.random.default_rng(1).uniform([-1, 0, -0.3], [1, 1.9, 0.3], (n, 3)).astype(np.float32)


def test_a_vertex_thrown_out_comes_back_to_the_nearest_old_one():
    old = box()
    new = old[:50].copy()
    new[7] = [0.1, -2.37, 0.0]
    fixed, moved = pull_back(new, old)
    assert moved == 1
    nearest = old[np.argmin(((old - new[7]) ** 2).sum(1))]
    assert np.allclose(fixed[7], nearest)
    assert np.allclose(np.delete(fixed, 7, 0), np.delete(new, 7, 0))
    assert new[7, 1] == pytest.approx(-2.37)  # the input is left as it was


def test_a_vertex_a_hair_outside_stays():
    old = box()
    new = old[:50].copy()
    new[3] = old.max(0) + 0.004
    fixed, moved = pull_back(new, old)
    assert moved == 0
    assert np.array_equal(fixed, new)


def test_a_weapon_must_stand_on_its_grip():
    check_upright(np.array([0.16, 0.03, 1.41]), "flamesword")
    with pytest.raises(ValueError, match="goldensword.*along X"):
        check_upright(np.array([1.02, 0.16, 0.05]), "goldensword")
