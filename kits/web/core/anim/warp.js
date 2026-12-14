// Orientation warping: a body moving a way its clips do not walk turns its legs to the way it goes and its upper
// body back, so the feet step where it travels while it still faces (aims, swings) where it means to. Used with
// step clips by both the shooter (four ways a gait) and the action fighters (one run clip). Unreal's
// OrientationWarping does the same; see also Holden's Motion-Matching demo (MIT).
import * as THREE from "three";

const UP = new THREE.Vector3(0, 1, 0);
const TURN = new THREE.Quaternion();
const BACK = new THREE.Quaternion();
const PARENT = new THREE.Quaternion();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Turn `hips` by `angle` about the world's up, and the `spines` (bones above it) back by the same in all, so the
 * chest ends where it faced. Bones are posed for this frame; `root` is the body (its world matrix is refreshed).
 */
export function warpLegs(root, hips, spines, angle) {
  const above = (spines ?? []).filter(Boolean);
  if (!hips || !above.length || Math.abs(angle) < 1e-4) return;
  root.updateMatrixWorld(true);
  const turn = (bone, by) => {
    bone.parent.getWorldQuaternion(PARENT);
    // a turn in the world, seen from the bone's parent: parent^-1 * q * parent
    const q = TURN.setFromAxisAngle(UP, by);
    bone.quaternion.premultiply(BACK.copy(PARENT).invert().multiply(q).multiply(PARENT));
    bone.updateMatrixWorld(true);
  };
  turn(hips, angle);
  for (const spine of above) turn(spine, -angle / above.length);
}

/**
 * One forward step clip, a move `rel` radians off the way the body faces (counter-clockwise from above): whether
 * to play the clip backwards, and the leg turn (at most `most`) that points its steps along the move.
 */
export function legWarp(rel, most = Math.PI / 2) {
  const r = wrap(rel);
  const back = Math.abs(r) > (Math.PI * 5) / 8; // past 112°: walk backwards, legs turned off straight back
  const angle = back ? wrap(r - Math.PI) : r;
  return { back, angle: Math.max(-most, Math.min(most, angle)) };
}
