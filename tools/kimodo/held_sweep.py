"""A keyed floor sweep on Kimodo's SOMA skeleton: drop into a deep crouch on the left leg, the right leg straight
out along the floor, and turn one full circle about the planted left foot (the root moves so that foot stays put:
no skating), then rise back to the guard. Fighting games key this move by hand; generated motion stays upright.

    python held_sweep.py GUARD.npz OUT.bvh [--turns 1] [--secs 0.9]   (Kimodo's venv python)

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

# the held pose, facing +z with the left side at +x: where each bone points
AIM = {
    "LeftLeg": (0.25, -0.25, 0.93), "LeftShin": (0.05, -0.97, -0.2),  # deep crouch on the left leg
    "RightLeg": (-0.82, -0.55, 0.12), "RightShin": (-0.82, -0.55, 0.12),  # right leg straight, along the floor
    "LeftArm": (0.35, -0.75, 0.55), "LeftForeArm": (0.1, -0.35, 0.93),  # hands low in front, guarding
    "RightArm": (-0.35, -0.75, 0.55), "RightForeArm": (-0.1, -0.2, 0.97),
}
LEAN = 0.45  # radians the trunk tips forward over the crouch
TRUNK = ("Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head", "LeftShoulder", "RightShoulder")


def pitch(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def held_pose(sk, names, par):
    """The crouch as local rotations, and the left foot's offset from the hips in it."""
    J = {n: i for i, n in enumerate(names)}
    child = {}
    for j, p in enumerate(par):
        if p >= 0:
            child.setdefault(p, j)
    eye = torch.eye(3).repeat(1, len(names), 1, 1)
    rest = sk.fk(eye, torch.zeros(1, 3))[1][0].numpy()
    G = np.tile(np.eye(3), (len(names), 1, 1))
    for n in TRUNK:
        G[J[n]] = pitch(LEAN)
    for n, v in AIM.items():
        G[J[n]] = swing(rest[child[J[n]]] - rest[J[n]], np.array(v, float))
    for n in names:  # hands, fingers, feet, toes, face ride on the bone before them
        j = J[n]
        if n in AIM or n in TRUNK or par[j] < 0:
            continue
        G[j] = G[par[j]]
    held = np.array([G[par[j]].T @ G[j] if par[j] >= 0 else G[j] for j in range(len(names))])
    posed = sk.fk(torch.tensor(held)[None].float(), torch.zeros(1, 3))[1][0].numpy()
    return held, posed[J["LeftFoot"]] - posed[J["Hips"]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("guard")
    ap.add_argument("out")
    ap.add_argument("--turns", type=float, default=1)
    ap.add_argument("--secs", type=float, default=0.9)
    ap.add_argument("--fps", type=float, default=30)
    a = ap.parse_args()
    sk = SOMASkeleton77()
    names = list(sk.bone_order_names)
    par = [int(p) for p in sk.joint_parents]
    hips = names.index("Hips")
    held, foot = held_pose(sk, names, par)
    foot[1] = 0
    d = np.load(a.guard)
    guard_loc, guard_root = d["local_rot_mats"][0], d["root_positions"][0]
    T = int(round(a.secs * a.fps)) + 1
    blend_in, blend_out = 0.2, 0.78
    loc = np.empty((T, len(names), 3, 3))
    root = np.tile(guard_root, (T, 1))
    for i, u in enumerate(np.linspace(0, 1, T)):
        s = np.clip((u - blend_in * 0.6) / (blend_out - blend_in * 0.6), 0, 1)
        turn = 2 * np.pi * a.turns * (s * s * (3 - 2 * s))
        pose = held.copy()
        pose[hips] = yaw(turn) @ held[hips]
        k = u / blend_in if u < blend_in else (1.0 if u < blend_out else 1 - (u - blend_out) / (1 - blend_out))
        k = k * k * (3 - 2 * k)
        loc[i] = slerp(guard_loc, pose, k)
        root[i] = guard_root + k * (foot - yaw(turn) @ foot)  # turn about the planted foot, not the hips
    save_motion_bvh(a.out, torch.tensor(loc).float(), torch.tensor(root).float(), skeleton=sk, fps=a.fps, standard_tpose=True)
    print("frames", T, "->", a.out)


if __name__ == "__main__":
    main()
