import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { pointGun } from "../shooter/point.js";

// a hand turned some odd way, a gun in it with its barrel along +Y and the muzzle 0.6 up the barrel
const rig = () => {
  const hand = new THREE.Object3D();
  hand.position.set(0.3, 1.3, 0.1);
  hand.rotation.set(0.4, -1.1, 1.4);
  const holder = new THREE.Object3D();
  holder.position.set(0.02, 0.05, -0.01);
  holder.rotation.set(-1.2, 0.2, 0.1);
  hand.add(holder);
  hand.updateWorldMatrix(true, true);
  return { holder, rest: holder.quaternion.clone(), tip: new THREE.Vector3(0, 0.6, 0.03) };
};
const barrel = (holder, tip) => {
  holder.updateWorldMatrix(true, false);
  const m = holder.localToWorld(tip.clone());
  return { m, dir: new THREE.Vector3(0, 1, 0).applyQuaternion(holder.getWorldQuaternion(new THREE.Quaternion())) };
};

describe("pointing a held gun", () => {
  it("turns the barrel onto the target, so a beam out of the muzzle along it reaches the target", () => {
    const { holder, tip } = rig();
    const { m, dir } = barrel(holder, tip);
    const target = m.clone().add(dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.3).multiplyScalar(8));
    pointGun(holder, tip, target);
    const after = barrel(holder, tip);
    const want = target.clone().sub(after.m).normalize();
    expect(after.dir.angleTo(want)).toBeLessThan(0.01);
  });
  it("leaves a gun held far off on purpose as it is", () => {
    const { holder, tip, rest } = rig();
    const { m, dir } = barrel(holder, tip);
    const target = m.clone().sub(dir.clone().multiplyScalar(5)); // straight behind
    pointGun(holder, tip, target, 0.5);
    expect(holder.quaternion.angleTo(rest)).toBe(0);
  });
});
