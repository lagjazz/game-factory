"""Elbows and knees bend about their own hinge after a retarget (factory/workers/hinge.py, used by char_blender.py)."""
import numpy as np

from factory.workers import hinge

Y = np.array([0.0, 1.0, 0.0])
Z = np.array([0.0, 0.0, 1.0])


def rot(axis, deg):
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    t = np.radians(deg)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * k + (1 - np.cos(t)) * k @ k


def chain(u, f, e, rf, re):
    """World rotations of the three bones, the upper one's parent at identity."""
    wu = u
    wf = wu @ rf @ f
    return wu, wf, wf @ re @ e


def test_a_forearm_bent_about_the_wrong_axis_is_rolled_onto_the_hinge_with_every_bone_where_it_was():
    u, f, e = rot([0.3, 1, 0.2], 40), rot([1, 0, 0], 90), rot([0.2, 0.5, 1], 30)  # bent about X, the hinge is Z
    rf, re = rot([0, 0, 1], 5), rot([1, 0, 0], 3)
    u2, f2, e2, rho = hinge.solve(u, f, e, rf, re, Z)
    wu, wf, we = chain(u, f, e, rf, re)
    wu2, wf2, we2 = chain(u2, f2, e2, rf, re)
    assert np.allclose(wu2 @ Y, wu @ Y, atol=1e-6)  # the upper bone points the same way, only turned about itself
    assert np.allclose(wf2 @ Y, wf @ Y, atol=1e-6)  # so the elbow and the wrist stay put
    assert np.allclose(we2, we, atol=1e-6)  # the hand keeps its whole turn
    axis = np.cross(Y, f2 @ Y)
    assert np.allclose(axis / np.linalg.norm(axis), Z, atol=1e-6)  # the bend is now about the hinge, as flexion
    assert abs(abs(np.degrees(rho)) - 90) < 1


def test_a_bend_already_about_the_hinge_is_left_alone():
    u, f, e = rot([0, 1, 0], 20), rot(Z, 70), rot([1, 1, 0], 25)
    rf, re = np.eye(3), np.eye(3)
    u2, f2, e2, rho = hinge.solve(u, f, e, rf, re, Z)
    assert abs(rho) < 1e-6
    assert np.allclose(u2, u) and np.allclose(f2, f) and np.allclose(e2, e)


def test_a_bend_the_wrong_way_becomes_flexion_never_hyperextension():
    u, f, e = np.eye(3), rot(Z, -60), np.eye(3)  # bent backwards about the hinge
    u2, f2, _, rho = hinge.solve(u, f, e, np.eye(3), np.eye(3), Z)
    assert np.dot(np.cross(Y, f2 @ Y), Z) > 0.8
    assert abs(abs(np.degrees(rho)) - 180) < 1
    assert np.allclose((u2 @ f2) @ Y, f @ Y, atol=1e-6)


def test_a_nearly_straight_limb_keeps_the_last_roll_instead_of_spinning():
    u, f, e = np.eye(3), rot([1, 0, 0], 3), np.eye(3)  # 3 degrees: the hinge's roll is all but undefined
    _, f2, _, rho = hinge.solve(u, f, e, np.eye(3), np.eye(3), Z, prev=np.radians(10))
    assert abs(np.degrees(rho) - 10) < 2
    assert np.allclose(rot(Y, np.degrees(rho)) @ f2 @ Y, f @ Y, atol=1e-6)  # still points exactly where it did


def test_the_hinge_comes_from_the_rest_pose():
    # a left forearm pointing +x, the body facing -y: flexion swings it forward, about -z in its own frame
    assert np.allclose(hinge.axis(np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1.0]]), np.array([0, -1.0, 0])), [0, 0, -1])
