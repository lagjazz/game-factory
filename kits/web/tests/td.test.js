import { describe, expect, it } from "vitest";
import { Route } from "../td/route.js";
import { STEP, Td, damageTo, levelOf } from "../td/sim.js";
import { makeBot } from "../td/bots.js";
import example from "../specs/td.json";

const game = (over = {}) => ({
  money: 1000, lives: 10, rest: 10,
  map: { size: [-20, -10, 20, 10], cell: 2, roads: { main: [[-20, 0], [20, 0]] }, blocked: [[-4, 4, 0, 8]] },
  towers: {
    mg: { cost: 100, targets: ["ground"], range: 6, rate: 5, damage: 10, weapon: "bullet", upgrades: [{ cost: 80, damage: 25 }] },
    gun: { cost: 200, targets: ["ground"], range: 12, rate: 1, damage: 50, splash: 2, pierce: 20, speed: 20, weapon: "shell" },
    at: { cost: 200, targets: ["ground"], range: 12, rate: 0.5, damage: 100, pierce: 50, speed: 15, weapon: "missile" },
    aa: { cost: 150, targets: ["air"], range: 12, rate: 3, damage: 20, weapon: "flak", splash: 1 },
  },
  enemies: {
    man: { hp: 50, speed: 2, bounty: 5 },
    tank: { hp: 300, armor: 15, speed: 1, bounty: 30, leak: 3 },
    heli: { hp: 100, speed: 4, bounty: 20, air: true },
  },
  strike: { cooldown: 30, delay: 1, radius: 4, damage: 200 },
  waves: [{ groups: [{ enemy: "man", count: 3, every: 1 }], bonus: 50 }, { groups: [{ enemy: "man", count: 1, every: 1 }] }],
  ...over,
});
const only = (enemy, count = 1) => [{ groups: [{ enemy, count, every: 1 }] }];
const run = (sim, seconds) => {
  const all = [];
  for (let t = 0; t < seconds && !sim.result; t += STEP) all.push(...sim.step());
  return all;
};

describe("route", () => {
  const r = new Route([[0, 0], [10, 0], [10, 5]]);
  it("knows its length, points and direction", () => {
    expect(r.length).toBe(15);
    expect(r.at(12)).toMatchObject({ x: 10, y: 2 });
    expect(r.at(12).yaw).toBeCloseTo(Math.PI / 2);
    expect(r.at(99)).toMatchObject({ x: 10, y: 5 });
  });
  it("keeps a side offset and measures distance", () => {
    expect(r.at(5, 1).y).toBeCloseTo(1);
    expect(r.distance(5, 3)).toBeCloseTo(3);
  });
});

describe("building", () => {
  it("costs money and takes the cell", () => {
    const s = new Td(game());
    expect(s.build("mg", 1, 5).ok).toBe(true);
    expect(s.money).toBe(900);
    expect(s.build("mg", 1.4, 5.2).why).toBe("taken");
  });
  it.each([[1, 1, "road"], [19, 3, "blocked"], [-3, 5, "blocked"], [25, 5, "outside"]])("refuses %s,%s: %s", (x, y, why) => {
    const s = new Td(game());
    expect(s.build("mg", x, y).why).toBe(why);
    expect(s.money).toBe(1000);
  });
  it("refuses what cannot be paid", () => {
    expect(new Td(game({ money: 50 })).build("mg", 1, 5).why).toBe("money");
  });
  it("upgrades, stops at the top, and sells for 70% of everything spent", () => {
    const s = new Td(game());
    const t = s.build("mg", 1, 5).tower;
    expect(s.upgrade(t.id).ok).toBe(true);
    expect(levelOf(t.def, t.level).damage).toBe(25);
    expect(s.upgrade(t.id).why).toBe("top");
    expect(s.sell(t.id).refund).toBe(126);
    expect(s.money).toBe(1000 - 180 + 126);
    expect(s.build("mg", 1, 5).ok).toBe(true);
  });
});

describe("damage", () => {
  it("armour stops small bullets, piercing beats armour", () => {
    expect(damageTo({ armor: 15 }, 10, 0)).toBeCloseTo(1.5);
    expect(damageTo({ armor: 15 }, 100, 50)).toBe(100);
    expect(damageTo({}, 10, 0)).toBe(10);
  });
});

