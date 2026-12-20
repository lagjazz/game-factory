import { describe, expect, it } from "vitest";
import { chargeOf, lookOf } from "../brawler/kiball.js";
import { shotPalette } from "../brawler/vfx.js";

const row = { fps: 30, hits: [{ window: [0.5, 0.6], limb: "rhand" }], limbs: { rhand: Array.from({ length: 30 }, (_, i) => [0.2 + i * 0.02, 0, 1.0]) } };
const fighter = (over) => ({ x: 1, y: 2, z: 0, yaw: 0, scale: 1, state: "attack", t: 0.25, spawned: false, row, move: { projectile: { look: "tide" } }, ...over });

describe("the ki gathering at the palms before a fireball", () => {
  it("grows through the start-up at the hand that throws, then is gone once the ball leaves", () => {
    const c = chargeOf(fighter());
    expect(c.k).toBeCloseTo(0.5);
    expect(c.look).toBe("tide");
    expect(c.at[0]).toBeCloseTo(1 + 0.2 + 7 * 0.02);
    expect(c.at[1]).toBeCloseTo(2);
    expect(c.at[2]).toBeCloseTo(1.0);
    expect(chargeOf(fighter({ spawned: true }))).toBeNull();
  });

  it("is only for a move that throws a ball, being played", () => {
    expect(chargeOf(fighter({ move: { tier: "heavy" } }))).toBeNull();
    expect(chargeOf(fighter({ state: "idle" }))).toBeNull();
    expect(chargeOf(fighter({ move: { projectile: { look: "ember" } } })).look).toBe("ember");
  });

  it("stands in front of the chest when the clip has no hand track", () => {
    const c = chargeOf(fighter({ row: { hits: [{ window: [0.5, 0.6] }] } }));
    expect(c.at[0]).toBeCloseTo(1.55);
    expect(c.at[2]).toBeCloseTo(1.1);
  });
});

describe("a ball's look", () => {
  it("gathers red at the palms when the heavy punch throws the red ball", () => {
    const move = { projectile: { look: "tide", by_button: { HP: { look: "crimson" } } } };
    expect(chargeOf(fighter({ move, button: "HP" })).look).toBe("crimson");
    expect(chargeOf(fighter({ move, button: "LP" })).look).toBe("tide");
  });
  it("falls back to the blue ki, and the red ki throws molten sparks", () => {
    expect(lookOf("nonsense")).toBe("tide");
    expect(lookOf("crimson")).toBe("crimson");
    expect(shotPalette("crimson")).toBe("molten");
    expect(shotPalette(undefined)).toBe("tide");
  });
  it("Yan's feather dart is a jade ball that throws jade sparks", () => {
    expect(lookOf("jade")).toBe("jade");
    expect(shotPalette("jade")).toBe("jade");
  });
});
