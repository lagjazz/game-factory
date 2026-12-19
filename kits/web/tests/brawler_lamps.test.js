// A chapter's lamps (arena.lights along a long route): only the few nearest the hero are real lights, and each fades
// out with distance before it is handed to another lamp, so the switch is never seen.
import { describe, expect, it } from "vitest";
import { chunkKey, lampPool } from "../brawler/lamps.js";

const lamps = Array.from({ length: 30 }, (_, i) => ({ at: [0, i * 8, 3], power: 20 }));

describe("lamp pool", () => {
  it("lights the n lamps nearest the focus, the rest stay dark", () => {
    const lit = lampPool(lamps, 0, 40, 5);
    expect(lit).toHaveLength(5);
    expect(lit.map((l) => l.lamp.at[1]).sort((a, b) => a - b)).toEqual([24, 32, 40, 48, 56]);
  });

  it("near lamps burn at full power and fade to nothing by the far edge", () => {
    const lit = lampPool(lamps, 0, 40, 5, { near: 10, far: 18 });
    const at = (y) => lit.find((l) => l.lamp.at[1] === y).power;
    expect(at(40)).toBe(20);
    expect(at(32)).toBe(20);
    expect(at(24)).toBeLessThan(20);
    expect(at(24)).toBeGreaterThan(0);
    const far = lampPool([{ at: [0, 100, 3], power: 20 }], 0, 0, 5, { near: 10, far: 18 });
    expect(far[0].power).toBe(0);
  });

  it("with fewer lamps than lights, every lamp is lit", () => {
    expect(lampPool(lamps.slice(0, 2), 0, 0, 5)).toHaveLength(2);
  });
});

describe("chunks", () => {
  it("groups ground into squares, so props out of view are skipped together", () => {
    expect(chunkKey(1, 1, 48)).toBe(chunkKey(47, 40, 48));
    expect(chunkKey(1, 1, 48)).not.toBe(chunkKey(49, 1, 48));
    expect(chunkKey(-1, 1, 48)).not.toBe(chunkKey(1, 1, 48));
  });
});
