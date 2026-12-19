"""Keyed moves on Kimodo's SOMA skeleton, a few key poses blended from and back to a guard frame. Only the trunk
turns (the feet stay planted: no skating). For moves text prompts do not give.

    toss:     both hands grab forward at chest height -> pull in while the trunk winds -> the trunk turns hard and
              bends, both hands swing down and across together (the throw)
    low_kick: drop into a crouch with the right knee chambered -> snap the right leg straight out, low in front

    python keyed_moves.py MOVE GUARD.npz OUT.bvh [--secs 1.0]   (Kimodo's venv python)

GUARD.npz: any Kimodo sample; its first frame is the guard. Then: gf ue-anim <dir with OUT.bvh> <out dir>.
"""
import argparse
import os
import sys

import numpy as np
import torch
from kimodo.exports.bvh import save_motion_bvh
from kimodo.skeleton.definitions import SOMASkeleton77

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from held_spin import slerp, swing, yaw  # noqa: E402

TRUNK = ("Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head", "LeftShoulder", "RightShoulder")
STANCE = {"LeftLeg": (0.12, -0.95, 0.28), "LeftShin": (0.08, -0.99, -0.1),
          "RightLeg": (-0.12, -0.96, -0.22), "RightShin": (-0.1, -0.99, -0.12)}
LOW = {"LeftLeg": (0.18, -0.88, 0.42), "LeftShin": (0.08, -0.97, -0.25),
       "RightLeg": (-0.18, -0.92, -0.3), "RightShin": (-0.1, -0.97, -0.2)}
GUARD_ARMS = {"LeftArm": (0.3, -0.8, 0.35), "LeftForeArm": (-0.02, 0.7, 0.7),
              "RightArm": (-0.3, -0.8, 0.35), "RightForeArm": (0.02, 0.7, 0.7)}
CROUCH = {"LeftLeg": (0.25, -0.3, 0.92), "LeftShin": (0.05, -0.97, -0.2)}
# move -> [(time 0..1, trunk turn, trunk lean, aims)]; facing +z, left side at +x; a turn > 0 brings the chest to +x
MOVES = {"toss": [
    (0.3, 0.15, 0.2, {**STANCE, "LeftArm": (0.15, -0.05, 0.99), "LeftForeArm": (-0.1, 0.05, 0.99),
                      "RightArm": (-0.15, -0.05, 0.99), "RightForeArm": (0.1, 0.05, 0.99)}),
    (0.5, 0.55, 0.15, {**STANCE, "LeftArm": (0.35, -0.6, 0.7), "LeftForeArm": (-0.6, 0.3, 0.75),
                       "RightArm": (-0.35, -0.6, 0.7), "RightForeArm": (0.6, 0.3, 0.75)}),
    (0.72, -1.1, 0.75, {**LOW, "LeftArm": (-0.25, -0.7, 0.65), "LeftForeArm": (-0.3, -0.6, 0.75),
                        "RightArm": (0.1, -0.75, 0.65), "RightForeArm": (0.25, -0.6, 0.75)}),
],  # at the toss both hands stay together, low in front of the bent trunk: still holding the one thrown
    "low_kick": [
        (0.35, 0.1, 0.3, {**CROUCH, **GUARD_ARMS, "RightLeg": (-0.15, -0.45, 0.88), "RightShin": (-0.05, -0.95, -0.3)}),
        (0.55, -0.15, 0.25, {**CROUCH, **GUARD_ARMS, "RightLeg": (-0.1, -0.45, 0.89), "RightShin": (-0.1, -0.45, 0.89)}),
        (0.68, -0.15, 0.25, {**CROUCH, **GUARD_ARMS, "RightLeg": (-0.1, -0.45, 0.89), "RightShin": (-0.1, -0.45, 0.89)}),
    ],
}


def pitch(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def pose(sk, names, par, turn, lean, aims):
    """Local rotations for a trunk turned and leant, limbs aimed (arms turn with the trunk, legs do not)."""
    J = {n: i for i, n in enumerate(names)}
    child = {}
    for j, p in enumerate(par):
        if p >= 0:
            child.setdefault(p, j)
    eye = torch.eye(3).repeat(1, len(names), 1, 1)
    rest = sk.fk(eye, torch.zeros(1, 3))[1][0].numpy()
    trunk = yaw(turn) @ pitch(lean)
    G = np.tile(np.eye(3), (len(names), 1, 1))
    for n in TRUNK:
        G[J[n]] = trunk
    for n, v in aims.items():
        aim = np.array(v, float) if "Leg" in n or "Shin" in n else yaw(turn) @ np.array(v, float)
        G[J[n]] = swing(rest[child[J[n]]] - rest[J[n]], aim)
    for n in names:
        j = J[n]
        if n in aims or n in TRUNK or par[j] < 0:
            continue
        G[j] = G[par[j]]
    return np.array([G[par[j]].T @ G[j] if par[j] >= 0 else G[j] for j in range(len(names))])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("move", choices=sorted(MOVES))
    ap.add_argument("guard")
    ap.add_argument("out")
    ap.add_argument("--secs", type=float, default=1.0)
    ap.add_argument("--fps", type=float, default=30)
    a = ap.parse_args()
    sk = SOMASkeleton77()
    names = list(sk.bone_order_names)
    par = [int(p) for p in sk.joint_parents]
    d = np.load(a.guard)
    guard_loc, guard_root = d["local_rot_mats"][0], d["root_positions"][0]
    keys = [(0.0, guard_loc)] + [(t, pose(sk, names, par, *k)) for t, *k in MOVES[a.move]] + [(1.0, guard_loc)]
    T = int(round(a.secs * a.fps)) + 1
    loc = np.empty((T, len(names), 3, 3))
    for i, u in enumerate(np.linspace(0, 1, T)):
        k = next(k for k in range(len(keys) - 1) if u <= keys[k + 1][0])
        (t0, p0), (t1, p1) = keys[k], keys[k + 1]
        s = (u - t0) / (t1 - t0)
        loc[i] = slerp(p0, p1, s * s * (3 - 2 * s))
    root = np.tile(guard_root, (T, 1))
    save_motion_bvh(a.out, torch.tensor(loc).float(), torch.tensor(root).float(), skeleton=sk, fps=a.fps, standard_tpose=True)
    print("frames", T, "->", a.out)


if __name__ == "__main__":
    main()
