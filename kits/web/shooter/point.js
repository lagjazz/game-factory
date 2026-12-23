// Turns a gun held in a hand about its grip so the barrel (+Y of the holder, as gf gun-prep leaves it) points at a
// place in the world: the animation holds it only roughly where the shots go. Do not edit: change game.json instead.
import * as THREE from "three";

const MUZZLE = new THREE.Vector3();
const HAS = new THREE.Vector3();
const WANT = new THREE.Vector3();
const WORLD = new THREE.Quaternion();
const PARENT = new THREE.Quaternion();
const TURN = new THREE.Quaternion();

/** Point holder's barrel from its muzzle (tip, in the holder's frame) at target (world). A gun more than `most`
 *  radians off is held that way on purpose (lowered, being reloaded): it is left alone. (Some rigs carry it 35 degrees
 *  off in every pose: those must still come round.) */
export function pointGun(holder, tip, target, most = 0.75) {
  for (let pass = 0; pass < 2; pass++) { // turning about the grip moves the muzzle a little: once more puts it right
    holder.updateWorldMatrix(true, false);
    holder.localToWorld(MUZZLE.copy(tip));
    holder.getWorldQuaternion(WORLD);
    HAS.set(0, 1, 0).applyQuaternion(WORLD);
    WANT.subVectors(target, MUZZLE);
    if (WANT.lengthSq() < 1e-6) return;
    TURN.setFromUnitVectors(HAS, WANT.normalize());
    const angle = 2 * Math.acos(Math.min(1, Math.abs(TURN.w)));
    if (pass === 0 && angle > most) return;
    // a turn in the world, made in the parent's frame: q_local' = P^-1 * T * P * q_local
    holder.parent.getWorldQuaternion(PARENT);
    holder.quaternion.premultiply(PARENT).premultiply(TURN).premultiply(PARENT.invert());
  }
}
