import { describe, expect, it } from "vitest";
import { arenaShape, clampInto, isOutside, spawnAt, reachOfArena } from "../brawler/arena.js";

describe("arena shape", () => {
  it("is a circle by default and a rectangle when bounds are given", () => {
    expect(arenaShape({ radius: 9 })).toEqual({ kind: "circle", r: 9 });
    expect(arenaShape({})).toEqual({ kind: "circle", r: 9 });
    expect(arenaShape({ bounds: [16, 10] })).toEqual({ kind: "rect", hw: 8, hd: 5 });
  });

  it("clamps into a circle", () => {
    const s = arenaShape({ radius: 5 });
    const [x, y] = clampInto(s, 10, 0, 0.4);
    expect(x).toBeCloseTo(4.6);
    expect(y).toBe(0);
    expect(clampInto(s, 1, 1, 0.4)).toEqual([1, 1]);
  });

  it("clamps into a rectangle on each axis", () => {
    const s = arenaShape({ bounds: [16, 10] });
    expect(clampInto(s, 20, -20, 0.4)).toEqual([7.6, -4.6]);
    expect(clampInto(s, 3, 2, 0.4)).toEqual([3, 2]);
  });

  it("knows when a shot has left the floor", () => {
    const c = arenaShape({ radius: 5 });
    const r = arenaShape({ bounds: [16, 10] });
    expect(isOutside(c, 10, 0, 6)).toBe(false);
    expect(isOutside(c, 12, 0, 6)).toBe(true);
    expect(isOutside(r, 0, 6, 2)).toBe(false);
    expect(isOutside(r, 0, 8, 2)).toBe(true);
    expect(isOutside(r, 15, 0, 6)).toBe(true);
  });

  it("spawns enemies inside the floor, spread across the far side", () => {
    for (const shape of [arenaShape({ radius: 9 }), arenaShape({ bounds: [18, 11] })]) {
      const pts = [0, 1, 2, 3].map((n) => spawnAt(shape, n, 4));
      for (const [x, y] of pts) {
        const [cx, cy] = clampInto(shape, x, y, 0.4);
        expect(cx).toBeCloseTo(x);
        expect(cy).toBeCloseTo(y);
        expect(y).toBeGreaterThan(0);
      }
      expect(new Set(pts.map((p) => p[0].toFixed(2))).size).toBe(4);
    }
  });

  it("gives a reach (the farthest floor point) for camera and scenery", () => {
    expect(reachOfArena(arenaShape({ radius: 9 }))).toBe(9);
    expect(reachOfArena(arenaShape({ bounds: [6, 8] }))).toBeCloseTo(5);
  });
});
