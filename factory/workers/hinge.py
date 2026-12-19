"""Elbows and knees bend about their own hinge after a retarget. Plain numpy, tested in tests/test_hinge.py.

A retarget copies where each bone points, but the roll about the bone comes from how the source rig's rest pose
lines up with ours. Packs that rest in a guard (Unreal) leave the upper arm or thigh turned a quarter round: the
elbow or knee then folds sideways in the skin, which reads as a joint bent inside out. Here the upper bone is turned
about its own length until the lower bone's bend is a pure turn about the joint's hinge, as flexion. Every joint
stays exactly where it was, and the hand or foot keeps its whole turn.

Rotations are 3x3 matrices in Blender's bone convention: a bone points along its local Y, and a child's world
rotation is parent_world @ rest (child's rest in the parent's frame) @ pose.
"""
import math

import numpy as np

Y = np.array([0.0, 1.0, 0.0])
SOFT = math.radians(25)  # below this bend the hinge's roll is barely defined: keep the last one


def ry(a: float) -> np.ndarray:
    """A turn of a radians about Y (z toward x)."""
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]])


def wrap(a: float) -> float:
    return (a + math.pi) % (2 * math.pi) - math.pi


def swing(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """The shortest turn taking unit vector a onto unit vector b."""
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if c < -1 + 1e-9:  # opposite: half a turn about any axis square to a
        p = np.cross(a, [1.0, 0.0, 0.0] if abs(a[0]) < 0.9 else [0.0, 0.0, 1.0])
        p /= np.linalg.norm(p)
        return 2 * np.outer(p, p) - np.eye(3)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def axis(rest: np.ndarray, bend: np.ndarray) -> np.ndarray:
    """The hinge of a lower bone, in its own frame: the axis that swings it toward `bend` (world; forward for an
    elbow, backward for a knee) from its rest frame `rest` (world, columns are the bone's axes)."""
    h = np.cross(rest[:, 1], bend)
    return rest.T @ (h / np.linalg.norm(h))


def solve(u, f, e, rf, re, h, prev=None, soft=SOFT):
    """Re-roll one limb onto its hinge.

    u, f, e: pose rotations of the upper bone, the lower bone and the end bone (arm, forearm, hand; thigh, shin,
    foot). rf: the lower bone's rest in the upper's frame; re: the end's rest in the lower's frame. h: the hinge in
    the lower bone's frame. prev: the roll the frame before, kept while the limb is nearly straight.
    Returns (u, f, e, roll): the new pose rotations and the roll given to the upper bone (radians).
    """
    d = rf @ f @ Y  # where the lower bone points, in the upper bone's frame
    k = rf @ h  # the hinge, in the upper bone's frame
    m, n = math.hypot(k[0], k[2]), math.hypot(d[0], d[2])
    lower = lambda r: rf.T @ ry(r).T @ d  # noqa: E731  the lower bone's direction in its own rest frame after a roll r
    flexion = lambda r: float(np.dot(np.cross(Y, lower(r)), h))  # noqa: E731
    if m * n < 1e-9:
        rho = prev or 0.0
    else:
        g = math.acos(max(-1.0, min(1.0, -k[1] * d[1] / (m * n))))
        base = math.atan2(d[0], d[2]) - math.atan2(k[0], k[2])
        rho = max((wrap(base + g), wrap(base - g)), key=flexion)  # the hinge square to the bone, bent forward
    bend = math.acos(max(-1.0, min(1.0, float(np.dot(Y, lower(rho))))))
    if prev is not None and bend < soft:
        rho = prev + wrap(rho - prev) * (bend / soft) ** 2
    rho = wrap(rho)
    f2 = swing(Y, lower(rho))
    u2 = u @ ry(rho)
    e2 = re.T @ f2.T @ rf.T @ ry(rho).T @ rf @ f @ re @ e
    return u2, f2, e2, rho
