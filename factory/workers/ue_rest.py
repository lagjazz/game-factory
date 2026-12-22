"""Inside Blender: give a skeleton already on Mixamo bone names Mixamo's rest pose (used by ue_mixamo_blender.py for
characters and ue_anim_blender.py for motions).

- t_pose(arm): arms level to the sides, legs straight down, in pose mode, turning each bone about its head (children
  follow). Directions are the world's, so it works whatever way the armature object is turned or scaled.
- aim(arm, names): every Mixamo bone's rest axis (Y) points at its child, as in Mixamo's own skeleton; only the bone's
  frame changes, not where it is.
"""
import math

import bpy
from mathutils import Matrix, Vector
from rigify_names import MIXAMO_PARENT

CHILD = {"Hips": "Spine", "Spine2": "Neck", "LeftShoulder": "LeftArm", "RightShoulder": "RightArm",
         "LeftHand": "LeftHandMiddle1", "RightHand": "RightHandMiddle1"}
for _c, _p in MIXAMO_PARENT.items():
    if _p:
        CHILD.setdefault(_p, _c)


def t_pose(arm):
    """Turn arms level and legs straight in pose mode. Returns {bone: degrees turned}."""
    bpy.context.view_layer.update()
    to_arm = arm.matrix_world.to_3x3().inverted()
    to_world = arm.matrix_world.to_3x3()
    pbs = arm.pose.bones

    def turn(bone, toward, target_world):
        if bone not in pbs or toward not in pbs:
            return None
        now = pbs[toward].head - pbs[bone].head
        if now.length < 1e-9:
            return None
        target = (to_arm @ target_world).normalized()
        rot = now.normalized().rotation_difference(target)
        pb = pbs[bone]
        h = pb.head.copy()
        pb.matrix = Matrix.Translation(h) @ rot.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb.matrix
        bpy.context.view_layer.update()
        return round(math.degrees(rot.angle), 1)

    left = to_world @ (pbs["LeftArm"].head - pbs["RightArm"].head)
    left.z = 0
    left.normalize()
    done = {}
    for side, way in (("Left", left), ("Right", -left)):
        for bone, toward in ((f"{side}Arm", f"{side}ForeArm"), (f"{side}ForeArm", f"{side}Hand"), (f"{side}Hand", f"{side}HandMiddle1")):
            done[bone] = turn(bone, toward, way)
        for bone, toward in ((f"{side}UpLeg", f"{side}Leg"), (f"{side}Leg", f"{side}Foot")):
            done[bone] = turn(bone, toward, Vector((0, 0, -1)))
    return {k: v for k, v in done.items() if v is not None}


def palms_down(arm):
    """After t_pose: roll each arm about its own line until the palm faces the floor (index finger to the front), as in
    Mixamo's T-pose. Half the roll at the shoulder, half at the elbow, so neither skin wrings. For rigs whose maker
    rests the hands another way (AdvancedSkeleton); left alone, a motion turns the forearm that much too far.
    Returns {bone: degrees}."""
    to_arm = arm.matrix_world.to_3x3().inverted()
    pbs = arm.pose.bones
    toes = pbs["LeftToeBase"].head - pbs["LeftFoot"].head
    up = (to_arm @ Vector((0, 0, 1))).normalized()
    front = (toes - up * toes.dot(up)).normalized()
    done = {}
    for side in ("Left", "Right"):
        if not {f"{side}HandIndex1", f"{side}HandPinky1"} <= set(pbs.keys()):
            continue
        line = (pbs[f"{side}Hand"].head - pbs[f"{side}Arm"].head).normalized()
        across = pbs[f"{side}HandIndex1"].head - pbs[f"{side}HandPinky1"].head
        across = (across - line * across.dot(line)).normalized()
        want = (front - line * front.dot(line)).normalized()
        angle = math.atan2(line.dot(across.cross(want)), across.dot(want))
        for bone in (f"{side}Arm", f"{side}ForeArm"):
            pb = pbs[bone]
            h = pb.head.copy()
            pb.matrix = Matrix.Translation(h) @ Matrix.Rotation(angle / 2, 4, line) @ Matrix.Translation(-h) @ pb.matrix
            bpy.context.view_layer.update()
        done[side] = round(math.degrees(angle), 1)
    return done


def aim(arm, names):
    """In edit mode: point every bone named in `names` at its Mixamo child. Returns how many were aimed."""
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = arm.data.edit_bones
    for eb in ebs:
        eb.use_connect = False
    up = (arm.matrix_world.to_3x3().inverted() @ Vector((0, 0, 1))).normalized()
    tall = max((b.head.dot(up) for b in ebs), default=1.0) - min((b.head.dot(up) for b in ebs), default=0.0)
    order = sorted((b for b in names if b in ebs), key=lambda b: len(list(ebs[b].parent_recursive)))
    aimed = 0
    for b in order:
        eb = ebs[b]
        child = CHILD.get(b)
        if b == "Hips" and child in ebs and (ebs[child].head - eb.head).length < 0.02 * tall:
            way = up  # a biped's pelvis and spine start at one point: no line between them, so straight up
        elif child and child in ebs and (ebs[child].head - eb.head).length > 1e-6:
            way = (ebs[child].head - eb.head).normalized()
        elif b == "Head":
            way = up
        elif eb.parent is not None and eb.parent.name in names:
            way = (eb.parent.tail - eb.parent.head).normalized()  # finger tips, toes: carry on the parent's line
        else:
            continue
        eb.tail = eb.head + way * max(eb.length, 1e-3)
        aimed += 1
    bpy.ops.object.mode_set(mode="OBJECT")
    return aimed
