import { describe, expect, it } from "vitest";
import { eject, feel, flyCasing } from "../shooter/feel.js";

const W = {
  rifle: { damage: 18, rate: 8 },
  shotgun: { damage: 14, pellets: 8, rate: 1.2 },
  sniper: { damage: 95, rate: 0.9 },
  smg: { damage: 11, rate: 13 },
  launcher: { damage: 120, splash: 2.5, pierce: true },
};
const flat = () => 0;
const land = (c) => {
  let bounces = 0;
  for (let t = 0; t < 4 && !c.rest; t += 1 / 60) {
    c = flyCasing(c, 1 / 60, flat);
    bounces += c.bounced ? 1 : 0;
  }
  return { c, bounces };
};

describe("how each gun feels", () => {
  it("throws the right case, or none", () => {
    expect(feel(W.rifle).casing).toBe("brass");
    expect(feel(W.shotgun).casing).toBe("shell");
    expect(feel(W.sniper).casing).toBe("big");
    expect(feel(W.launcher).casing).toBe(null);
  });
  it("kicks harder the harder it hits, and a fast light gun barely", () => {
    const [smg, rifle, shotgun, sniper] = [W.smg, W.rifle, W.shotgun, W.sniper].map((w) => feel(w).kick);
    expect(smg).toBeLessThan(rifle);
    expect(rifle).toBeLessThan(shotgun);
    expect(rifle * 3).toBeLessThan(sniper);
    expect(feel(W.sniper).flash).toBeGreaterThan(feel(W.rifle).flash);
  });
  it("works the action after a shotgun or a sniper shot, not after a rifle shot", () => {
    expect(feel(W.shotgun).action).toBeGreaterThan(0);
    expect(feel(W.sniper).action).toBeGreaterThan(0);
    expect(feel(W.rifle).action).toBe(0);
  });
});

describe("spent cases", () => {
  it("fly out to the right of the gun, bounce and lie still", () => {
    const yaw = Math.PI / 2; // aiming up the map: right is +x
    const c0 = eject([0, 0, 1.3], yaw, "brass", () => 0.5);
    expect(c0.vx).toBeGreaterThan(0);
    const { c, bounces } = land(c0);
    expect(c.rest).toBe(true);
    expect(c.z).toBe(0);
    expect(bounces).toBeGreaterThanOrEqual(1);
    expect(c.x).toBeGreaterThan(0.4);
    expect(c.x).toBeLessThan(3);
    expect(Math.abs(c.y)).toBeLessThan(1.5);
  });
  it("keeps the case it was given: a step makes a new one", () => {
    const c0 = eject([0, 0, 1.3], 0, "shell", () => 0.5);
    const c1 = flyCasing(c0, 1 / 60, flat);
    expect(c1).not.toBe(c0);
    expect(c0.z).toBe(1.3);
  });
  it("lands on the ground where it is, not at zero", () => {
    const { c } = land(eject([0, 0, 1.3], 0, "brass", () => 0.5));
    const hill = () => 2;
    let h = eject([0, 0, 3.3], 0, "brass", () => 0.5);
    for (let t = 0; t < 4 && !h.rest; t += 1 / 60) h = flyCasing(h, 1 / 60, hill);
    expect(h.rest).toBe(true);
    expect(h.z).toBe(2);
    expect(c.rest).toBe(true);
  });
});
