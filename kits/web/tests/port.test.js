import { describe, expect, it } from "vitest";
import { coverSpots, makeNav, solidsOf, TALL } from "../shooter/map.js";
import { buildLevel } from "../shooter/level/build.js";
import { CONTAINER_W, footprintOf, makePort } from "../shooter/level/port.js";
import example from "../specs/shooter.json";

const brief = {
  theme: "port",
  seed: 5,
  size: [-90, -28, 90, 28],
  zones: [
    { type: "gate", length: 26 },
    { type: "stacks", length: 40, fight: { trooper: 3 }, pickup: "shotgun" },
    { type: "apron", length: 44, fight: { trooper: 4 }, supply: true },
    { type: "stacks", length: 30 },
    { type: "yard", length: 44, fight: { tank: 1, trooper: 2 } },
  ],
};
const units = example.units;

const overlap = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1e-6 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1e-6;
const gap = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));

describe("a container port from a level brief", () => {
  const port = makePort(brief);
  const boxes = port.port.containers.map(footprintOf);

  it("has containers, 6 or 12 m long and 2.5 m wide, stacked one to three high, inside the map", () => {
    expect(port.port.containers.length).toBeGreaterThan(40);
    for (const c of port.port.containers) {
      expect([6, 12]).toContain(c.len);
      expect(c.stack).toBeGreaterThanOrEqual(1);
      expect(c.stack).toBeLessThanOrEqual(3);
    }
    const [X0, Y0, X1, Y1] = brief.size;
    for (const [a, b, c, d] of boxes) expect(a >= X0 && b >= Y0 && c <= X1 && d <= Y1).toBe(true);
    const [a, b, c, d] = boxes[0];
    expect(Math.min(c - a, d - b)).toBeCloseTo(CONTAINER_W);
  });

  it("no two containers overlap, and the gap between two is closed or wide enough for a soldier", () => {
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlap(boxes[i], boxes[j])).toBe(false);
        const g = gap(boxes[i], boxes[j]);
        expect(g < 0.05 || g >= 1.45).toBe(true);
      }
  });

  it("each container is a closed box of tall cover: nothing walks or shoots through it", () => {
    const kinds = new Set(port.cover.map((s) => s[4]));
    expect(kinds.has("container")).toBe(true);
    expect(TALL.has("container")).toBe(true);
    expect(port.cover.filter((s) => s[4] === "container").length).toBeGreaterThanOrEqual(boxes.length * 4);
  });

  it("the haul road runs open from one end to the other", () => {
    const made = buildLevel(brief, units).made;
    const nav = makeNav(solidsOf(made.map), 0.45);
    const way = nav.path(...made.player.at, made.exit[0], made.exit[1]);
    expect(way.length).toBeGreaterThan(0);
  });

  it("every fight has cover for its enemies facing the way the player comes, and every enemy can be reached", () => {
    const made = buildLevel(brief, units).made;
    const solids = solidsOf(made.map);
    const nav = makeNav(solids, 0.45);
    const reach = nav.region(...made.player.at);
    expect(made.fights).toHaveLength(3);
    for (const f of made.fights) {
      const [x0, , x1] = f.zone;
      const spots = coverSpots(solids, 0.45).filter((s) => reach(s.x, s.y) && s.nx > 0.5 && s.x > x0 && s.x < x1);
      expect(spots.length).toBeGreaterThanOrEqual(4);
      for (const g of f.groups) expect(reach(...g.at)).toBe(true);
    }
  });

  it("the sea and the ship are past the north edge, the cranes stand on the quay", () => {
    const [, , , Y1] = brief.size;
    expect(port.port.quay).toBe(Y1);
    expect(port.port.ship.y).toBeGreaterThan(Y1);
    expect(port.port.cranes.length).toBeGreaterThan(0);
    for (const c of port.port.cranes) expect(c.x).toBeGreaterThan(brief.size[0]);
  });

  it("the same seed makes the same port; another seed makes a really different one", () => {
    expect(makePort(brief)).toEqual(port);
    const other = makePort({ ...brief, seed: 6 });
    const key = (c) => `${c.at[0]},${c.at[1]},${c.len},${c.yaw}`;
    const mine = new Set(port.port.containers.map(key));
    const same = other.port.containers.filter((c) => mine.has(key(c))).length;
    expect(same / other.port.containers.length).toBeLessThan(0.3);
  });

  it("the game's map carries the port for the view", () => {
    const made = buildLevel(brief, units).made;
    expect(made.map.port.containers.length).toBe(port.port.containers.length);
    expect(made.map.theme).toBe("coast");
  });
});
