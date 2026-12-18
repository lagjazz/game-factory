import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BIGGER, exaggerate, SWING } from "../core/anim/exaggerate.js";

const about = (axis, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis).normalize(), a).toArray();
const angleBetween = (a, b) => new THREE.Quaternion(...a).angleTo(new THREE.Quaternion(...b));

describe("exaggerated blows", () => {
  it("turns a bone k times as far from the stance, about the same axis", () => {
    const rest = about([0, 1, 0], 0.2);
    const q = new THREE.Quaternion(...rest).multiply(new THREE.Quaternion(...about([1, 0, 0], 0.5))).toArray();
    const big = exaggerate(rest, q, 1.4);
    expect(angleBetween(rest, big)).toBeCloseTo(0.7, 5);
    // same way: the bigger pose lies past q on the path from rest
    expect(angleBetween(q, big)).toBeCloseTo(0.2, 5);
  });
  it("gives the pose back at k = 1 and stops short of wrapping a limb round", () => {
    const rest = about([0, 0, 1], 0.3);
    const q = about([0, 0, 1], 1.2);
    expect(angleBetween(exaggerate(rest, q, 1), q)).toBeLessThan(1e-6);
    expect(angleBetween(rest, exaggerate(rest, about([0, 0, 1], 0.3 + 2.8), 2))).toBeLessThanOrEqual((170 * Math.PI) / 180 + 1e-6);
  });
  it("swings the back, arms and legs, never the hips, hands, feet or head; heavier blows more", () => {
    for (const b of ["Spine1", "LeftArm", "RightForeArm", "LeftUpLeg", "RightLeg", "LeftShoulder"]) expect(SWING.test(b)).toBe(true);
    for (const b of ["Hips", "LeftHand", "RightFoot", "Head", "Neck", "RightToeBase"]) expect(SWING.test(b)).toBe(false);
    expect(BIGGER.heavy).toBeGreaterThan(BIGGER.light);
  });
});
