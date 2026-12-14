import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { analyseGait, phaseAt, plantedAt, timeAt, trackClip } from "../core/anim/gait.js";

// An in-place walk along +z at `speed`: each foot is planted half the cycle, sliding back under the still hips,
// then lifts and swings forward. The left foot plants at `start` of the cycle.
function walkTracks(speed, cycle = 1, n = 60, start = 0.25, rootMotion = false) {
  const dt = cycle / n;
  const stride = (speed * cycle) / 2;
  const foot = (shift) =>
    Array.from({ length: n }, (_, i) => {
      const u = (((i * dt - start) / cycle + shift) % 1 + 1) % 1; // 0..0.5 planted, 0.5..1 swinging
      const drift = rootMotion ? speed * i * dt : 0;
      if (u < 0.5) return [shift ? -0.1 : 0.1, 0.08, stride / 2 - u * 2 * stride + drift];
      const s = (u - 0.5) * 2;
      return [shift ? -0.1 : 0.1, 0.08 + Math.sin(s * Math.PI) * 0.15, -stride / 2 + s * stride + drift];
    });
  const hips = Array.from({ length: n }, (_, i) => [0, 1, rootMotion ? speed * i * dt : 0]);
  return { dt, hips, feet: [foot(0), foot(0.5)] };
}

describe("gait from a clip", () => {
  it("finds how fast an in-place walk carries the body, and which way", () => {
    const g = analyseGait(walkTracks(1.4));
    expect(g.speed).toBeCloseTo(1.4, 1);
    expect(g.dir[1]).toBeGreaterThan(0.95);
  });

  it("gives the same answer for a clip that moves its hips instead", () => {
    expect(analyseGait(walkTracks(3.2, 0.6, 36, 0.1, true)).speed).toBeCloseTo(3.2, 0);
  });

  it("marks each foot planted about half the cycle, never both off the ground in a walk", () => {
    const g = analyseGait(walkTracks(1.4));
    for (const c of g.contacts) {
      const share = c.filter(Boolean).length / c.length;
      expect(share).toBeGreaterThan(0.4);
      expect(share).toBeLessThan(0.7);
    }
    expect(g.contacts[0].some((c, i) => !c && !g.contacts[1][i])).toBe(false);
  });

  it("starts the step cycle where the left foot plants, so two clips can switch in step", () => {
    const g = analyseGait(walkTracks(1.4, 1, 60, 0.25));
    expect(g.start).toBeCloseTo(0.25, 1);
    expect(phaseAt(g, g.start)).toBeCloseTo(0, 5);
    expect(timeAt(g, phaseAt(g, 0.6))).toBeCloseTo(0.6, 5);
    expect(plantedAt(g, g.start + 0.1)[0]).toBe(true);
    expect(plantedAt(g, g.start + 0.7)[0]).toBe(false);
  });
});

describe("a foot dragged low along the ground", () => {
  it("is swinging, not planted, while it moves forward with the body", () => {
    // like a limping walk: the left foot stays within a few cm of the ground for its whole swing
    const t = walkTracks(1.4);
    t.feet[0] = t.feet[0].map(([x, y, z]) => [x, 0.08 + (y - 0.08) * 0.1, z]);
    const g = analyseGait(t);
    const share = g.contacts[0].filter(Boolean).length / g.contacts[0].length;
    expect(share).toBeLessThan(0.6);
    expect(g.speed).toBeCloseTo(1.4, 1);
  });
});

describe("sampling a real skeleton", () => {
  it("reads hips and feet positions frame by frame", () => {
    const root = new THREE.Group();
    const hips = Object.assign(new THREE.Bone(), { name: "Hips" });
    const left = Object.assign(new THREE.Bone(), { name: "LeftFoot" });
    const right = Object.assign(new THREE.Bone(), { name: "RightFoot" });
    hips.position.set(0, 1, 0);
    left.position.set(0.1, -0.9, 0);
    right.position.set(-0.1, -0.9, 0);
    hips.add(left, right);
    root.add(hips);
    const clip = new THREE.AnimationClip("walk", 1, [
      new THREE.VectorKeyframeTrack("LeftFoot.position", [0, 1], [0.1, -0.9, 0.3, 0.1, -0.9, -0.3]),
    ]);
    const t = trackClip(root, clip);
    expect(t.hips[0][1]).toBeCloseTo(1, 5);
    expect(t.feet[0][0][2]).toBeCloseTo(0.3, 5);
    expect(t.feet[0][t.feet[0].length - 1][2]).toBeLessThan(-0.25);
  });
});
