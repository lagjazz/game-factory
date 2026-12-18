import { describe, expect, it } from "vitest";
import { blockedAt, coverSpots, makeNav, segDistance, solidsOf } from "../shooter/map.js";
import { building, cuts, makeTown, openings, sideWalls } from "../shooter/level/town.js";
import { placeFights } from "../shooter/level/fights.js";
import { countRoutes, scoreMap } from "../shooter/level/score.js";
import { seeded } from "../core/sim.js";
import brief from "../specs/level.json";
import example from "../specs/shooter.json";

describe("town parts", () => {
  it("cuts a run into pieces that cover it end to end", () => {
    const p = cuts(0, 50, 6, 11, seeded(3));
    expect(p[0][0]).toBe(0);
    expect(p.at(-1)[1]).toBe(50);
    for (let i = 1; i < p.length; i++) expect(p[i][0]).toBeCloseTo(p[i - 1][1]);
    for (const [a, b] of p) expect(b - a).toBeGreaterThanOrEqual(6 - 1e-9);
  });
  it("keeps doors and windows off the corners and apart", () => {
    const holes = openings(10, { door: 1, windows: 0.5 }, seeded(5));
    expect(holes.filter((h) => h[2] === "door")).toHaveLength(1);
    for (const [a, b] of holes) expect(a >= 1 && b <= 9).toBe(true);
    for (let i = 1; i < holes.length; i++) expect(holes[i][0] - holes[i - 1][1]).toBeGreaterThanOrEqual(1 - 1e-9);
  });
  it("leaves a doorway open and a sill under a window", () => {
    const walls = sideWalls(0, 0, 10, 0, [[2, 4, "door"], [6, 7.5, "window"]]);
    expect(walls.map((w) => w[4])).toEqual(["wall", "wall", "sill", "wall"]);
    expect(walls[0][2]).toBe(2);
    expect(walls[1][0]).toBe(4);
  });
  it("a ruin keeps one corner standing, the rest knee-high", () => {
    const b = building([0, 0, 8, 6], "s", "ruin", seeded(2));
    const kinds = new Set(b.walls.map((w) => w[4]));
    expect(kinds.has("ruin")).toBe(true);
    expect(kinds.has("wall")).toBe(true);
  });
});

describe("a town from the example brief", () => {
  const town = makeTown(brief);
  const units = example.units;
  const made = placeFights(brief, town, units);
  const game = { ...example, ...made };
  it("is the same town for the same seed", () => {
    expect(makeTown(brief).cover).toEqual(town.cover);
  });
  it("fills the zones with houses whose walls stay inside the map", () => {
    expect(town.buildings.length).toBeGreaterThan(10);
    const [x0, y0, x1, y1] = brief.size;
    for (const [ax, ay, bx, by] of town.cover) for (const [x, y] of [[ax, ay], [bx, by]]) expect(x > x0 && x < x1 && y > y0 && y < y1).toBe(true);
  });
  it("has a fight for every zone that asks for one", () => {
    expect(made.fights.map((f) => f.name)).toEqual(brief.zones.filter((z) => z.fight).map((z) => z.name ?? z.type[0].toUpperCase() + z.type.slice(1)));
  });
  it("passes its own check", () => {
    const report = scoreMap(game);
    expect(report.problems).toEqual([]);
    expect(report.sealed).toBe(0);
    for (const f of report.fights) expect(f.routes).toBeGreaterThanOrEqual(2);
  });
});

