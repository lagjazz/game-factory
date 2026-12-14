import { describe, expect, it } from "vitest";
import { alongSegment, overBox, standing } from "../shooter/props.js";

describe("fitting a model over the cover it stands for", () => {
  it("tiles a long barrier run instead of stretching one", () => {
    const p = alongSegment("barrier", 0, 0, 6, 0, [2, 1, 0.6], 1.0, 0.6);
    expect(p).toHaveLength(3);
    expect(p.map((q) => q.x)).toEqual([1, 3, 5]);
    expect(p[0].sx).toBeCloseTo(1);
    expect(p[0].sy).toBeCloseTo(1);
  });

  it("turns copies along the run", () => {
    const [p] = alongSegment("sandbag", 0, 0, 0, 1.6, [1.6, 0.9, 0.7], 0.9, 0.7);
    expect(p.yaw).toBeCloseTo(Math.PI / 2);
    expect(p.y).toBeCloseTo(0.8);
  });

  it("keeps a car's shape and fits its length", () => {
    const p = overBox(0, 0, 4.2, 0, [4.0, 1.4, 1.8], 1.45, 1.9, true);
    expect(p.sx).toBeCloseTo(1.05);
    expect(p.sy).toBeCloseTo(1.05);
    expect(p.x).toBeCloseTo(2.1);
  });

  it("stretches a heap to its box", () => {
    const p = overBox(0, 0, 1.6, 0, [2, 0.8, 1.5], 1.0, 1.2, false);
    expect([p.sx, p.sy, p.sz].map((v) => +v.toFixed(2))).toEqual([0.8, 1.25, 0.8]);
  });

  it("stands a tree as tall as asked", () => {
    const p = standing(1, 2, 0.3, [6.8, 7.4, 6.5], 7.4 * 1.2);
    expect(p.sx).toBeCloseTo(1.2);
    expect(p.sy).toBeCloseTo(1.2);
  });
});
