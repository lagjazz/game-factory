// What stands in the rooms and lies about the streets of a town (shooter/interiors.js): picture only, so it must keep
// out of everybody's way: big pieces against a wall, never before a door or a window, the rest too low to matter.
import { describe, expect, it } from "vitest";
import { DEEP, furnish, litter } from "../shooter/interiors.js";
import { makeTown } from "../shooter/level/town.js";

const town = makeTown({ seed: 4, size: [-60, -22, 60, 22], zones: [{ type: "street", length: 40 }, { type: "square", length: 40 }, { type: "street", length: 40 }] });
const pieces = furnish(town, town.cover);

describe("rooms", () => {
  it("get furniture, the same each time", () => {
    expect(pieces.length).toBeGreaterThan(town.buildings.length * 2);
    expect(JSON.stringify(furnish(town, town.cover))).toBe(JSON.stringify(pieces));
    expect(new Set(pieces.map((p) => p.kind)).size).toBeGreaterThan(6);
  });
  it("keep every piece inside its house", () => {
    for (const p of pieces) expect(town.buildings.some(({ foot: [x0, y0, x1, y1] }) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1)).toBe(true);
  });
  it("keep tall pieces against a wall, clear of doors", () => {
    const doors = town.buildings.flatMap((b) => b.doors);
    const tall = pieces.filter((p) => p.h > 0.25);
    expect(tall.length).toBeGreaterThan(20);
    for (const p of tall) {
      expect(p.d).toBeLessThanOrEqual(DEEP);
      expect(p.toWall).toBeLessThan(0.05);
      for (const [x, y] of doors) expect(Math.hypot(p.x - x, p.y - y)).toBeGreaterThan(1.5);
    }
  });
});

describe("the street", () => {
  it("is littered along walls and kerbs, the same each time", () => {
    const list = litter(town, town.cover);
    expect(list.length).toBeGreaterThan(60);
    expect(JSON.stringify(litter(town, town.cover))).toBe(JSON.stringify(list));
    for (const p of list) expect(town.buildings.some(({ foot: [x0, y0, x1, y1] }) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1)).toBe(false);
  });
});
