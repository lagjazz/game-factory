// A fighter is drawn between its last two simulation steps (the sim steps at 60 Hz, a screen may draw at 180 Hz):
// drawn at the last step alone, a running hero jumps every third frame against a smoothly following camera and
// reads as a double image.
import { describe, expect, it } from "vitest";
import { clipTimeAt, drawnAt, yawAt } from "../brawler/tween.js";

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

describe("the pose between steps", () => {
  it("runs on evenly at 180 Hz, not one step in three", () => {
    const f = { clip: "jab", wasClip: "jab", wasT: 0.1, t: 0.1 + 1 / 60 };
    const at = [1 / 3, 2 / 3, 1].map((k) => clipTimeAt(f, k));
    expect(at[1] - at[0]).toBeCloseTo(at[2] - at[1]);
    expect(at[2]).toBeCloseTo(f.t);
  });
  it("starts a new clip at its beginning and holds still in a hitstop", () => {
    expect(clipTimeAt({ clip: "hook", wasClip: "jab", wasT: 0.3, t: 1 / 60 }, 0)).toBeCloseTo(0);
    expect(clipTimeAt({ clip: "jab", wasClip: "jab", wasT: 0.2, t: 0.2 }, 0.3)).toBeCloseTo(0.2);
    expect(clipTimeAt({ clip: "idle", wasClip: "idle", wasT: 1.99, t: 0.01 }, 0)).toBeCloseTo(0); // a loop begun again
  });
  it("turns the short way round", () => {
    expect(yawAt({ wasYaw: 3.1, yaw: -3.1 }, 0.5)).toBeCloseTo(-3.1 - (2 * Math.PI - 6.2) / 2);
    expect(yawAt({ wasYaw: 0, yaw: 0.4 }, 0.5)).toBeCloseTo(0.2);
  });
});
