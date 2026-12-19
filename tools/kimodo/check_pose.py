"""Print hand positions of each constraint pose: python ckc.py cons.json"""
import sys, json, numpy as np, torch
from kimodo.skeleton.definitions import SOMASkeleton77
from kimodo.geometry import axis_angle_to_matrix
sk = SOMASkeleton77(); ix = {n: i for i, n in enumerate(sk.bone_order_names)}
for c in json.load(open(sys.argv[1])):
    R = axis_angle_to_matrix(torch.tensor(c['local_joints_rot']).float())
    P = sk.fk(R, torch.tensor(c['root_positions']).float())[1].numpy()
    for k, f in enumerate(c['frame_indices']):
        p = P[k]; H = p[ix['Hips']]
        print(f, 'L', np.round(p[ix['LeftHand']] - H, 2), 'R', np.round(p[ix['RightHand']] - H, 2), 'LS', np.round(p[ix['LeftArm']] - H, 2), 'RS', np.round(p[ix['RightArm']] - H, 2), 'gap %.2f' % np.linalg.norm(p[ix['LeftHand']] - p[ix['RightHand']]))
