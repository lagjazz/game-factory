// The streets of a generated town laid out without overlaps (shooter/streets.js): pavements stop at the roads that
// cross them, a kerb runs wherever a pavement meets a road.
import { describe, expect, it } from "vitest";
import { cutRect, streetPlan } from "../shooter/streets.js";

const MAIN = [[-30, -5, 0, 5], [0, -4, 30, 6]]; // two zones' streets meeting on the middle line of the cross street
const CROSSING = [-3, -20, 3, 20];
const plan = streetPlan([MAIN[0], MAIN[1], CROSSING]);
const area = ([a, b, c, d]) => (c - a) * (d - b);
const overlap = (p, q) => Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0])) * Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]));

describe("the plan of the streets", () => {
  it("takes one rectangle out of another", () => {
    expect(cutRect([0, 0, 10, 10], [20, 20, 30, 30])).toEqual([[0, 0, 10, 10]]);
    expect(cutRect([0, 0, 10, 10], [4, -1, 6, 11])).toEqual([[0, 0, 4, 10], [6, 0, 10, 10]]);
    expect(cutRect([0, 0, 10, 10], [2, 2, 4, 4]).reduce((s, r) => s + area(r), 0)).toBeCloseTo(96);
    expect(cutRect([0, 0, 2, 2], [-1, -1, 3, 3])).toEqual([]);
  });
  it("lays nothing over anything else", () => {
    const all = [...plan.roads.map((r) => r.box), ...plan.walks];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(overlap(all[i], all[j])).toBeLessThan(1e-6);
  });
  it("covers every bit of street once", () => {
    const at = (x, y) => [...plan.roads.map((r) => r.box), ...plan.walks].filter(([a, b, c, d]) => x > a && x < c && y > b && y < d).length;
    for (const [x, y] of [[-20.1, 0.1], [-20.1, 4.3], [0.1, 0.1], [2.3, 1.1], [-2.3, 0.1], [2.3, 10.1], [0.1, -15.1], [2.3, 5.2], [20.1, 5.1]]) expect(at(x, y)).toBe(1);
  });
  it("lets the main road run through the pavement of the street it meets", () => {
    const onRoad = (x, y) => plan.roads.some(({ box: [a, b, c, d] }) => x > a && x < c && y > b && y < d);
    expect(onRoad(-2.5, 0)).toBe(true);
    expect(onRoad(2.5, 1)).toBe(true);
    expect(onRoad(-2.5, 12)).toBe(false);
  });
  it("knows which way a road runs, its middle, and which ends meet another road", () => {
    const west = plan.roads.find((r) => r.box[0] === -30);
    expect(west).toMatchObject({ along: "x", mid: 0, half: 3.5, meets: [false, true] });
    expect(plan.roads.find((r) => r.along === "y")).toMatchObject({ mid: 0, half: 1.5 });
  });
  it("runs a kerb along every meeting of pavement and road, on the pavement's side", () => {
    expect(plan.kerbs.length).toBeGreaterThan(6);
    for (const k of plan.kerbs) {
      expect(plan.walks.some((w) => overlap(w, k) > area(k) * 0.999)).toBe(true);
      expect(Math.min(k[2] - k[0], k[3] - k[1])).toBeLessThan(0.2);
    }
  });
});
