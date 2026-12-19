"""Key-pose constraints for Kimodo, made by editing one of its own samples (run with Kimodo's venv python).

    python kpose.py SAMPLE.npz OUT.json rise [LIFT_M]   hips lifted at the right fist's highest frame (rising uppercut)
    python kpose.py SAMPLE.npz OUT.json palms           both palms together at the right hand's furthest reach (palm push)

Then: kimodo_gen "<movement only, no game names>" --constraints OUT.json --bvh --bvh_standard_tpose ...
check_pose.py OUT.json prints the hands of each key pose before spending a generation on it.
"""
import sys, json
import numpy as np
import torch
from kimodo.skeleton.definitions import SOMASkeleton77
from kimodo.geometry import matrix_to_axis_angle

src, out, mode = sys.argv[1:4]
d = np.load(src)
sk = SOMASkeleton77()
names = list(sk.bone_order_names)
J = {n: i for i, n in enumerate(names)}
rot = d["local_rot_mats"].copy(); root = d["root_positions"].copy(); pj = d["posed_joints"]
T = rot.shape[0]
aa = lambda m: matrix_to_axis_angle(torch.tensor(m)).numpy()
cons = []
def full(frames, R, P):
    cons.append({"type": "fullbody", "frame_indices": [int(f) for f in frames], "local_joints_rot": aa(R).tolist(), "root_positions": P.tolist()})
if mode == "rise":
    f = int(np.argmax(pj[:, J["RightHand"], 1]))
    lift = float(sys.argv[4]) if len(sys.argv) > 4 else 0.55
    P = root[[f]].copy(); P[0, 1] += lift
    full([0], rot[[0]], root[[0]])
    full([f], rot[[f]], P)
    full([T - 1], rot[[T - 1]], root[[T - 1]])
    print("peak frame", f, "of", T)
elif mode == "palms":
    # the frame the right hand is furthest from the hips, then the left arm made the right's mirror image
    reach = np.linalg.norm((pj[:, J["RightHand"]] - pj[:, J["Hips"]])[:, [0, 2]], axis=1)
    f = int(np.argmax(reach))
    R = rot[[f]].copy()
    G = d["global_rot_mats"][f].copy()
    par = list(sk.joint_parents)
    # the fighting stance blades the pelvis, so the trunk is squared to the thrust (not to the hips); the right arm
    # is turned toward the centre line and mirrored about the vertical plane along the thrust. A left joint's
    # global is M G_right Mx: M the world mirror, Mx the rest pose's own mirror (rest arms lie along x).
    # The trunk turn and the arm aim are searched with FK: palms together, shoulders square, reach longest.
    up = np.array([0.0, 1.0, 0.0])
    fwd = (pj[f, J["RightHand"]] - pj[f, J["Hips"]]) * [1, 0, 1]
    fwd /= np.linalg.norm(fwd)
    left = np.cross(up, fwd)
    def ry(a):
        c, s_ = np.cos(a), np.sin(a)
        return np.array([[c, 0, s_], [0, 1, 0], [-s_, 0, c]])
    def build(a, aim):
        G2 = G.copy()
        for n in ("Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head"):
            G2[J[n]] = ry(a) @ G[J["Hips"]]
        G2[J["RightShoulder"]] = ry(a) @ G[J["RightShoulder"]]
        for n in names:
            if n.startswith("Right") and ("Arm" in n or "Hand" in n):
                G2[J[n]] = ry(aim) @ G[J[n]]
        M = np.eye(3) - 2 * np.outer(left, left)
        for n in names:  # parents come before their children in this order
            if n.startswith("Left") and ("Shoulder" in n or "Arm" in n or "Hand" in n):
                r = "Right" + n[4:]
                if r in J:
                    G2[J[n]] = M @ G2[J[r]] @ np.diag([-1.0, 1.0, 1.0])  # world mirror, rest mirror (rest arms on x)
        R2 = R.copy()
        for j in range(len(names)):
            if par[j] >= 0:
                R2[0, j] = G2[par[j]].T @ G2[j]
        return R2
    def score(R2):
        p = sk.fk(torch.tensor(R2).float(), torch.tensor(root[[f]]).float())[1].numpy()[0]
        H = p[J["Hips"]]; L, Rh = p[J["LeftHand"]] - H, p[J["RightHand"]] - H
        sh = p[J["LeftArm"]] - p[J["RightArm"]]
        return (np.linalg.norm(L - Rh) + 2 * abs(sh @ fwd) - 0.5 * min(L @ fwd, Rh @ fwd) + (sh @ left < 0) * 5), L, Rh
    best = None
    for a in np.radians(np.arange(-180, 180, 5)):
        for aim in np.radians(np.arange(-60, 61, 4)):
            sc = score(build(a, aim))
            if best is None or sc[0] < best[0]:
                best = (sc[0], a, aim, sc[1], sc[2])
    a, aim = best[1], best[2]
    R = build(a, aim)
    print("trunk deg %.0f aim deg %.0f score %.2f L %s R %s" % (np.degrees(a), np.degrees(aim), best[0], np.round(best[3], 2), np.round(best[4], 2)))
    full([0], rot[[0]], root[[0]])
    full([f], R, root[[f]])
    print("thrust frame", f, "of", T)
json.dump(cons, open(out, "w"))
