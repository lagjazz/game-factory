// The country round a tower defence battlefield (td/beyond.js, land.js "open").
import { describe, expect, it } from "vitest";
import { AIRS } from "../td/airs.js";
import { TIMES, blend } from "../td/mood.js";
import { farGround, lines, woodland } from "../td/beyond.js";
import { lineDistance, noise, shapeLand } from "../td/land.js";

const MAP = { size: [-16, -10, 16, 10], cell: 2, roads: { main: [[-24, 6], [-10, 6], [-10, -5], [4, -5], [4, 3], [12, 3]] }, river: [[-15, 16], [-16, 6], [-15, -2], [-18, -16]], hills: [], woods: [] };

describe("the land beyond the slab", () => {
  const n = noise(9);
  const open = shapeLand(MAP, n, true);

  it("leaves the closed slab as it was, and has no country without being asked", () => {
    const shut = shapeLand(MAP, n);
    expect(shut.wide).toBeNull();
    expect(shut.slab).toEqual(open.slab);
    expect(shut.height(2, 0)).toBeCloseTo(open.height(2, 0), 5);
  });

  it("meets the slab's ground vertex for vertex along the seam", () => {
    const [x0, , x1] = open.slab;
    const xs = lines(open.wide[0], open.wide[2], x0, x1, 10);
    for (let i = 0; i <= 10; i++) expect(xs.some((x) => Math.abs(x - (x0 + ((x1 - x0) * i) / 10)) < 1e-9)).toBe(true);
    expect(xs[0]).toBe(open.wide[0]);
    expect(xs.at(-1)).toBe(open.wide[2]);
    expect(xs.every((x, i) => i === 0 || x > xs[i - 1])).toBe(true);
  });

  it("covers everything but the slab itself", () => {
    const geo = farGround(open.slab, open.wide, open.height);
    const [p, ix] = [geo.attributes.position, geo.index];
    const [x0, y0, x1, y1] = open.slab;
    let area = 0;
    for (let i = 0; i < ix.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [p.getX(ix.getX(i + k)), -p.getZ(ix.getX(i + k))]);
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
      const mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
      expect(mid[0] > x0 && mid[0] < x1 && mid[1] > y0 && mid[1] < y1).toBe(false);
    }
    const whole = (open.wide[2] - open.wide[0]) * (open.wide[3] - open.wide[1]);
    expect(area).toBeCloseTo(whole - (x1 - x0) * (y1 - y0), 0);
  });

  it("takes the road and the river on, with a bridge wherever they meet", () => {
    expect(Math.min(...open.ways[0].map(([x]) => x))).toBeLessThan(open.slab[0] - 50);
    for (const b of open.bridges) {
      const mid = [b.a[0] + (b.ux * b.len) / 2, b.a[1] + (b.uy * b.len) / 2];
      expect(lineDistance([open.stream], ...mid)).toBeLessThan(4);
    }
    expect(open.bridges.length).toBeGreaterThan(0);
  });

  it("plants no tree on the slab, a road or in the river", () => {
    let k = 0;
    const rnd = () => (k = (k * 16807 + 12345) % 2147483647) / 2147483647;
    const rows = woodland({ ...open, n, rnd, count: 300, tall: 7, distance: lineDistance });
    expect(rows.length).toBeGreaterThan(100);
    for (const [x, y] of rows) {
      const [x0, y0, x1, y1] = open.slab;
      expect(x > x0 && x < x1 && y > y0 && y < y1).toBe(false);
      expect(lineDistance(open.ways, x, y)).toBeGreaterThanOrEqual(5);
      expect(open.water(x, y)).toBeGreaterThanOrEqual(5);
    }
  });

  it("is lit at every hour the mood knows, brighter than the slab was, night above all", () => {
    expect(Object.keys(AIRS)).toEqual(Object.keys(TIMES));
    for (const k of Object.keys(TIMES)) expect(Object.keys(AIRS[k]).sort()).toEqual(Object.keys(TIMES[k]).sort());
    expect(AIRS.night.power * AIRS.night.exposure).toBeGreaterThan(1.5 * TIMES.night.power * TIMES.night.exposure);
    expect(blend(["golden", "dusk", "night"], 1, AIRS)).toMatchObject({ power: AIRS.night.power });
  });
});
