import { describe, expect, it } from "vitest";
import { bossOf, withBoss } from "../td/boss.js";
import { STEP, Td } from "../td/sim.js";
import example from "../specs/td.json";

const walker = { name: "Walker", model: "walker", hp: 4000, speed: 0.7, bounty: 300, size: 2, leak: 5, boss: { regen: 0.01, room: 4 } };
function withWalker(extra = {}) {
  const game = structuredClone(example);
  game.enemies.walker = { ...walker, boss: { ...walker.boss, ...extra } };
  game.waves[0] = { groups: [{ enemy: "jeep", count: 12, every: 1 }], boss: "walker" };
  return game;
}

describe("bosses", () => {
  it("reads a wave's boss written either way", () => {
    expect(bossOf({ waves: [{ boss: "walker" }] }, 0)).toEqual({ enemy: "walker" });
    expect(bossOf({ waves: [{ boss: { enemy: "walker", hp: 2 } }] }, 0)).toEqual({ enemy: "walker", hp: 2 });
    expect(bossOf({ waves: [{}] }, 0)).toBeNull();
  });

  it("comes in the middle of the wave with the road around it kept clear", () => {
    const list = Array.from({ length: 11 }, (_, i) => ({ at: i, g: { enemy: "jeep" }, road: "main" }));
    const out = withBoss(list, { enemy: "walker" }, walker, "main").sort((a, b) => a.at - b.at);
    const boss = out.find((e) => e.g.boss);
    expect(boss.at).toBe(5);
    expect(out.length).toBe(12);
    for (const e of out) if (e !== boss) expect(Math.abs(e.at - boss.at)).toBeGreaterThanOrEqual(4);
    expect(withBoss(list, null, null, "main")).toBe(list);
  });

  it("enters once, is announced, and nobody crowds it", () => {
    const sim = new Td(withWalker(), 1);
    sim.callWave();
    let seen = 0;
    let closest = Infinity;
    for (let i = 0; i < 60 * 120 && !sim.result; i++) {
      for (const ev of sim.step()) if (ev.type === "boss") seen += 1;
      const boss = sim.enemies.find((e) => e.boss);
      if (boss) for (const e of sim.enemies) if (e !== boss && e.d < boss.d) closest = Math.min(closest, boss.d - e.d);
    }
    expect(seen).toBe(1);
    expect(closest).toBeGreaterThan(2.5);
  });

  it("mends itself and calls escorts that count in the wave", () => {
    const sim = new Td(withWalker({ escort: { enemy: "soldier", every: 3, count: 2 } }), 1);
    sim.callWave();
    let boss;
    while (!(boss = sim.enemies.find((e) => e.boss))) sim.step();
    const size = sim.waveSize;
    boss.hp = boss.max / 2;
    for (let i = 0; i < Math.round(4 / STEP); i++) sim.step();
    expect(boss.hp).toBeGreaterThan(boss.max / 2 + boss.max * 0.01 * 3.5);
    expect(sim.waveSize).toBe(size + 2);
    expect(sim.enemies.filter((e) => e.escort).length).toBe(2);
  });
});

describe("aiming at the first enemy", () => {
  it("means the one furthest along the road, however slow it is", () => {
    const sim = new Td(withWalker(), 1);
    const road = Object.keys(sim.routes)[0];
    const boss = sim.spawn({ g: { enemy: "walker", boss: true }, road });
    const jeep = sim.spawn({ g: { enemy: "jeep" }, road });
    boss.d = 20;
    jeep.d = 16;
    for (const e of [boss, jeep]) Object.assign(e, e.route.at(e.d, e.side));
    const tower = { x: boss.x, y: boss.y + 3, aim: "first" };
    expect(sim.pick(tower, { range: 30, minRange: 0, targets: ["ground"] })).toBe(boss);
  });
});
