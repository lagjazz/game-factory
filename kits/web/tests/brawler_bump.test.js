// A body knocked flying is a weapon (brawler/bump.js): it bowls over the foes it hits and slams into walls.
import { describe, expect, it } from "vitest";
import { BUMP, flying, splat, struckBy } from "../brawler/bump.js";
import { duel, run } from "./brawler_fixture.js";

const body = (over = {}) => ({ id: 1, team: "enemy", state: "launched", x: 0, y: 0, z: 0.4, vx: -6, vy: 0, px: 0, py: 0, ...over });

describe("a body flying", () => {
  it("flies when knocked back fast, not when it walks or drifts", () => {
    expect(flying(body())).toBe(true);
    expect(flying(body({ vx: -1 }))).toBe(false);
    expect(flying(body({ state: "walk" }))).toBe(false);
    expect(flying(body({ state: "knockdown", vx: 0, px: 7 }))).toBe(true);
  });
  it("bowls over a foe of its own side it runs into, once", () => {
    const f = body();
    const mate = { id: 2, team: "enemy", state: "idle", x: -0.5, y: 0.1, z: 0 };
    const far = { id: 3, team: "enemy", state: "idle", x: -3, y: 0, z: 0 };
    const hero = { id: 4, team: "player", state: "idle", x: -0.4, y: -0.1, z: 0 };
    expect(struckBy(f, [f, mate, far, hero], 0.34)).toEqual([mate]);
    f.bowled = new Set([2]);
    expect(struckBy(f, [f, mate], 0.34)).toEqual([]);
  });
  it("skips a foe already down or flying", () => {
    const f = body();
    for (const state of ["knockdown", "launched", "ko", "getup"]) expect(struckBy(f, [f, { id: 2, team: "enemy", state, x: -0.5, y: 0, z: 0 }], 0.34)).toEqual([]);
  });
});

describe("a wall", () => {
  it("a fast body stopped by the edge of the ground splats; a slow one does not", () => {
    expect(splat(body(), [0, 0], [0.3, 0])).toBe(true);
    expect(splat(body({ vx: -1 }), [0, 0], [0.3, 0])).toBe(false);
    expect(splat(body(), [0, 0], [0.01, 0])).toBe(false); // hardly moved: no wall
    expect(splat(body({ walled: true }), [0, 0], [0.3, 0])).toBe(false); // once a flight
  });
});

describe("in the sim", () => {
  it("a heavy blow on one foe jostles the one behind him, and leaves him on his feet", () => {
    const { sim, p, d } = duel(1.0);
    // a second dummy right behind the first
    const mate = sim.spawn(d.fighterKey ?? Object.keys(sim.game.fighters).find((k) => k !== sim.game.player), "enemy", 1.7, 0.05);
    Object.assign(mate, { yaw: Math.PI });
    mate.def = { ...mate.def, ai: { skill: 0, aggro: 0 } };
    mate.memory.plan = { range: 1 };
    mate.memory.next = 1e9;
    sim.fighters.push(mate);
    // the hero's knockdown kick sends d back into mate
    sim.hit(p, d, { damage: 50, tier: "heavy", on_hit: "knockdown", kind: "normal" }, [d.x, d.y, 1], 0, true);
    const ev = run(sim, 40);
    expect(ev.some((e) => e.type === "hit" && e.o === mate && e.bump)).toBe(true);
    expect(["knockdown", "launched", "ko"]).not.toContain(mate.state);
    expect(mate.hp).toBeLessThan(mate.hpMax);
    expect(mate.hpMax - mate.hp).toBeLessThanOrEqual(BUMP.damage * 2);
  });
  it("a foe knocked into the edge of the ground slams into it and bounces off", () => {
    const { sim, p, d } = duel(1.0);
    Object.assign(p, { x: 7.2, y: 0 });
    Object.assign(d, { x: 8.2, y: 0 }); // the fixture's floor ends at 9 m
    const hp = d.hp;
    sim.hit(p, d, { damage: 20, tier: "heavy", on_hit: "knockdown", kind: "normal" }, [d.x, d.y, 1], 0, true);
    const ev = run(sim, 30);
    const wall = ev.find((e) => e.type === "wall");
    expect(wall?.f).toBe(d);
    expect(d.hp).toBeLessThan(hp - 20);
    expect(ev.filter((e) => e.type === "wall")).toHaveLength(1); // once a flight
  });
});

describe("a fighter's size", () => {
  it("a smaller fighter is shorter and reaches less", async () => {
    const { BrawlSim } = await import("../brawler/sim.js");
    const { GAME, CHARS } = await import("./brawler_fixture.js");
    const game = { ...GAME, fighters: { ...GAME.fighters, dummy: { ...GAME.fighters.dummy, size: 0.9 } } };
    const sim = new BrawlSim(game, CHARS, 3);
    const f = sim.spawn("dummy", "enemy", 0, 0);
    expect(f.scale).toBe(0.9);
    expect(f.height).toBeCloseTo(CHARS.b.height * 0.9);
  });
});
