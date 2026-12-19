"""A keyed spinning kick on Kimodo's SOMA skeleton: one held pose (a leg straight out to the side, the other
tucked, arms in) lifted off the ground and turned about the vertical, blended in from and out to a guard frame.
Fighting games key this move by hand; motion capture cannot hold a body in the air.

    python held_spin.py GUARD.npz OUT.bvh [--turns 2] [--secs 1.2] [--lift 0.5]   (Kimodo's venv python)

GUARD.npz: any Kimodo sample; its first frame is the guard. Then: gf ue-anim <dir with OUT.bvh> <out dir>.
"""
import argparse

import numpy as np
import torch
from kimodo.exports.bvh import save_motion_bvh
from kimodo.skeleton.definitions import SOMASkeleton77

UP = np.array([0.0, 1.0, 0.0])
# the held pose, facing +z with the left side at +x: where each bone points
AIM = {
    "RightLeg": (-0.95, -0.12, 0.3), "RightShin": (-0.95, -0.12, 0.3),  # the kicking leg, straight out to the right
    "LeftLeg": (0.15, -0.35, 0.92), "LeftShin": (0.1, -0.95, -0.25),  # the other knee tucked up in front
    "LeftArm": (0.45, -0.55, 0.65), "LeftForeArm": (-0.55, 0.35, 0.75),  # forearms across the chest
    "RightArm": (-0.45, -0.55, 0.65), "RightForeArm": (0.55, 0.35, 0.75),
}


def swing(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), float(a @ b)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def yaw(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def slerp(r0, r1, k):
    """Per-joint rotation blend (J, 3, 3) by way of axis-angle of r0^T r1."""
    out = np.empty_like(r0)
    for j in range(len(r0)):
        d = r0[j].T @ r1[j]
        ang = np.arccos(np.clip((np.trace(d) - 1) / 2, -1, 1))
        if ang < 1e-6:
            out[j] = r1[j] if k > 0.5 else r0[j]
            continue
        ax = np.array([d[2, 1] - d[1, 2], d[0, 2] - d[2, 0], d[1, 0] - d[0, 1]]) / (2 * np.sin(ang))
        out[j] = r0[j] @ swing_axis(ax, ang * k)
    return out


def swing_axis(ax, t):
    k = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return np.eye(3) + np.sin(t) * k + (1 - np.cos(t)) * k @ k


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("guard")
    ap.add_argument("out")
    ap.add_argument("--turns", type=float, default=2)
    ap.add_argument("--secs", type=float, default=1.2)
    ap.add_argument("--lift", type=float, default=0.35)
    ap.add_argument("--fps", type=float, default=30)
    a = ap.parse_args()
    sk = SOMASkeleton77()
    names = list(sk.bone_order_names)
    J = {n: i for i, n in enumerate(names)}
    par = [int(p) for p in sk.joint_parents]
    child = {}
    for j, p in enumerate(par):
        if p >= 0:
            child.setdefault(p, j)  # the first child: the next joint along the limb
    eye = torch.eye(3).repeat(1, len(names), 1, 1)
    rest = sk.fk(eye, torch.zeros(1, 3))[1][0].numpy()  # all-identity locals: globals are identity
    d = np.load(a.guard)
    guard_loc, guard_root = d["local_rot_mats"][0], d["root_positions"][0]
    # the held pose, globally: trunk upright facing +z, limbs aimed, hands and feet following their bone
    G = np.tile(np.eye(3), (len(names), 1, 1))
    for n, v in AIM.items():
        j = J[n]
        G[j] = swing(rest[child[j]] - rest[j], np.array(v, float))
    for n in names:  # hands, fingers, feet and toes ride on the bone before them
        j = J[n]
        if n in AIM or par[j] < 0:
            continue
        if any(k in n for k in ("Hand", "Finger", "Thumb", "Index", "Middle", "Ring", "Pinky", "Foot", "Toe")):
            G[j] = G[par[j]]
    held = np.array([G[par[j]].T @ G[j] if par[j] >= 0 else G[j] for j in range(len(names))])
    T = int(round(a.secs * a.fps)) + 1
    t = np.linspace(0, 1, T)
    blend_in, blend_out = 0.14, 0.82
    loc = np.empty((T, len(names), 3, 3))
    root = np.tile(guard_root, (T, 1))
    for i, u in enumerate(t):
        spin_k = np.clip((u - blend_in) / (blend_out - blend_in), 0, 1)
        turn = 2 * np.pi * a.turns * (spin_k * spin_k * (3 - 2 * spin_k))  # eased: starts and stops smoothly
        pose = held.copy()
        pose[J["Hips"]] = yaw(turn) @ held[J["Hips"]]
        k = min(1.0, u / blend_in) if u < blend_in else (1.0 if u < blend_out else max(0.0, 1 - (u - blend_out) / (1 - blend_out)))
        k = k * k * (3 - 2 * k)
        loc[i] = slerp(guard_loc, pose, k)
        root[i, 1] = guard_root[1] + a.lift * np.sin(np.pi * np.clip((u - 0.05) / 0.85, 0, 1))
    save_motion_bvh(a.out, torch.tensor(loc).float(), torch.tensor(root).float(), skeleton=sk, fps=a.fps, standard_tpose=True)
    print("frames", T, "->", a.out)


if __name__ == "__main__":
    main()
