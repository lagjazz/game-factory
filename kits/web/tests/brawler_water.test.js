// Bridges and water (brawler/water.js): how high the ground is on a bridge, and what a body knocked off the edge does.
import { describe, expect, it } from "vitest";
import { dryRects, heightOf, plunge, waterAt } from "../brawler/water.js";
import { BrawlSim } from "../brawler/sim.js";
import { CHARS, GAME, run } from "./brawler_fixture.js";

const BRIDGE = { at: [20, 0], half: 6, width: 6, rise: 1.8 };
const WATER = [{ rect: [0, 3, 60, 11], z: -1.1 }];

describe("the ground's height", () => {
  it("rises to the crown of a bridge and meets the street flat at both ends", () => {
    expect(heightOf([BRIDGE], 20, 0)).toBeCloseTo(1.8);
    expect(heightOf([BRIDGE], 14, 0)).toBeCloseTo(0);
    expect(heightOf([BRIDGE], 26, 0)).toBeCloseTo(0);
    expect(heightOf([BRIDGE], 17, 0)).toBeCloseTo(0.9);
    expect(heightOf([BRIDGE], 14.05, 0)).toBeLessThan(0.01); // no step where the slope starts
  });
  it("is flat beside the bridge, past it, and with no bridges at all", () => {
    expect(heightOf([BRIDGE], 20, 3.2)).toBe(0);
    expect(heightOf([BRIDGE], 40, 0)).toBe(0);
    expect(heightOf(undefined, 20, 0)).toBe(0);
  });
});

describe("the paving", () => {
  const area = (rs) => rs.reduce((a, [x0, y0, x1, y1]) => a + (x1 - x0) * (y1 - y0), 0);
  it("leaves the water open and covers all the rest once", () => {
    const left = dryRects([-10, -10, 70, 20], [...WATER, { rect: [17, -12, 23, 3], z: -1.1 }]);
    expect(area(left)).toBeCloseTo(80 * 30 - 60 * 8 - 6 * 13);
    const on = (x, y) => left.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1);
    expect(on(20, -5)).toBe(false);
    expect(on(30, 5)).toBe(false);
    expect(on(5, 1)).toBe(true);
    expect(on(30, 15)).toBe(true);
  });
  it("is one piece with no water", () => {
    expect(dryRects([0, 0, 4, 4], undefined)).toEqual([[0, 0, 4, 4]]);
  });
});

describe("water", () => {
  it("is found by its rectangle", () => {
    expect(waterAt(WATER, 10, 5).z).toBe(-1.1);
    expect(waterAt(WATER, 10, 2)).toBeNull();
    expect(waterAt(undefined, 10, 5)).toBeNull();
  });
  const f = (over) => ({ state: "launched", vx: 0, vy: 6, px: 0, py: 0, ...over });
  it("takes a flying body stopped by an edge that has water behind it", () => {
    expect(plunge(WATER, f(), [10, 2.75], [10, 2.6])).toMatchObject({ z: -1.1, dir: [0, 1] });
  });
  it("leaves alone one who walks to the edge, or flies into a wall elsewhere", () => {
    expect(plunge(WATER, f({ state: "walk" }), [10, 2.75], [10, 2.6])).toBeNull();
    expect(plunge(WATER, f({ vy: 1 }), [10, 2.75], [10, 2.6])).toBeNull();
    expect(plunge(WATER, f({ vy: -6 }), [10, -2.75], [10, -2.6])).toBeNull();
  });
  it("takes a man beaten senseless on his way over the edge too", () => {
    expect(plunge(WATER, f({ state: "ko", vy: 0, py: 9 }), [10, 2.75], [10, 2.6])).not.toBeNull();
  });
});

/** A canal along the north side of a lane, one foe near the edge. */
function lane(over = {}) {
  const level = { route: [[0, 0], [60, 0]], start: [5, 0], walk: [{ route: true, width: 6 }], water: WATER, bridges: [BRIDGE],
    encounters: [{ name: "A", at: [10, 0], r: 8, from: [[10, 2]], enemies: [{ fighter: "dummy", count: 1 }] }] };
  const fighters = { ...GAME.fighters, dummy: { ...GAME.fighters.dummy, ...over } };
  const sim = new BrawlSim({ ...GAME, fighters, level }, CHARS, 3, {});
  sim.start();
  run(sim, 60);
  const p = sim.player;
  const d = sim.fighters.find((x) => x.team === "enemy");
  sim.phase = "encounter";
  sim.state = "fight";
  Object.assign(p, { x: 10, y: 1.2, yaw: Math.PI / 2 });
  Object.assign(d, { x: 10, y: 2.2, yaw: -Math.PI / 2, state: "idle", hitstop: 0 });
  return { sim, p, d };
}
const KICK = { damage: 60, tier: "heavy", on_hit: "knockdown", kind: "normal" };

describe("in the sim", () => {
  it("a foe kicked off the quay is out of the fight, sinks, and splashes once", () => {
    const { sim, p, d } = lane();
    sim.hit(p, d, KICK, [d.x, d.y, 1], 0, true);
    expect(d.hp).toBeGreaterThan(0);
    const ev = run(sim, 200);
    expect(d.state).toBe("ko");
    expect(ev.filter((e) => e.type === "splash")).toHaveLength(1);
    expect(ev.filter((e) => e.type === "ko" && e.o === d)).toHaveLength(1);
    expect(ev.some((e) => e.type === "wall" && e.f === d)).toBe(false);
    expect(d.y).toBeGreaterThan(3);
    expect(d.z).toBeLessThan(-1.1);
    expect(d.drowned).toBe(true);
  });
  it("a boss is hurt and hangs on to the edge", () => {
    const { sim, p, d } = lane({ boss: true, hp: 900 });
    sim.hit(p, d, KICK, [d.x, d.y, 1], 0, true);
    const ev = run(sim, 60);
    expect(d.state).not.toBe("ko");
    expect(d.y).toBeLessThanOrEqual(2.61);
    expect(ev.some((e) => e.type === "splash")).toBe(true);
    expect(d.hp).toBeLessThan(900 - 60);
  });
  it("the hero is hurt but never lost to the water", () => {
    const { sim, p, d } = lane();
    Object.assign(p, { y: 2.2 });
    Object.assign(d, { y: 1.2 });
    sim.hit(d, p, KICK, [p.x, p.y, 1], 0, true);
    run(sim, 60);
    expect(p.state).not.toBe("ko");
    expect(p.y).toBeLessThanOrEqual(2.61);
    expect(p.hp).toBeLessThan(p.hpMax - 60);
  });
  it("one thrown off the crown of the bridge falls from its height", () => {
    const { sim, p, d } = lane();
    Object.assign(p, { x: 20 });
    Object.assign(d, { x: 20 });
    sim.hit(p, d, KICK, [d.x, d.y, 1], 0, true);
    let top = 0;
    for (let i = 0; i < 200; i++) {
      sim.step({});
      if (d.sunk) top = Math.max(top, d.z);
    }
    expect(top).toBeGreaterThan(1.8);
    expect(d.drowned).toBe(true);
  });
});
