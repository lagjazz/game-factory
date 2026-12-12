import { describe, expect, it } from "vitest";
import { seeded } from "../core/sim.js";
import { faceRoad, siteHouses } from "../td/ruins.js";

const houses = [{ name: "house_0", w: 9, d: 7 }, { name: "house_1", w: 6, d: 6 }, { name: "house_2", w: 4, d: 4 }];
const field = [-20, -12, 20, 12];
const box = [-26, -15, 26, 21];
const road = (x, y) => Math.abs(y); // one road along y = 0
const outside = (x, y) => Math.max(0, Math.abs(x) - 20, Math.abs(y) - 12, 0);
const base = { houses, field, box, road, water: () => 99, outside, level: () => 0, rnd: seeded(3) };
const half = (h) => Math.hypot(h.w, h.d) / 2;

describe("ruined houses", () => {
  it("turn their fronts to the road", () => {
    const front = (yaw) => [Math.sin(yaw), -Math.cos(yaw)]; // where local -y points once turned
    const [fx, fy] = front(faceRoad(road, 3, 8));
    expect(fx).toBeCloseTo(0);
    expect(fy).toBeCloseTo(-1); // north of the road: look south
    expect(front(faceRoad(road, 3, -8))[1]).toBeCloseTo(1);
  });
  it("stand in every ruins circle: a house that fits and fills it", () => {
    const sites = siteHouses({ ...base, circles: [[5, 6, 6], [-8, 7, 3]], most: 0 });
    expect(["house_0", "house_1"]).toContain(sites[0].house.name);
    expect(sites[1].house.name).toBe("house_2");
    expect(sites[0]).toMatchObject({ x: 5, y: 6 });
  });
  it("change from circle to circle instead of repeating one house", () => {
    const sites = siteHouses({ ...base, circles: [[0, 6, 6], [14, 6, 6]], most: 0 });
    expect(sites[0].house.name).not.toBe(sites[1].house.name);
  });
  it("around the field they keep off it, off the road, out of the front and apart", () => {
    const sites = siteHouses({ ...base, most: 20 });
    expect(sites.length).toBeGreaterThan(3);
    const size = (s) => half(s.house) * s.scale;
    for (const s of sites) {
      const r = size(s);
      expect(outside(s.x, s.y)).toBeGreaterThan(r - 0.5);
      expect(road(s.x, s.y)).toBeGreaterThan(r + 2.5);
      expect(s.y - r).toBeGreaterThan(field[1]);
      expect(s.x - r).toBeGreaterThan(box[0]);
      expect(s.x + r).toBeLessThan(box[2]);
    }
    for (const a of sites) for (const b of sites) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(size(a) + size(b));
  });
  it("sink into the lowest corner and never stand on a cliff", () => {
    const step = (x) => (x > 22 ? 3 : 0);
    const sites = siteHouses({ ...base, level: (x) => step(x), most: 30 });
    for (const s of sites) {
      const r = half(s.house) * s.scale * 0.7;
      expect(step(s.x + r) - step(s.x - r)).toBeLessThan(2.6);
      expect(s.z).toBeLessThan(step(s.x - r) + 0.01);
    }
  });
  it("no houses, no sites", () => {
    expect(siteHouses({ ...base, houses: [] })).toEqual([]);
  });
});

it("big houses shrink to fit small circles, but not below 55%", () => {
  const houses = [{ name: "a", w: 12, d: 10, height: 12 }, { name: "b", w: 10, d: 9, height: 9 }];
  const sites = siteHouses({ ...base, houses, circles: [[0, 0, 3.5]], most: 0 });
  expect(sites).toHaveLength(1);
  expect(sites[0].scale).toBeGreaterThanOrEqual(0.55);
  expect(sites[0].scale).toBeLessThan(1);
  expect(Math.hypot(sites[0].house.w, sites[0].house.d) / 2 * sites[0].scale).toBeLessThanOrEqual(4.1 + 1e-9);
});