describe("the check", () => {
  const base = (cover, extra = {}) => ({
    map: { size: [-30, -10, 30, 10], roads: {}, cover },
    player: { unit: "p", at: [-25, 0] },
    exit: [25, 0, 2],
    units: { p: {}, foe: {} },
    fights: [{ name: "F", zone: [-10, -10, 30, 10], groups: [{ unit: "foe", at: [10, 0] }] }],
    ...extra,
  });
  it("counts one way down a corridor and two round a block", () => {
    const corridor = solidsOf({ size: [-30, -10, 30, 10], cover: [[-30, 2, 30, 2, "high"], [-30, -2, 30, -2, "high"]] });
    expect(countRoutes(corridor, [-25, 0], [25, 0])).toBe(1);
    const block = solidsOf({ size: [-30, -10, 30, 10], cover: [[-10, -4, 10, -4, "high"], [-10, 4, 10, 4, "high"], [-10, -4, -10, 4, "high"], [10, -4, 10, 4, "high"]] });
    expect(countRoutes(block, [-25, 0], [25, 0])).toBeGreaterThanOrEqual(2);
  });
  it("says when the exit is walled off", () => {
    const r = scoreMap(base([[20, -10, 20, 10, "high"]].map((c) => c).flatMap(([ax, ay, bx, by, k]) => [[ax, ay, bx, 0, k], [bx, 0, bx, by, k]])));
    expect(r.problems.some((p) => p.includes("the exit"))).toBe(true);
  });
  it("says when the player has no cover on the way in", () => {
    const r = scoreMap(base([]));
    expect(r.problems.some((p) => p.includes("cover spots facing the enemy"))).toBe(true);
  });
  it("finds the cells one can walk to", () => {
    const solids = solidsOf({ size: [-10, -10, 10, 10], cover: [[0, -10, 0, 0, "high"], [0, 0, 0, 10, "high"]] });
    const here = makeNav(solids).region(-5, 0);
    expect(here(-5, 5)).toBe(true);
    expect(here(5, 0)).toBe(false);
  });
});

describe("dressing", () => {
  const town = makeTown(brief);
  it("gives every prop a reason", () => {
    expect(town.props.length).toBeGreaterThan(20);
    for (const p of town.props) expect(typeof p.why).toBe("string");
  });
  it("keeps doorways clear", () => {
    const doors = town.buildings.flatMap((b) => b.doors);
    const loose = town.cover.filter(([, , , , k]) => !["wall", "sill", "ruin"].includes(k));
    for (const [x, y] of doors) for (const [ax, ay, bx, by] of loose) expect(segDistance(ax, ay, bx, by, x, y).d).toBeGreaterThan(1.1);
  });
  it("puts rubble where walls came down and wire in front of each gun pit", () => {
    const why = new Set(town.props.map((p) => p.why));
    expect(why.has("fell out of the breach") || why.has("the roof and floors fell in")).toBe(true);
    expect(town.props.filter((p) => p.kind === "wire")).toHaveLength(town.pits.length);
  });
  it("wire stops feet, not bullets, and is no cover", () => {
    const solids = solidsOf({ size: [-10, -10, 10, 10], cover: [[0, -3, 0, 3, "wire"]] });
    expect(blockedAt(solids, -3, 0, 0.5, 3, 0, 0.5)).toBe(null);
    expect(makeNav(solids).region(-5, 0)(5, 0)).toBe(true); // round its ends
    expect(coverSpots(solids)).toHaveLength(0);
  });
  it("the square is paved, not a road, with its monument", () => {
    const sq = town.zones.find((z) => z.type === "square");
    expect(town.streets.some(([x0, y0, x1, y1]) => x0 === sq.x0 && x1 === sq.x1 && y1 - y0 === 10)).toBe(false);
    expect(town.rounds.some((r) => r[3] === "monument")).toBe(true);
  });
  it("the backdrop stands outside the map", () => {
    const [x0, y0, x1, y1] = brief.size;
    expect(town.backdrop.length).toBeGreaterThan(5);
    for (const [a, b, c, d] of town.backdrop) expect(a >= x1 || c <= x0 || b >= y1 || d <= y0).toBe(true);
  });
});

