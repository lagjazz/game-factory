// Foot locking (Daniel Holden, github.com/orangeduck/Motion-Matching, MIT): while the clip has a foot planted
// (gait.js), keep it where it landed in the world and bend the leg to reach it (two-bone IK); when the foot lifts
// or the body has gone too far from it, let it go and spring it back to where the clip has it.
import * as THREE from "three";
import { boneOf, FEET } from "./gait.js";
import { decayAll } from "./spring.js";

const UNLOCK = 0.25; // metres a locked foot may lag the clip's before it lets go
const HALFLIFE = 0.08; // seconds for half the gap to close after a foot lets go
const LIFT = 0.1; // metres a foot let go while standing rises on its way back: it takes a step, not a skate
const LANDED = 0.01; // metres from the clip's foot where that step ends

const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
const AB = new THREE.Vector3();
const AC = new THREE.Vector3();
const AT = new THREE.Vector3();
const BA = new THREE.Vector3();
const BC = new THREE.Vector3();
const AX0 = new THREE.Vector3();
const AX1 = new THREE.Vector3();
const QA = new THREE.Quaternion();
const QB = new THREE.Quaternion();
const QC = new THREE.Quaternion();
const R = new THREE.Quaternion();
const R2 = new THREE.Quaternion();
const clampUnit = (x) => Math.max(-1, Math.min(1, x));

/**
 * Bend hip `a`, knee `b` so foot `c` reaches world point `target`, keeping the knee in the leg's own plane and the
 * foot's world rotation as it was (Holden's ik_two_bone, by the law of cosines). Bones need fresh world matrices.
 */
export function twoBoneIK(a, b, c, target) {
  a.getWorldPosition(A);
  b.getWorldPosition(B);
  c.getWorldPosition(C);
  c.getWorldQuaternion(QC);
  const lab = AB.subVectors(B, A).length();
  const lcb = BC.subVectors(C, B).length();
  const lat = Math.max(1e-4, Math.min(AT.subVectors(target, A).length(), lab + lcb - 1e-4));
  AC.subVectors(C, A);
  BA.subVectors(A, B);
  const ac_ab_0 = Math.acos(clampUnit(AC.clone().normalize().dot(AB.clone().normalize())));
  const ba_bc_0 = Math.acos(clampUnit(BA.clone().normalize().dot(BC.clone().normalize())));
  const ac_at_0 = Math.acos(clampUnit(AC.clone().normalize().dot(AT.clone().normalize())));
  const ac_ab_1 = Math.acos(clampUnit((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat)));
  const ba_bc_1 = Math.acos(clampUnit((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb)));
  AX0.crossVectors(AC, AB);
  if (AX0.lengthSq() < 1e-10) AX0.set(1, 0, 0).applyQuaternion(a.getWorldQuaternion(QA)); // a straight leg: bend it the way the hip faces sideways
  AX0.normalize();
  AX1.crossVectors(AC, AT);
  a.getWorldQuaternion(QA);
  b.getWorldQuaternion(QB);
  const ia = QA.clone().invert();
  R.setFromAxisAngle(AX0.clone().applyQuaternion(ia).normalize(), ac_ab_1 - ac_ab_0);
  if (AX1.lengthSq() > 1e-10) R2.setFromAxisAngle(AX1.normalize().applyQuaternion(ia).normalize(), ac_at_0);
  else R2.identity();
  a.quaternion.multiply(R2.multiply(R)); // bend first, then swing the bent leg toward the target
  R.setFromAxisAngle(AX0.clone().applyQuaternion(QB.clone().invert()).normalize(), ba_bc_1 - ba_bc_0);
  b.quaternion.multiply(R);
  a.updateMatrixWorld(true);
  // the foot keeps the world rotation the clip gave it
  c.quaternion.copy(b.getWorldQuaternion(QB).invert().multiply(QC));
  c.updateMatrixWorld(true);
}

/** One foot's lock: given whether the clip plants it and where the clip puts it, where it should be. Pure. */
export class FootLock {
  constructor() {
    this.locked = false;
    this.at = [0, 0, 0];
    this.off = [0, 0, 0];
    this.vel = [0, 0, 0];
    this.last = null;
    this.spent = false; // let go while still planted: wait for the clip to lift the foot before grabbing again
    this.stepping = false; // let go while still planted, and stepping (lifted) back under the body
    this.span = 0; // how far that step had to go
  }

  /** planted: bool; clip: [x,y,z] in the world. Returns the [x,y,z] the foot should reach. */
  step(planted, clip, dt) {
    decayAll(this.off, this.vel, HALFLIFE, dt);
    const free = clip.map((x, k) => x + this.off[k]);
    if (!planted) this.spent = false;
    if (this.locked && (!planted || Math.hypot(this.at[0] - clip[0], this.at[2] - clip[2]) > UNLOCK)) {
      // let go: from where it was, spring back to the clip's foot
      this.locked = false;
      this.spent = planted;
      this.off = this.at.map((x, k) => x - clip[k]);
      this.stepping = planted;
      this.span = Math.hypot(this.off[0], this.off[2]);
      this.vel = [0, 0, 0];
      this.last = this.at;
      return this.at;
    }
    if (!this.locked && planted && !this.spent) {
      this.locked = true;
      this.at = free;
    }
    let out = this.locked ? this.at : free;
    if (this.stepping) {
      const left = Math.hypot(this.off[0], this.off[2]);
      if (!planted || left < LANDED) this.stepping = false;
      // lift on an arc over the way still to go: up as it leaves, down as it lands under the clip's foot
      else out = [out[0], out[1] + LIFT * Math.sin(Math.PI * Math.min(1, left / this.span)), out[2]];
    }
    this.last = out;
    return out;
  }

  reset() {
    this.locked = false;
    this.spent = false;
    this.stepping = false;
    this.off = [0, 0, 0];
    this.vel = [0, 0, 0];
  }
}

/** The legs of a character body: [{hip, knee, foot}] per foot in FEET order, or null if it has none. */
export function legsOf(body) {
  const legs = FEET.map((f) => {
    const side = f.replace("Foot", "");
    return { hip: boneOf(body, `${side}UpLeg`), knee: boneOf(body, `${side}Leg`), foot: boneOf(body, f) };
  });
  return legs.every((l) => l.hip && l.knee && l.foot) ? legs : null;
}
