import { describe, expect, it } from "vitest";
import { damper, decay, negexp, quatToVec, vecToQuat } from "../core/anim/spring.js";

describe("springs", () => {
  it("negexp is close to exp(-x)", () => {
    for (const x of [0, 0.1, 0.5, 1, 2, 4]) expect(Math.abs(negexp(x) - Math.exp(-x))).toBeLessThan(0.02);
  });

  it("a damper closes half the gap in one half-life, whatever the frame rate", () => {
    let a = 0;
    for (let i = 0; i < 6; i += 1) a = damper(a, 1, 0.3, 0.05);
    const b = damper(0, 1, 0.3, 0.3);
    expect(a).toBeCloseTo(0.5, 1);
    expect(b).toBeCloseTo(0.5, 1);
  });

  it("a decaying offset settles at zero without crossing it", () => {
    let x = 1;
    let v = 0;
    let lowest = 1;
    for (let i = 0; i < 120; i += 1) {
      [x, v] = decay(x, v, 0.1, 1 / 60);
      lowest = Math.min(lowest, x);
    }
    expect(Math.abs(x)).toBeLessThan(1e-3);
    expect(lowest).toBeGreaterThan(-1e-3);
  });

  it("a moving offset carries on a little, then comes back: no jerk at the switch", () => {
    let [x, v] = [0, 2];
    [x, v] = decay(x, v, 0.15, 1 / 60);
    expect(x).toBeGreaterThan(0);
    for (let i = 0; i < 200; i += 1) [x, v] = decay(x, v, 0.15, 1 / 60);
    expect(Math.abs(x)).toBeLessThan(1e-3);
  });

  it("rotation vectors round-trip, the short way round", () => {
    const q = [0, Math.sin(0.4), 0, Math.cos(0.4)];
    const back = vecToQuat(quatToVec(q));
    q.forEach((c, i) => expect(back[i]).toBeCloseTo(c, 6));
    expect(quatToVec([0, -Math.sin(0.4), 0, -Math.cos(0.4)])[1]).toBeCloseTo(0.8, 6);
  });
});
