import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FootLock, legsOf, twoBoneIK } from "../core/anim/footlock.js";

function leg() {
  const root = new THREE.Group();
  const hip = Object.assign(new THREE.Bone(), { name: "LeftUpLeg" });
  const knee = Object.assign(new THREE.Bone(), { name: "LeftLeg" });
  const foot = Object.assign(new THREE.Bone(), { name: "LeftFoot" });
  hip.position.set(0, 1, 0);
  knee.position.set(0, -0.45, 0.02); // a slightly bent knee
  foot.position.set(0, -0.45, -0.02);
  hip.add(knee);
  knee.add(foot);
  root.add(hip);
  root.updateMatrixWorld(true);
  return { root, hip, knee, foot };
}

describe("two-bone IK", () => {
  it("puts the foot on a point it can reach, bones keeping their length", () => {
    const { hip, knee, foot } = leg();
    const target = new THREE.Vector3(0.1, 0.25, 0.2);
    twoBoneIK(hip, knee, foot, target);
    const got = foot.getWorldPosition(new THREE.Vector3());
    expect(got.distanceTo(target)).toBeLessThan(1e-3);
    expect(knee.getWorldPosition(new THREE.Vector3()).distanceTo(hip.getWorldPosition(new THREE.Vector3()))).toBeCloseTo(Math.hypot(0.45, 0.02), 4);
  });

  it("keeps the foot's world rotation", () => {
    const { hip, knee, foot } = leg();
    const before = foot.getWorldQuaternion(new THREE.Quaternion());
    twoBoneIK(hip, knee, foot, new THREE.Vector3(0, 0.3, 0.25));
    expect(foot.getWorldQuaternion(new THREE.Quaternion()).angleTo(before)).toBeLessThan(1e-4);
  });

  it("reaches as far as it can toward a point out of reach", () => {
    const { hip, knee, foot } = leg();
    twoBoneIK(hip, knee, foot, new THREE.Vector3(0, -2, 0));
    expect(foot.getWorldPosition(new THREE.Vector3()).y).toBeLessThan(0.11);
  });

  it("finds a rig's legs by their Mixamo names", () => {
    const { root } = leg();
    expect(legsOf(root)).toBeNull(); // only the left one
  });
});

describe("foot lock", () => {
  it("holds a planted foot still while the clip's foot slides under it", () => {
    const lock = new FootLock();
    const first = lock.step(true, [0, 0, 0], 1 / 60);
    const later = lock.step(true, [0, 0, -0.1], 1 / 60);
    expect(later).toEqual(first);
  });

  it("lets go when the foot lifts, then springs to the clip without a jump", () => {
    const lock = new FootLock();
    lock.step(true, [0, 0, 0], 1 / 60);
    lock.step(true, [0, 0, -0.2], 1 / 60);
    const lift = lock.step(false, [0, 0.05, -0.2], 1 / 60);
    expect(lift[2]).toBeCloseTo(0, 5); // still where it stood on the frame it lets go
    let p = lift;
    for (let i = 0; i < 60; i += 1) p = lock.step(false, [0, 0.05, -0.2], 1 / 60);
    expect(p[2]).toBeCloseTo(-0.2, 2);
  });

  it("lets go when the body has gone too far from it", () => {
    const lock = new FootLock();
    lock.step(true, [0, 0, 0], 1 / 60);
    lock.step(true, [0, 0, -0.5], 1 / 60);
    expect(lock.locked).toBe(false);
  });

  it("steps rather than skates back when the body has gone too far from it", () => {
    const lock = new FootLock();
    lock.step(true, [0, 0, 0], 1 / 60);
    lock.step(true, [0, 0, -0.4], 1 / 60); // let go here
    let top = 0;
    let p = null;
    for (let i = 0; i < 40; i += 1) {
      p = lock.step(true, [0, 0, -0.4], 1 / 60);
      if (i < 10) expect(lock.stepping).toBe(true);
      top = Math.max(top, p[1]);
    }
    expect(top).toBeGreaterThan(0.04); // the foot lifts off the ground on its way
    expect(p[1]).toBeCloseTo(0, 2); // and comes down where the clip has it
    expect(p[2]).toBeCloseTo(-0.4, 2);
    expect(lock.stepping).toBe(false);
  });

  it("does not grab the foot again until it has lifted and come down", () => {
    // a lock let go for distance must not re-lock on the next frame and stutter along every other frame
    const lock = new FootLock();
    lock.step(true, [0, 0, 0], 1 / 60);
    let z = -0.5;
    lock.step(true, [0, 0, z], 1 / 60);
    let last = null;
    for (let i = 0; i < 20; i += 1) {
      z -= 0.02;
      last = lock.step(true, [0, 0, z], 1 / 60);
      expect(lock.locked).toBe(false);
    }
    expect(last[2]).toBeLessThan(-0.5);
    lock.step(false, [0, 0.1, z], 1 / 60);
    lock.step(true, [0, 0, z], 1 / 60);
    expect(lock.locked).toBe(true);
  });
});
