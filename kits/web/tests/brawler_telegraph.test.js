import { describe, expect, it } from "vitest";
import { rushSpan, warns, windup } from "../brawler/telegraph.js";
import { LUNGE, TEMPO } from "../brawler/rules.js";

describe("the floor telegraph of a foe's big blow", () => {
  it("warns of heavy normals, specials and supers, never of a jab", () => {
    expect(warns({ kind: "normal", tier: "light" })).toBe(false);
    expect(warns({ kind: "normal", tier: "medium" })).toBe(false);
    expect(warns({ kind: "normal", tier: "heavy" })).toBe(true);
    expect(warns({ kind: "special", tier: "medium" })).toBe(true);
    expect(warns({ kind: "super", tier: "heavy" })).toBe(true);
  });

  it("lasts the wind-up as the move plays it (a heavy normal winds up slower) and reaches as far as the blow", () => {
    const row = { rate: 1, hits: [{ window: [0.36, 0.5], reach: 0.9 }] };
    const heavy = windup({ kind: "normal", tier: "heavy" }, row);
    expect(heavy.secs).toBeCloseTo(0.36 / TEMPO.heavy.wind);
    expect(heavy.reach).toBeCloseTo(0.9 + LUNGE.heavy + 0.35);
    const special = windup({ kind: "special", tier: "heavy", travel: 2 }, { ...row, rate: 1.5 });
    expect(special.secs).toBeCloseTo(0.36 / 1.5);
    expect(special.reach).toBeCloseTo(0.9 + 2 + 0.35);
  });

  it("a rush is marked from the moment it is announced to the blow, as far as the charge carries", () => {
    const row = { rate: 1, hits: [{ window: [0.3, 0.6], reach: 0.9 }] };
    const span = rushSpan({ kind: "special", tier: "medium", travel: 3 }, row, 32);
    expect(span.secs).toBeCloseTo(32 / 60 + 0.3);
    expect(span.reach).toBeCloseTo(0.9 + 3 + 0.35);
  });
});