describe("no gap one cannot pass but the way-finding would", () => {
  // two pieces of cover either touch, or leave a body's width (0.9 m) and both half-thicknesses between them
  const PASS = 0.45 * 2 + 0.55;
  const gap = ([ax, ay, bx, by], [cx, cy, dx, dy]) => Math.min(segDistance(ax, ay, bx, by, cx, cy).d, segDistance(ax, ay, bx, by, dx, dy).d, segDistance(cx, cy, dx, dy, ax, ay).d, segDistance(cx, cy, dx, dy, bx, by).d);
  const dressed = (t) => t.props.filter((p) => p.solid).map((p) => t.cover.find((c) => Math.abs((c[0] + c[2]) / 2 - p.at[0]) < 0.02 && Math.abs((c[1] + c[3]) / 2 - p.at[1]) < 0.02 && c[4] === p.kind)).filter(Boolean);
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`the dressing leaves none (seed ${seed})`, () => {
      const t = makeTown({ ...brief, seed });
      const all = [...t.cover, ...t.buildings.flatMap((b) => b.walls)];
      // two pieces that both meet a third (a wire run on to a wall, the wall's next piece at the corner) are joined
      const joined = (d, c) => all.some((e) => e !== d && e !== c && gap(d, e) < 0.05 && gap(c, e) < 0.05);
      for (const d of dressed(t)) for (const c of all) {
        if (c === d) continue;
        const g = gap(d, c);
        expect(g < 0.05 || g >= PASS - 0.01 || joined(d, c), `${JSON.stringify(d)} to ${JSON.stringify(c)}: ${g.toFixed(2)} m`).toBe(true);
      }
    });
    it(`round things (fuel tanks) leave none either (seed ${seed})`, () => {
      const t = makeTown({ ...brief, seed });
      const walls = [...t.cover, ...t.buildings.flatMap((b) => b.walls)];
      for (const [i, [x, y, r]] of t.rounds.entries()) {
        for (const [ox, oy, or] of t.rounds.slice(i + 1)) {
          const g = Math.hypot(ox - x, oy - y) - r - or;
          expect(g < 0.05 || g >= 0.9, `tanks at ${x},${y} and ${ox},${oy}: ${g.toFixed(2)} m`).toBe(true);
        }
        for (const c of walls) {
          const g = segDistance(c[0], c[1], c[2], c[3], x, y).d - r - 0.55 / 2;
          expect(g < 0.05 || g >= 0.9, `tank at ${x},${y} to ${JSON.stringify(c)}: ${g.toFixed(2)} m`).toBe(true);
        }
      }
    });
  }
});

describe("cars and houses", () => {
  it("a car never leaves a gap to a house wall too narrow to walk through", async () => {
    const { pinches } = await import("../shooter/level/town.js");
    const out = { buildings: [{ walls: [[0, 0, 10, 0, "wall"]] }] };
    expect(pinches(out, 2, 1.5, 6, 1.5)).toBe(true); // 1.5 m from the wall: 0.6 m left beside it
    expect(pinches(out, 2, 3, 6, 3)).toBe(false); // 3 m: room to walk round
  });
});

describe("soldiers in the rooms", () => {
  it("rooms: N puts N more soldiers in the fight, each inside a different house of that stretch", async () => {
    const { makeTown } = await import("../shooter/level/town.js");
    const { placeFights } = await import("../shooter/level/fights.js");
    const base = JSON.parse((await import("node:fs")).readFileSync(new URL("../specs/level.json", import.meta.url)));
    const units = JSON.parse((await import("node:fs")).readFileSync(new URL("../specs/shooter.json", import.meta.url))).units;
    const at = base.zones.findIndex((z) => z.fight && !Object.keys(z.fight).some((u) => units[u]?.vehicle));
    const plain = placeFights(base, makeTown(base), units);
    const brief = { ...base, zones: base.zones.map((z, i) => (i === at ? { ...z, rooms: 2 } : z)) };
    const town = makeTown(brief);
    const made = placeFights(brief, town, units);
    const k = base.zones.slice(0, at).filter((z) => z.fight).length;
    const count = (f) => f.groups.reduce((n, g) => n + (g.count ?? 1), 0);
    expect(count(made.fights[k])).toBe(count(plain.fights[k]) + 2);
    const indoors = made.fights[k].groups.filter((g) => g.room);
    expect(indoors.length).toBe(2);
    const houseOf = (p) => town.buildings.findIndex(({ foot: [x0, y0, x1, y1] }) => p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1);
    const houses = indoors.map((g) => houseOf(g.at));
    expect(houses.every((h) => h >= 0)).toBe(true);
    expect(new Set(houses).size).toBe(2);
    const [x0, , x1] = made.fights[k].zone;
    for (const g of indoors) expect(g.at[0] > x0 - 1 && g.at[0] < x1 + 1).toBe(true);
  });
});
