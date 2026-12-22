// The dragon lantern flown through the last fight (brawler/umbrella.js pass, gored).
import { describe, expect, it } from "vitest";
import { dragonAt, gored, hazardFor } from "../brawler/umbrella.js";
import { GAME, duel, run } from "./brawler_fixture.js";

const HZ = { kind: "dragon", every: 300, warn: 60, r: 0.9, damage: 80 };
const boss = (over = {}) => ({ id: 9, hp: 40, hpMax: 100, x: 5, y: 0, z: 0, state: "idle", def: { phases: [{ below: 0.5, hazard: HZ }] }, ...over });

describe("the dragon's pass", () => {
  const hero = { id: 1, x: 10, y: 1.5, z: 0, state: "idle" };
  it("comes down the lane the hero stood in, after its warning", () => {
    const h = hazardFor(boss(), hero, 1000, () => 0.1);
    expect(h).toMatchObject({ dragon: true, y: 1.5, dir: 1, start: 1060 });
    expect(dragonAt(h, 1059)).toBeNull();
    expect(dragonAt(h, 1060)).toBeLessThan(0);
    expect(dragonAt(h, h.fall)).toBeGreaterThan(20);
  });
  it("strikes who stands in the lane, not who stepped aside, jumped, or holds its pole", () => {
    const b = boss({ x: 10, y: 1.5 });
    const h = hazardFor(b, hero, 0, () => 0.1);
    const at = h.start + Math.round((13 / 15) * 60);
    expect(gored(h, at, [hero, b])).toEqual([hero]);
    expect(gored(h, at, [{ ...hero, y: 3 }])).toEqual([]);
    expect(gored(h, at, [{ ...hero, z: 1.2 }])).toEqual([]);
    h.done.add(1);
    expect(gored(h, at, [hero])).toEqual([]);
  });
});

describe("in the sim", () => {
  it("warns with a gong, then floors one who stays", () => {
    const { sim, p, d } = duel(4);
    d.def = { ...GAME.fighters.dummy, boss: true, phases: [{ below: 1, hazard: { ...HZ, warn: 30 } }], ai: { skill: 0, aggro: 0 } };
    d.memory.next = 1e9;
    p.y = 2;
    d.y = -3;
    const hp = p.hp;
    const ev = run(sim, 150);
    expect(ev.some((e) => e.type === "dragon_warn")).toBe(true);
    expect(ev.some((e) => e.type === "hit" && e.o === p && e.damage >= 60)).toBe(true);
    expect(p.hp).toBeLessThan(hp);
    expect(ev.some((e) => e.type === "hazard_fall")).toBe(false);
  });
});
