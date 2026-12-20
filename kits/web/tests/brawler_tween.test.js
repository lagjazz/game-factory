// A fighter is drawn between its last two simulation steps (the sim steps at 60 Hz, a screen may draw at 180 Hz):
// drawn at the last step alone, a running hero jumps every third frame against a smoothly following camera and
// reads as a double image.
import { describe, expect, it } from "vitest";
import { drawnAt } from "../brawler/tween.js";

describe("drawn between steps", () => {
  it("is the last step's place blended toward this one by how far the clock is into the next step", () => {
    const f = { x: 1.1, y: 2, z: 0, was: [1, 2, 0] };
    expect(drawnAt(f, 0)).toEqual([1, 2, 0]);
    const [x] = drawnAt(f, 0.5);
    expect(x).toBeCloseTo(1.05, 6);
    expect(drawnAt(f, 1)[0]).toBeCloseTo(1.1, 6);
  });

  it("a fighter with no last step, or one that jumped (a checkpoint, a spawn), is drawn where it is", () => {
    expect(drawnAt({ x: 3, y: 4, z: 0 }, 0.5)).toEqual([3, 4, 0]);
    expect(drawnAt({ x: 30, y: 4, z: 0, was: [0, 4, 0] }, 0.5)).toEqual([30, 4, 0]);
  });
});
