import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { legWarp, warpLegs } from "../core/anim/warp.js";

function body() {
  const root = new THREE.Group();
  const hips = Object.assign(new THREE.Bone(), { name: "Hips" });
  const spine = Object.assign(new THREE.Bone(), { name: "Spine" });
  const head = Object.assign(new THREE.Bone(), { name: "Head" });
  const foot = Object.assign(new THREE.Bone(), { name: "LeftFoot" });
  hips.position.set(0, 1, 0);
  spine.position.set(0, 0.2, 0);
  head.position.set(0, 0.5, 0.1);
  foot.position.set(0, -0.9, 0.2);
  hips.add(spine, foot);
  spine.add(head);
  root.add(hips);
  root.rotation.y = 0.7; // a body facing some way in the world
  root.updateMatrixWorld(true);
  return { root, hips, spine, head, foot };
}
const yawOf = (o) => {
  const d = new THREE.Vector3(0, 0, 1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
  return Math.atan2(d.x, d.z);
};

describe("orientation warping", () => {
  it("turns the legs about the world's up and keeps the upper body where it faced", () => {
    const b = body();
    const head = yawOf(b.head);
    const hips = yawOf(b.hips);
    warpLegs(b.root, b.hips, [b.spine], 0.5);
    expect(yawOf(b.hips) - hips).toBeCloseTo(0.5, 5);
    expect(yawOf(b.head)).toBeCloseTo(head, 5);
  });

  it("does nothing without the bones", () => {
    const b = body();
    expect(() => warpLegs(b.root, null, [], 0.5)).not.toThrow();
  });
});

describe("which way one forward clip should go", () => {
  it("walks forward with the legs turned to a sideways move", () => {
    const w = legWarp(Math.PI / 2);
    expect(w.back).toBe(false);
    expect(w.angle).toBeCloseTo(Math.PI / 2, 5);
  });

  it("plays the clip backwards for a move behind, legs turned from straight back", () => {
    const w = legWarp(Math.PI - 0.3);
    expect(w.back).toBe(true);
    expect(w.angle).toBeCloseTo(-0.3, 5);
  });

  it("never turns the legs further than the most", () => {
    expect(Math.abs(legWarp(1.5, 0.8).angle)).toBeCloseTo(0.8, 5);
  });
});
