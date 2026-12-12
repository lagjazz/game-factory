import { describe, expect, it } from "vitest";
import { ORDER, TIMES, blend, timeOfWave } from "../td/mood.js";

describe("time of day", () => {
  it("runs from the first wave to the last", () => {
    expect(timeOfWave(-1, 10)).toBe(0);
    expect(timeOfWave(0, 10)).toBe(0);
    expect(timeOfWave(9, 10)).toBe(1);
    expect(timeOfWave(20, 10)).toBe(1);
    expect(timeOfWave(3, 1)).toBe(0);
  });
  it("a battle starts in low golden light and ends at night", () => {
    expect(blend(ORDER.battle, 0).sun).toBe(TIMES.golden.sun);
    expect(blend(ORDER.battle, 0.5).power).toBeCloseTo(TIMES.dusk.power);
    expect(blend(ORDER.battle, 1).haze).toBe(TIMES.night.haze);
  });
  it("blends numbers, colours and tints between two times", () => {
    const half = blend(["afternoon", "dusk"], 0.5);
    expect(half.up).toBeCloseTo((TIMES.afternoon.up + TIMES.dusk.up) / 2);
    expect(half.dark[2]).toBeCloseTo((TIMES.afternoon.dark[2] + TIMES.dusk.dark[2]) / 2);
    expect(half.sun).not.toBe(TIMES.afternoon.sun);
    expect(half.sun).not.toBe(TIMES.dusk.sun);
  });
  it("a fixed time never changes", () => {
    expect(blend(ORDER.night, 0.7)).toEqual(TIMES.night);
    expect(Object.keys(ORDER)).toEqual(["day", "dusk", "night", "battle"]);
  });
});
