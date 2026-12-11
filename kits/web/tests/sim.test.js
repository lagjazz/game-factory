import { describe, expect, it } from "vitest";
import { Sim, STEP } from "../core/sim.js";
import { bot } from "../core/ai.js";
import { FlatWorld, SideWorld } from "../core/world.js";
import { segmentDistance, sweepHits } from "../core/hit.js";
import { fakeChar, fakeGame } from "./fake.js";

const ARENA = { start: [0, 0], arena: [-12, -12, 12, 12], waves: [[{ fighter: "grunt", at: [5, 0] }]] };
const SIDE = { start: [1, 0], ground: [[0, 20, 0], [23, 40, 0]], platforms: [[4, 8, 2]], enemies: [{ fighter: "grunt", x: 30 }], goal: 38 };

function make(level, over, seed) {
  const game = fakeGame(level, over);
  return new Sim(game, { dummy: fakeChar() }, level.ground ? new SideWorld(level) : new FlatWorld(level), seed);
}
function run(sim, seconds, input = () => ({})) {
  const seen = [];
  for (let t = 0; t < seconds && !sim.result; t += STEP) seen.push(...sim.step(input(sim)));
  return seen;
}
const frozen = { grunt: { speed: 0, aggro: 0 } };

describe("hit test", () => {
  it("measures between segments", () => {
    expect(segmentDistance([0, 0, 0], [1, 0, 0], [0.5, 2, -1], [0.5, 2, 1]).distance).toBeCloseTo(2);
  });
  it("needs the blade to reach the body", () => {
    const body = { x: 2, y: 0, z: 0, radius: 0.4, height: 1.8 };
    const up = { base: [0, 0, 1], tip: [0, 0, 2.4] };
    expect(sweepHits(up, { base: [0, 0, 1], tip: [1.8, 0, 1] }, body)).not.toBeNull();
    expect(sweepHits(up, { base: [0, 0, 1], tip: [1.2, 0, 1] }, body)).toBeNull();
  });
});

describe("fighting", () => {
  function swingAt(x) {
    const sim = make({ ...ARENA, waves: [[{ fighter: "grunt", at: [x, 0] }]] }, frozen);
    sim.step({ attack: true });
    const seen = run(sim, 1);
    return { sim, hits: seen.filter((e) => e.type === "hit") };
  }
  it("hits once per swing", () => {
    const { sim, hits } = swingAt(1.5);
    expect(hits).toHaveLength(1);
    expect(sim.fighters[1].hp).toBe(40);
    expect(sim.fighters[1].x).toBeGreaterThan(1.5);
  });
  it("misses when far", () => expect(swingAt(3.2).hits).toHaveLength(0));
  it("misses behind a target that is not aimed at", () => {
    const sim = make({ ...ARENA, waves: [[{ fighter: "grunt", at: [4.2, 0] }, { fighter: "grunt", at: [-4.2, 0] }]] }, frozen);
    sim.step({ attack: true });
    expect(run(sim, 1).some((e) => e.type === "hit")).toBe(false);
  });
  it("freezes both on a hit", () => {
    const sim = make({ ...ARENA, waves: [[{ fighter: "grunt", at: [1.5, 0] }]] }, frozen);
    sim.step({ attack: true });
    for (let i = 0; i < 60; i++) if (sim.step({}).some((e) => e.type === "hit")) break;
    expect(sim.player.stop).toBeGreaterThan(0);
    expect(sim.fighters[1].stop).toBeGreaterThan(0);
  });
  it("chains a combo from buffered presses", () => {
    const sim = make({ ...ARENA, waves: [[{ fighter: "grunt", at: [11, 11] }]] }, frozen);
    const clips = run(sim, 2.2, () => ({ attack: true })).filter((e) => e.type === "swing").map((e) => e.move.clip);
    expect(clips.slice(0, 3)).toEqual(["attack1", "attack2", "attack3"]);
  });
  it("lets a dodge escape a blade", () => {
    const sim = make({ ...ARENA, waves: [[{ fighter: "grunt", at: [1.3, 0] }]] }, { grunt: { speed: 0 } });
    const g = sim.fighters[1];
    sim.attack(g, g.def.attacks[0]);
    for (let i = 0; i < 12; i++) sim.step({});
    const seen = [...sim.step({ dodge: true, mx: 1 }), ...run(sim, 0.3)];
    expect(seen.some((e) => e.type === "hit" && e.e === sim.player)).toBe(false);
  });
  it("kills, then wins", () => {
    const sim = make({ ...ARENA, waves: [[{ fighter: "grunt", at: [1.5, 0] }]] }, { ...frozen, hero: { attacks: [{ clip: "attack1", damage: 99 }] } });
    sim.step({ attack: true });
    run(sim, 3);
    expect(sim.result).toBe("win");
  });
  it("loses when the hero dies", () => {
    const sim = make(ARENA, { hero: { hp: 5 } });
    run(sim, 20);
    expect(sim.result).toBe("lose");
  });
  it("sends the next wave", () => {
    const sim = make({ ...ARENA, waves: [[{ fighter: "grunt", at: [1.5, 0] }], [{ fighter: "grunt", at: [8, 0] }]] }, frozen);
    sim.fighters[1].hp = 1;
    sim.step({ attack: true });
    run(sim, 1);
    expect(sim.wave).toBe(1);
  });
  it("gives the same game for the same seed", () => {
    const end = () => {
      const s = make(ARENA, {}, 7);
      run(s, 6, bot);
      return [s.player.x, s.player.hp, s.stats.hits];
    };
    expect(end()).toEqual(end());
  });
});

