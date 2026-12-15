import { describe, expect, it } from "vitest";
import { makeNav, segDistance, solidsOf } from "../shooter/map.js";
import { bandsOf, makeRoute } from "../shooter/level/route.js";
import { scoreMap } from "../shooter/level/score.js";
import brief from "../specs/level_route.json";
import example from "../specs/shooter.json";

const { town, made } = makeRoute(brief, example.units);
const game = { ...example, ...made };
const solids = solidsOf(game.map);
const nav = makeNav(solids, 0.45);
const pathLength = (a, b) => {
  const p = [a, ...nav.path(a[0], a[1], b[0], b[1])];
  return p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
};

describe("a winding route", () => {
  it("stacks the rows south to north, every other one running back west", () => {
    expect(bandsOf(brief).map((b) => b.dir)).toEqual([1, -1, 1]);
    expect(made.player.at[1]).toBeLessThan(-18); // the bottom row
    expect(made.player.at[0]).toBeLessThan(-60); // its west end
    expect(made.exit[1]).toBeGreaterThan(18); // the top row
    expect(made.exit[0]).toBeGreaterThan(60); // its east end
  });

  it("is the same route for the same seed", () => {
    expect(makeRoute(brief, example.units).town.cover).toEqual(town.cover);
  });

  it("makes one walk the whole snake: start to exit is about three map widths", () => {
    const walk = pathLength(made.player.at, made.exit);
    expect(walk).toBeGreaterThan(3 * 140 * 0.85);
  });

  it("has every fight the rows ask for, in order", () => {
    expect(made.fights.map((f) => f.name)).toEqual(["Checkpoint", "Ambush", "Crossroads", "Square", "Barricade", "Yard"]);
  });

  it("in a row running west, the enemies look east, towards the player", () => {
    const square = made.fights.find((f) => f.name === "Square");
    const looks = square.groups.filter((g) => g.face !== undefined).map((g) => Math.cos((g.face * Math.PI) / 180));
    expect(looks.filter((c) => c > 0).length).toBeGreaterThan(looks.length / 2);
  });

  it("no one can walk into the closed houses between two rows", () => {
    const reach = nav.region(made.player.at[0], made.player.at[1]);
    const bands = bandsOf(brief);
    const strips = bands.slice(1).map((b, k) => (bands[k].y1 + b.y0) / 2); // the middle of each strip
    for (let x = -60; x <= 60; x += 6) for (const y of strips) expect(reach(x, y)).toBe(false); // the turn streets (the last 9 m) are open
  });

  it("wire across a back lane runs right up to a wall: no gap too narrow to use", () => {
    const walls = [...town.cover.filter((c) => c[4] !== "wire"), ...town.buildings.flatMap((b) => b.walls)];
    const edges = bandsOf(brief).flatMap((b) => [b.y0, b.y1]);
    const wires = town.cover.filter((c) => c[4] === "wire" && c[0] === c[2] && edges.some((y) => Math.abs(c[1] - y) < 0.4)); // the lane blocks run north-south from a row's edge
    expect(wires.length).toBeGreaterThan(0);
    const [, Y0, , Y1] = brief.size;
    const gap = (x, y) => Math.min(y - Y0, Y1 - y, ...walls.map(([ax, ay, bx, by]) => segDistance(ax, ay, bx, by, x, y).d));
    for (const [x, ya, , yb] of wires) expect([gap(x, ya), gap(x, yb)].every((d) => d < 0.5)).toBe(true); // both ends touch something
  });

  it("keeps every wall inside the map", () => {
    const [x0, y0, x1, y1] = brief.size;
    for (const [ax, ay, bx, by] of town.cover) for (const [x, y] of [[ax, ay], [bx, by]]) expect(x >= x0 && x <= x1 && y >= y0 && y <= y1).toBe(true);
  });

  it("passes its own check", () => {
    const report = scoreMap(game);
    expect(report.problems).toEqual([]);
  });
});
