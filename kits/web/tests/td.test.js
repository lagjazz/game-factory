import { describe, expect, it } from "vitest";
import { Route, rounded, routesOf } from "../td/route.js";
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

describe("looks", () => {
  it("an enemy with several models wears them in turn and the game plays the same", () => {
    const game = structuredClone(example);
    game.enemies.tank.model = ["tank", "heavy_tank"];
    const a = new Td(game, 7), b = new Td(example, 7);
    for (let i = 0; i < 4; i++) [a, b].forEach((t) => t.spawn({ g: { enemy: "tank" }, road: Object.keys(t.routes)[0] }));
    expect(a.enemies.map((e) => e.model)).toEqual(["heavy_tank", "tank", "heavy_tank", "tank"]);
    expect(b.enemies.every((e) => e.model === "tank")).toBe(true);
    expect(a.enemies.map((e) => e.side)).toEqual(b.enemies.map((e) => e.side));
  });
});

describe("land", () => {
  it("rounds the corners of a road but keeps its ends", () => {
    const pts = rounded([[0, 0], [10, 0], [10, 10]], 3);
    expect(pts[0]).toEqual([0, 0]);
    expect(pts.at(-1)).toEqual([10, 10]);
    expect(pts.length).toBeGreaterThan(5);
    const road = routesOf({ roads: { a: [[0, 0], [10, 0], [10, 10]] } }).a;
    expect(road.length).toBeLessThan(20);
    expect(road.length).toBeGreaterThan(18);
    expect(road.distance(10, 0)).toBeGreaterThan(0.5); // the corner is cut
    expect(road.distance(10, 0)).toBeLessThan(1.5);
  });
  it("a short leg gets a small curve", () => {
    const pts = rounded([[0, 0], [2, 0], [2, 10]], 3);
    for (const [x, y] of pts) expect(x).toBeLessThanOrEqual(2 + 1e-9), expect(y).toBeGreaterThanOrEqual(-1e-9);
  });
  it("cannot build in a river or a wood, but can on a hill and on the bridge's banks", () => {
    const s = new Td(game({ map: { ...game().map, river: [[-6, -10], [-6, 10]], woods: [[10, 6, 3]], hills: [[10, -6, 4, 2]] } }));
    expect(s.whyNot(-6, 5)).toBe("water");
    expect(s.whyNot(-7, 5)).toBe("water");
    expect(s.whyNot(-9, 5)).toBe(null);
    expect(s.whyNot(11, 7)).toBe("trees");
    expect(s.whyNot(11, -7)).toBe(null);
    expect(s.whyNot(-6, 1)).toBe("road"); // the bridge
  });
  it("cannot build where a ruined house stands", () => {
    const s = new Td(game({ map: { ...game().map, ruins: [[10, 6, 4]] } }));
    expect(s.whyNot(11, 7)).toBe("ruins");
    expect(s.whyNot(11, -7)).toBe(null);
  });
});


describe("river water", () => {
  it("faces the sky, so the camera above can see it", async () => {
    const THREE = await import("three");
    const { buildWater } = await import("../td/land.js");
    const scene = new THREE.Scene();
    buildWater(scene, [[0, 10], [1, 0], [0, -10]]);
    const water = scene.children[0];
    // the shader makes its own wave normals, so judge the winding the GPU culls by
    const geo = water.geometry.clone();
    geo.computeVertexNormals();
    const n = geo.attributes.normal;
    for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBeGreaterThan(0.9);
  });
});

describe("enemies left in the wave", () => {
  it("counts the ones on the road and the ones still to come, down to none", () => {
    const sim = new Td(example, 1);
    expect(sim.remaining).toBe(0);
    sim.callWave();
    const total = example.waves[0].groups.reduce((s, g) => s + g.count, 0);
    expect(sim.remaining).toBe(total);
    expect(sim.waveSize).toBe(total);
    for (let i = 0; i < 60 * 600 && sim.remaining > 0 && !sim.result; i++) sim.step();
    expect(sim.remaining).toBe(0);
  });
});

import { clipLine, slabOf, terrace } from "../td/land.js";

describe("the slab", () => {
  const map = { size: [-16, -10, 16, 10], roads: { main: [[-24, 6], [0, 6], [14, 3]] } };
  it("holds the field, land around it and every road start", () => {
    const [x0, y0, x1, y1] = slabOf(map);
    expect(x0).toBeLessThan(-24);
    expect(y0).toBeLessThan(-10);
    expect(x1).toBeGreaterThan(16);
    expect(y1).toBeGreaterThan(14);
  });
  it("cuts lines at its edge", () => {
    expect(clipLine([[-50, 0], [0, 0], [0, 50]], [-10, -10, 10, 10])).toEqual([[-10, 0], [0, 0], [0, 10]]);
    expect(clipLine([[-50, 20], [50, 20]], [-10, -10, 10, 10])).toEqual([]);
  });
  it("makes flat steps with steep sides", () => {
    expect(terrace(1.0, 2)).toBe(0);
    expect(terrace(2.1, 2)).toBeCloseTo(2);
    expect(terrace(3.95, 2)).toBeGreaterThan(3.9);
  });
});

import { natural } from "../td/route.js";

describe("natural roads", () => {
  it("wander a little but keep both ends and stay near the plan", () => {
    const plan = [[-20, 0], [0, 0], [0, 20]];
    const road = natural(plan, 1);
    expect(road[0]).toEqual(plan[0]);
    expect(road.at(-1)).toEqual(plan.at(-1));
    expect(road.some(([, y]) => Math.abs(y) > 0.05 && Math.abs(y) < 1.5)).toBe(true);
    expect(natural(plan, 1)).toEqual(road);
    expect(natural(plan, 2)).not.toEqual(road);
  });
});