describe("waves", () => {
  it("wait for the player, then the enemies walk in and cost lives", () => {
    const s = new Td(game());
    run(s, 20);
    expect(s.enemies).toHaveLength(0);
    s.callWave();
    run(s, 25);
    expect(s.lives).toBe(7);
    expect(s.stats.leaked).toBe(3);
  });
  it("pay a bonus when cleared and go on by themselves", () => {
    const s = new Td(game());
    s.build("mg", 1, 5);
    s.callWave();
    run(s, 15);
    expect(s.wave).toBe(0);
    expect(s.money).toBe(900 + 15 + 50);
    run(s, 12);
    expect(s.wave).toBe(1);
  });
  it("pay for calling early, but not in the middle of a wave", () => {
    const s = new Td(game());
    s.callWave();
    expect(s.callWave().ok).toBe(false);
    const t = new Td(game());
    t.build("mg", 1, 5);
    t.callWave();
    run(t, 17);
    const before = t.money;
    expect(t.callWave().ok).toBe(true);
    expect(t.money).toBeGreaterThan(before);
  });
  it("end in a win or a loss", () => {
    const s = new Td(game({ lives: 1 }));
    s.callWave();
    expect(run(s, 60).at(-1).type).toBe("lose");
    const w = new Td(game({ waves: only("man") }));
    w.build("mg", 1, 5);
    w.callWave();
    run(w, 60);
    expect(w.result).toBe("win");
  });
  it("a big enemy costs more lives", () => {
    const s = new Td(game({ waves: only("tank") }));
    s.callWave();
    run(s, 45);
    expect(s.lives).toBe(7);
  });
});

describe("weapons", () => {
  const fight = (tower, enemy, seconds = 45) => {
    const s = new Td(game({ waves: only(enemy) }));
    s.build(tower, 1, 5);
    s.callWave();
    run(s, seconds);
    return s;
  };
  it.each([["mg", "man"], ["gun", "man"], ["at", "tank"], ["aa", "heli"]])("%s kills %s", (t, e) => {
    expect(fight(t, e).stats.kills).toBe(1);
  });
  it.each([["mg", "heli"], ["gun", "heli"], ["aa", "man"], ["mg", "tank"]])("%s does not kill %s", (t, e) => {
    expect(fight(t, e).stats.kills).toBe(0);
  });
  it("a splash hurts everyone near", () => {
    const s = new Td(game({ waves: [{ groups: [{ enemy: "man", count: 4, every: 0.2 }] }] }));
    s.build("gun", 1, 5);
    s.callWave();
    const hits = run(s, 12).filter((e) => e.type === "boom");
    expect(hits.length).toBeGreaterThan(0);
    expect(s.enemies.filter((e) => e.hp < 50).length + s.stats.kills).toBeGreaterThan(1);
  });
  it("shoots only when the turret points at the target", () => {
    const s = new Td(game());
    const t = s.build("mg", 1, 5).tower;
    t.yaw = Math.PI / 2;
    s.callWave();
    for (let i = 0; i < 60 * 12; i++)
      for (const e of s.step()) if (e.type === "shot") {
        const want = Math.atan2(e.to[1] - t.y, e.to[0] - t.x);
        expect(Math.abs(Math.atan2(Math.sin(want - t.yaw), Math.cos(want - t.yaw)))).toBeLessThan(0.2);
      }
  });
  it("cannot shoot what is too near for it", () => {
    const g = game({ waves: only("man") });
    g.towers.gun.minRange = 50;
    const s = new Td(g);
    s.build("gun", 1, 5);
    s.callWave();
    expect(run(s, 20).some((e) => e.type === "shot")).toBe(false);
  });
});

describe("air strike", () => {
  it("lands after a delay and then has to cool down", () => {
    const s = new Td(game());
    s.callWave();
    run(s, 4);
    const e = s.enemies[0];
    expect(s.callStrike(e.x + 2, e.y).ok).toBe(true);
    expect(s.callStrike(0, 0).why).toBe("cooldown");
    run(s, 1.5);
    expect(s.stats.kills).toBeGreaterThan(0);
  });
});

describe("whole games", () => {
  const play = (name, seed, only) => {
    const s = new Td(example, seed);
    const bot = makeBot(name, seed, only);
    while (!s.result && s.time < 1800) {
      bot(s);
      s.step();
    }
    return s;
  };
  it("are the same every time", () => {
    const [a, b] = [play("smart", 3), play("smart", 3)];
    expect([a.time, a.lives, a.money]).toEqual([b.time, b.lives, b.money]);
  });
  it("cannot be won by doing nothing", () => {
    const s = new Td(example);
    s.callWave();
    run(s, 1800);
    expect(s.result).toBe("lose");
  });
  it("can be won by a good player", () => {
    expect(play("smart", 1).result).toBe("win");
  });
});
