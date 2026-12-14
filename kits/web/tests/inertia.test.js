import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Inertia } from "../core/anim/inertia.js";

const angle = (b) => 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.w)));

describe("inertialization", () => {
  it("leaves a pose alone when no clip changed", () => {
    const bone = new THREE.Bone();
    const ine = new Inertia([bone]);
    bone.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
    ine.apply(1 / 60);
    expect(angle(bone)).toBeCloseTo(0.5, 5);
  });

  it("starts the new clip from what was on screen and eases into it", () => {
    const bone = new THREE.Bone();
    const ine = new Inertia([bone]);
    const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1);
    for (let i = 0; i < 3; i += 1) {
      bone.quaternion.copy(turned);
      ine.apply(1 / 60);
    }
    ine.jump();
    const seen = [];
    for (let i = 0; i < 60; i += 1) {
      bone.quaternion.identity(); // the new clip holds the bone straight
      ine.apply(1 / 60);
      seen.push(angle(bone));
    }
    expect(seen[0]).toBeGreaterThan(0.9); // no pop on the first frame
    expect(seen[59]).toBeLessThan(0.01); // and the new clip is reached
    for (let i = 1; i < seen.length; i += 1) expect(seen[i]).toBeLessThanOrEqual(seen[i - 1] + 1e-6);
  });

  it("eases the hips' position too", () => {
    const hips = new THREE.Bone();
    const ine = new Inertia([hips], { moved: [hips] });
    hips.position.set(0, 1, 0);
    ine.apply(1 / 60);
    ine.jump();
    hips.position.set(0, 0.6, 0); // the new clip crouches
    ine.apply(1 / 60);
    expect(hips.position.y).toBeGreaterThan(0.95);
    for (let i = 0; i < 60; i += 1) {
      hips.position.set(0, 0.6, 0);
      ine.apply(1 / 60);
    }
    expect(hips.position.y).toBeCloseTo(0.6, 2);
  });
});
