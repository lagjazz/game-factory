// A slow card gets fewer pixels, a fast one is left alone (core/quality.js).
import { describe, expect, it } from "vitest";
import { STEPS, makeQuality } from "../core/quality.js";

const run = (fps, seconds, q = makeQuality()) => {
  const steps = [];
  for (let t = 0; t < seconds; t += 1 / fps) {
    const s = q.frame(1 / fps);
    if (s) steps.push(s);
  }
  return { q, steps };
};

describe("the picture's quality", () => {
  it("stays as it is at 60 and at 180 frames a second", () => {
    expect(run(60, 60).steps).toEqual([]);
    expect(run(180, 60).steps).toEqual([]);
  });
  it("goes down a step on a slow card, two on a very slow one, and never past the last", () => {
    expect(run(40, 7).q.level).toBe(1);
    expect(run(20, 7).q.level).toBe(2);
    expect(run(20, 120).q.level).toBe(STEPS.length - 1);
  });
  it("does not mind a short slow spell at the start, or a tab left alone", () => {
    expect(run(15, 2.5).steps).toEqual([]);
    const q = makeQuality();
    for (let i = 0; i < 30; i++) expect(q.frame(1.5)).toBeNull();
  });
});
