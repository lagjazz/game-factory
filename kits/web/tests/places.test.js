// The places a town is made of besides streets (shooter/level/places.js): every one, on every seed, makes a map that
// passes the level check, and has the thing one knows it by.
import { describe, expect, it } from "vitest";
import { buildLevel } from "../shooter/level/build.js";
import { PLACES, RIVER } from "../shooter/level/places.js";
import { scoreMap } from "../shooter/level/score.js";
import { makeNav, solidsOf } from "../shooter/map.js";
import example from "../specs/shooter.json";

const FIGHT = { park: { trooper: 4 }, market: { trooper: 4, heavy: 1 }, church: { trooper: 4 }, camp: { trooper: 4, heavy: 1 }, bridge: { trooper: 4 } };
const briefOf = (type, seed) => ({ seed, size: [-60, -22, 60, 22], zones: [{ type: "street", length: 30 }, { type, length: 52, fight: FIGHT[type] }, { type: "street", length: 26 }] });

for (const type of Object.keys(PLACES))
  describe(`a ${type}`, () => {
    it("passes the level check on ten seeds", () => {
      const bad = [];
      for (let seed = 1; seed <= 10; seed++) {
        const { made } = buildLevel(briefOf(type, seed), example.units);
        const { problems } = scoreMap({ ...example, ...made });
        if (problems.length) bad.push([seed, ...problems]);
      }
      expect(bad).toEqual([]);
    }, 60000);
  });

describe("what one knows a place by", () => {
  const map = (type) => buildLevel(briefOf(type, 2), example.units).made.map;
  const kinds = (m) => new Set(m.cover.map((c) => c[4]));
  it("a park has a fountain and hedges, a market stalls, a church pews and graves", () => {
    expect(map("park").town.rounds.some((r) => r[3] === "fountain")).toBe(true);
    expect(kinds(map("park")).has("hedge")).toBe(true);
    expect(kinds(map("market")).has("stall")).toBe(true);
    const church = map("church");
    expect([...kinds(church)]).toEqual(expect.arrayContaining(["pew", "grave"]));
    expect(church.town.buildings.filter((b) => b.kind === "church")).toHaveLength(1);
  });
  it("a camp has tents, each standing on the walls that stop one", () => {
    const m = map("camp");
    const tents = m.town.models.filter((o) => o.kind === "tent");
    expect(tents.length).toBeGreaterThan(1);
    const walls = m.cover.filter((c) => c[4] === "solid");
    for (const { at: [x, y] } of tents) expect(walls.some(([ax, ay, bx, by]) => Math.hypot((ax + bx) / 2 - x, (ay + by) / 2 - y) < 4)).toBe(true);
  });
  it("a river can be crossed only on its bridges, and by both", () => {
    const m = map("bridge");
    const [[x0, y0, x1, y1]] = m.town.water;
    expect(x1 - x0).toBeCloseTo(RIVER);
    const nav = makeNav(solidsOf(m), 0.45);
    const dry = (y) => m.town.bridges.some(([, a, , b]) => y > a && y < b);
    const mid = (x0 + x1) / 2;
    const over = nav.region(m.size[0] + 3, m.town.zones[0][2]);
    expect(over(x1 + 8, m.town.zones[1][2])).toBe(true);
    for (let y = y0 + 1; y < y1 - 1; y += 0.5) if (!dry(y) && !dry(y - 0.6) && !dry(y + 0.6)) expect(over(mid, y)).toBe(false);
    expect(m.town.bridges).toHaveLength(2);
    for (const [, a, , b] of m.town.bridges) expect(over(mid, (a + b) / 2)).toBe(true);
  });
});
