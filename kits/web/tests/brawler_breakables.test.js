// Props that break (brawler/breakables.js): crates, barrels and stools in the street take blows, burst, and may leave
// a bun that heals the hero. A foe sent flying through one smashes it.
import { describe, expect, it } from "vitest";
import { BrawlSim } from "../brawler/sim.js";
import { breakablesOf, bumpInto, eat, pushOut, struck } from "../brawler/breakables.js";
import { CHARS, GAME } from "./brawler_fixture.js";

const crate = (x, y, extra = {}) => ({ glb: "crate.glb", at: [x, y, 0], break: { hp: 30, r: 0.5, h: 1, ...extra } });

describe("which props break", () => {
  it("only props with a break entry, each with its own hp and the index of its prop", () => {
    const list = breakablesOf({ props: [{ glb: "wall.glb", at: [0, 0] }, crate(2, 0), crate(4, 1, { drop: "bun" })] });
    expect(list.map((b) => b.prop)).toEqual([1, 2]);
    expect(list[0]).toMatchObject({ x: 2, y: 0, r: 0.5, h: 1, hp: 30, max: 30, broken: false });
    expect(list[1].drop).toBe("bun");
  });
  it("an arena without props has none", () => {
    expect(breakablesOf({})).toEqual([]);
    expect(breakablesOf(undefined)).toEqual([]);
  });
});

describe("a blow on a prop", () => {
  it("touches a prop near the fist, not one behind it or above it", () => {
    const list = breakablesOf({ props: [crate(2, 0), crate(5, 0)] });
    expect(struck(list, [1.6, 0, 0.8], 0.2).map((b) => b.prop)).toEqual([0]);
    expect(struck(list, [1.6, 0, 1.8], 0.2)).toEqual([]); // well over the crate
  });
  it("a broken prop is not struck", () => {
    const list = breakablesOf({ props: [crate(2, 0)] });
    list[0].broken = true;
    expect(struck(list, [1.6, 0, 0.8], 0.2)).toEqual([]);
  });
});

describe("bodies and props", () => {
  it("a standing body is pushed out of an unbroken prop", () => {
    const list = breakablesOf({ props: [crate(0, 0)] });
    const f = { x: 0.3, y: 0, z: 0 };
    pushOut(list, f, 0.35);
    expect(Math.hypot(f.x, f.y)).toBeCloseTo(0.5 + 0.35 + 0.02, 2);
  });
  it("a body flying fast smashes what it hits; a slow one does not", () => {
    const list = breakablesOf({ props: [crate(0, 0)] });
    expect(bumpInto(list, { x: 0.5, y: 0, z: 0.3, vx: 1, vy: 0, px: 0, py: 0, state: "launched" }, 0.35)).toEqual([]);
    expect(bumpInto(list, { x: 0.5, y: 0, z: 0.3, vx: -6, vy: 0, px: 0, py: 0, state: "launched" }, 0.35).map((b) => b.prop)).toEqual([0]);
    expect(bumpInto(list, { x: 0.5, y: 0, z: 0, vx: 0, vy: 0, px: -7, py: 0, state: "knockdown" }, 0.35)).toHaveLength(1);
  });
});

describe("in the sim", () => {
  const withCrate = (drop) => ({ ...GAME, arena: { ...GAME.arena, props: [crate(1.0, -4, { hp: 10, drop })] } });
  const punchAt = (sim, frames = 80) => {
    const out = [];
    for (let i = 0; i < frames; i++) {
      sim.step(i === 0 ? { pressed: ["HP"] } : {});
      out.push(...sim.drain());
    }
    return out;
  };
  const hero = (sim) => {
    const p = sim.player;
    sim.state = "fight";
    Object.assign(p, { x: 0, y: -4, yaw: 0 }); // the crate 1 m ahead
    sim.fighters = sim.fighters.filter((f) => f === p); // nobody else in the way
    return p;
  };

  it("the hero's punch breaks the crate and it is gone", () => {
    const sim = new BrawlSim(withCrate(), CHARS, 3);
    sim.start();
    hero(sim);
    const ev = punchAt(sim);
    expect(ev.some((e) => e.type === "smash")).toBe(true);
    expect(sim.props[0].broken).toBe(true);
  });

  it("a bun from a crate heals the hero who walks over it", () => {
    const sim = new BrawlSim(withCrate("bun"), CHARS, 3);
    sim.start();
    const p = hero(sim);
    punchAt(sim);
    expect(sim.items).toHaveLength(1);
    p.hp = 10;
    Object.assign(p, { x: sim.items[0].x, y: sim.items[0].y });
    sim.step({});
    const ev = sim.drain();
    expect(ev.some((e) => e.type === "eat")).toBe(true);
    expect(p.hp).toBeGreaterThan(10);
    expect(sim.items).toHaveLength(0);
  });

  it("eat heals by a share of the hero's health and never past full", () => {
    const p = { hp: 90, hpMax: 100 };
    eat(p, { heal: 0.3 });
    expect(p.hp).toBe(100);
  });
});

describe("a gas bottle", () => {
  it("carries its blast with it: how far and how hard", () => {
    const [b] = breakablesOf({ props: [{ at: [1, 2, 0], break: { hp: 20, r: 0.3, h: 1, boom: { r: 2.6, damage: 160 } } }] });
    expect(b.boom).toEqual({ r: 2.6, damage: 160 });
  });
});

describe("a gas bottle in a fight", () => {
  it("throws everyone near it off his feet, the foe hurt more than the hero", () => {
    const sim = new BrawlSim({ ...GAME, arena: { radius: 9, props: [{ glb: "g.glb", at: [0, 0, 0], break: { hp: 20, r: 0.3, h: 1, boom: { r: 3, damage: 160 } } }] } }, CHARS, 1);
    sim.start();
    sim.state = "fight";
    const p = sim.player;
    const foe = sim.fighters.find((f) => f.team === "enemy");
    Object.assign(p, { x: -1, y: 0, invuln: 0 });
    Object.assign(foe, { x: 1, y: 0, invuln: 0 });
    const [hp, fhp] = [p.hp, foe.hp];
    sim.breakProp(sim.props[0], 99, [0, 0, 0.5], 0);
    expect(foe.state).toBe("launched");
    expect(fhp - foe.hp).toBeGreaterThan(hp - p.hp);
    expect(hp - p.hp).toBeGreaterThan(0);
    expect(foe.vx).toBeGreaterThan(0);
    expect(sim.drain().some((e) => e.type === "blast")).toBe(true);
  });
});
