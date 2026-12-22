// The time of day along a chapter's walk (brawler/looks.js).
import { describe, expect, it } from "vitest";
import { LOOK, lightAt } from "../brawler/looks.js";

const HOURS = [{ x: 0, look: "mist" }, { x: 80, look: "forenoon", over: 20 }, { x: 300, look: "dusk" }];

describe("the light of a walk", () => {
  it("is one look all the way without hours", () => expect(lightAt(undefined, 50, LOOK.noon)).toBe(LOOK.noon));
  it("holds each hour, then turns into the next", () => {
    expect(lightAt(HOURS, 0).power).toBe(LOOK.mist.power);
    expect(lightAt(HOURS, 59).fog).toBe(LOOK.mist.fog);
    expect(lightAt(HOURS, 80).fog).toBe(LOOK.forenoon.fog);
    expect(lightAt(HOURS, 200).up).toBe(LOOK.forenoon.up);
    expect(lightAt(HOURS, 320).sun).toBe(LOOK.dusk.sun);
  });
  it("blends between, channel by channel, and never jumps", () => {
    const mid = lightAt(HOURS, 70);
    expect(mid.up).toBeCloseTo((LOOK.mist.up + LOOK.forenoon.up) / 2);
    expect(mid.fog & 255).toBeCloseTo(((LOOK.mist.fog & 255) + (LOOK.forenoon.fog & 255)) / 2, -1);
    let was = lightAt(HOURS, 55).power;
    for (let x = 55; x < 90; x += 0.25) {
      const now = lightAt(HOURS, x).power;
      expect(Math.abs(now - was)).toBeLessThan(0.05);
      was = now;
    }
  });
});