describe("worlds", () => {
  it("keeps fighters out of walls and inside the arena", () => {
    const w = new FlatWorld({ arena: [-5, -5, 5, 5], boxes: [[1, -1, 3, 1]], circles: [[-2, 0, 0.5]] });
    const f = { x: 0, y: 0, z: 0, vx: 4, vy: 0, radius: 0.4 };
    for (let i = 0; i < 60; i++) w.move(f, STEP);
    expect(f.x).toBeCloseTo(0.6);
    f.vx = -4;
    for (let i = 0; i < 60; i++) w.move(f, STEP);
    expect(f.x).toBeCloseTo(-1.1);
    Object.assign(f, { x: 2, y: 0.8, vx: 0 });
    w.move(f, STEP);
    expect(f.y).toBeCloseTo(1.4);
  });
  it("lands on a one-way platform only from above", () => {
    const sim = make(SIDE);
    Object.assign(sim.player, { x: 6, z: 0 });
    let top = 0;
    sim.step({ jump: true });
    for (let i = 0; i < 90; i++) {
      sim.step({});
      top = Math.max(top, sim.player.z);
    }
    expect(top).toBeGreaterThan(1.9);
    expect([0, 2]).toContain(sim.player.z);
  });
  it("falling in a pit costs health and puts the hero back", () => {
    const sim = make(SIDE);
    sim.player.x = 21.5;
    const seen = run(sim, 2);
    expect(seen.some((e) => e.type === "fell")).toBe(true);
    expect(sim.player.hp).toBeLessThan(100);
    expect(sim.player.x).toBeLessThan(21);
  });
});

describe("bot", () => {
  it("finishes a side level with a gap", () => {
    const sim = make(SIDE, { hero: { hp: 400 } });
    run(sim, 60, bot);
    expect(sim.result).toBe("win");
  });
  it("finishes an arena and gets attacked on the way", () => {
    const sim = make({ ...ARENA, boxes: [[2, -2, 3, 2]], waves: [[{ fighter: "grunt", at: [6, 0] }, { fighter: "grunt", at: [6, 4] }]] }, { hero: { hp: 400 } });
    run(sim, 60, bot);
    expect(sim.result).toBe("win");
    expect(sim.stats.enemyAttackers.size).toBeGreaterThan(0);
  });
});
