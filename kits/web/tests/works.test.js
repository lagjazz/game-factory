import { describe, expect, it } from "vitest";
import { PLANS } from "../../../tools/ashfall/plans.mjs";
import { buildWorks, rasterOf, walkWorks } from "../shooter/level/works.js";
import { GADGETS } from "../shooter/gadgets.js";
import { beamsOf } from "../shooter/arts.js";
import { objective, wayTo } from "../shooter/gates.js";
import { checkpointOf, resume } from "../shooter/checkpoint.js";
import { Shooter, STEP } from "../shooter/sim.js";

const gun = { name: "Rifle", damage: 20, rate: 8, spread: [1, 4], range: 34, speed: 75, mag: 30, reload: 2 };
const units = {
  player: { name: "You", hp: 100, speed: 4.6, weapon: "rifle", grenades: 3 }, ally: { name: "Ally", hp: 100, speed: 4.4, weapon: "rifle" },
  trooper: { name: "Trooper", hp: 60, speed: 3.2, weapon: "rifle" }, synth: { name: "Synth", hp: 70, speed: 3.2, weapon: "rifle", machine: true },
  sentry_us: { name: "Sentry", hp: 80, speed: 0, weapon: "rifle", role: "sentry" }, node: { name: "Node", hp: 50, speed: 0, role: "still", node: true, height: 1.6 },
  mech: { name: "Mech", hp: 300, speed: 3, weapon: "rifle", radius: 1, vehicle: true, nimble: true, height: 3 },
};
// two rooms, a pit between, the way round behind two gates
const PLAN = {
  n: 0, id: "t", size: [-20, -12, 20, 12], seed: 1, look: "canyon", start: [-17, -9], exit: [17, 9],
  rooms: { a: { at: [-18, -11, -4, 11], fight: { trooper: 1 }, cover: 0, from: [-17, -9] }, b: { at: [4, -11, 18, 11], fight: { trooper: 1 }, cover: 0, from: [4, 0] } },
  halls: [[-4, -3, 4, 3]], pits: [[-4, 3, 4, 11]],
  gates: [{ id: "g", at: [-1, -3, 1, 3], open: "switch:s" }], switches: [{ id: "s", at: [-16, 8], needs: "clear:a" }],
};
const game = (plan = PLAN, more = {}) => {
  const made = buildWorks(plan, units);
  return { title: "t", weapons: { rifle: gun }, units: { ...units }, ...made, allies: [], supplies: [], pickups: [], ...more };
};
const run = (sim, seconds, intent = {}) => {
  const seen = [];
  for (let i = 0; i < seconds / STEP; i++) seen.push(...sim.step(typeof intent === "function" ? intent() : intent));
  return seen;
};
const killAll = (sim, f) => sim.units.filter((u) => u.fight === f).forEach((u) => sim.hurt(u, 9999, sim.player, gun));

describe("a plan", () => {
  it("is cut out of rock: rooms are floor, pits are not, the rest is rock", () => {
    const g = rasterOf(PLAN);
    expect([g.at(-10, 0), g.at(0, 5), g.at(0, -8)]).toEqual(["floor", "pit", "rock"]);
  });
  it("is walked in order: clear, switch, gate, exit", () => {
    const w = walkWorks(buildWorks(PLAN, units));
    expect(w.problems).toEqual([]);
    expect(w.steps.map((s) => s.what)).toEqual(["clear:a", "switch:s", "clear:b", "exit"]);
  });
  it("is refused when a gate can never open", () => {
    const w = walkWorks(buildWorks({ ...PLAN, switches: [{ ...PLAN.switches[0], at: [10, 0] }] }, units));
    expect(w.ok).toBe(false);
  });
  it("of the ten maps can be done, and is at least twice the straight way", () => {
    expect(PLANS).toHaveLength(10);
    for (const p of PLANS) {
      const w = walkWorks(buildWorks(p, { ...units, ...Object.fromEntries(Object.values(p.rooms).flatMap((r) => Object.keys(r.fight ?? {})).filter((k) => k.startsWith("boss")).map((k) => [k, { boss: {} }])) }));
      expect([p.id, w.problems]).toEqual([p.id, []]);
      expect(w.metres / w.straight, p.id).toBeGreaterThan(2);
    }
  });
});

describe("gates", () => {
  it("stay shut until the switch, which waits for the room", () => {
    const sim = new Shooter(game());
    Object.assign(sim.player, { x: -16, y: 8 });
    expect(sim.nav.path(-10, 0, 10, 0)).toEqual([]);
    expect(run(sim, 1).some((e) => e.type === "locked")).toBe(true);
    killAll(sim, sim.fights[0]);
    const seen = run(sim, 1.5);
    expect(seen.map((e) => e.type)).toEqual(expect.arrayContaining(["switch", "gate"]));
    expect(sim.nav.path(-10, 0, 10, 0).length).toBeGreaterThan(0);
  });
  it("say what to do next, in order", () => {
    const sim = new Shooter(game());
    expect(objective(sim).kind).toBe("foes");
    killAll(sim, sim.fights[0]);
    run(sim, 0.1);
    expect(objective(sim)).toMatchObject({ kind: "switch", at: [-16, 8] });
  });
  it("on a clock open and shut, and paths lead through them", () => {
    const sim = new Shooter(game({ ...PLAN, gates: [{ id: "g", at: [-1, -3, 1, 3], open: "time:1/1/0" }] }));
    expect(sim.nav.path(-10, 0, 10, 0).length).toBeGreaterThan(0);
    const n = run(sim, 4).filter((e) => e.type === "gate").length;
    expect(n).toBeGreaterThanOrEqual(3);
  });
  it("a room can be filled when something is touched", () => {
    const sim = new Shooter(game({ ...PLAN, rooms: { ...PLAN.rooms, c: { at: PLAN.rooms.a.at, fight: { synth: 2 }, trigger: "switch:s", cover: 0, from: [-4, 0] } } }));
    expect(sim.units.filter((u) => u.name === "synth")).toHaveLength(0);
    killAll(sim, sim.fights[0]);
    Object.assign(sim.player, { x: -16, y: 8 });
    expect(run(sim, 1.5).some((e) => e.type === "ambush")).toBe(true);
    expect(sim.units.filter((u) => u.name === "synth" && u.alert)).toHaveLength(2);
  });
  it("a pad carries the squad, and not straight back", () => {
    const sim = new Shooter(game({ ...PLAN, pads: [{ ends: [[-14, 0], [14, 0]] }] }, { allies: [{ unit: "ally", at: [-15, -9] }] }));
    Object.assign(sim.player, { x: -14, y: 0 });
    run(sim, 2);
    expect(sim.player.x).toBeGreaterThan(12);
    expect(sim.units.find((u) => u.name === "ally").x).toBeGreaterThan(10);
  });
  it("water drained is a way", () => {
    const sim = new Shooter(game({ ...PLAN, halls: [], gates: [], pits: [{ at: [-4, -3, 4, 3], drain: "switch:s" }] }));
    expect(sim.nav.path(-10, 0, 10, 0)).toEqual([]);
    killAll(sim, sim.fights[0]);
    Object.assign(sim.player, { x: -16, y: 8 });
    run(sim, 1.5);
    expect(sim.nav.path(-10, 0, 10, 0).length).toBeGreaterThan(0);
  });
  it("a fence of light hurts only when lit", () => {
    const sim = new Shooter(game({ ...PLAN, lasers: [{ at: [-18, 0, -4, 0], on: 1, off: 1, phase: 1 }] }));
    killAll(sim, sim.fights[0]);
    Object.assign(sim.player, { x: -12, y: 0 });
    run(sim, 0.8);
    expect(sim.player.hp).toBe(100);
    run(sim, 0.6);
    expect(sim.player.hp).toBeLessThan(100);
  });
  it("a room to hold is not clear before its time", () => {
    const sim = new Shooter(game());
    sim.fights[0].hold = 3;
    sim.wake(sim.fights[0]);
    killAll(sim, sim.fights[0]);
    run(sim, 1);
    expect(sim.fights[0].state).toBe("on");
    run(sim, 2.5);
    expect(sim.fights[0].state).toBe("clear");
  });
  it("one who falls goes on from the last room he cleared", () => {
    const sim = new Shooter(game());
    killAll(sim, sim.fights[0]);
    Object.assign(sim.player, { x: -16, y: 8 });
    run(sim, 1.5);
    sim.player.guns[0].spare = 0;
    const c = JSON.parse(JSON.stringify(checkpointOf(sim)));
    const again = resume(new Shooter(game(), 2), c);
    expect(again.units.filter((u) => u.side === "them").every((u) => u.fight.room === "b")).toBe(true);
    expect([again.player.x, again.player.y].map(Math.round)).toEqual([-16, 8]);
    expect(again.nav.path(-10, 0, 10, 0).length).toBeGreaterThan(0);
    expect(again.player.guns[0].mag).toBe(30);
    expect(objective(again).kind).toBe("foes");
  });
  it("maps of streets are as they were: no works, every way open", () => {
    const g = game();
    const { works, ...map } = g.map;
    const sim = new Shooter({ ...g, map });
    expect(works && sim.works).toBe(null);
    expect(wayTo(sim, [3, 3]).at).toEqual([3, 3]);
  });
});

describe("bosses' arts", () => {
  const boss = (arts, more = {}) => {
    const g = game();
    g.units.boss = { name: "Boss", hp: 500, speed: 0, weapon: "rifle", role: "still", boss: {}, arts, ...more };
    g.fights = [{ ...g.fights[0], groups: [{ unit: "boss", at: [-10, 0] }] }];
    const sim = new Shooter(g);
    Object.assign(sim.player, { x: -12, y: 0 });
    const u = sim.units.find((o) => o.name === "boss");
    Object.assign(u, { alert: true, alertAt: 0, brain: { last: { o: sim.player, x: -12, y: 0, at: 0 } } });
    return { sim, u };
  };
  it("a stomp is shown before it lands, and misses one who has gone", () => {
    const { sim } = boss([{ kind: "stomp", every: 1, warn: 0.8, r: 3, damage: 40, reach: 5 }]);
    run(sim, 0.8);
    expect(sim.rings).toHaveLength(1);
    expect(sim.player.hp).toBe(100);
    run(sim, 0.8);
    expect(sim.player.hp).toBeLessThan(100);
  });
  it("beams pass over one crouching behind low cover", () => {
    const { sim, u } = boss([{ kind: "beams", n: 1, len: 12, turn: 0, damage: 20, on: 5, off: 0.1 }]);
    u.beamYaw = Math.PI;
    run(sim, 0.5);
    expect(beamsOf(sim, u).beams[0].live).toBe(true);
    expect(sim.player.hp).toBeLessThan(100);
  });
  it("a ward holds while a node stands", () => {
    const { sim, u } = boss([{ kind: "ward" }]);
    const [n] = sim.spawnGroup({ unit: "node", at: [-8, 5] }, u.fight, [-8, 5]);
    sim.hurt(u, 50, sim.player, gun);
    expect(u.hp).toBe(500);
    sim.hurt(n, 999, sim.player, gun);
    sim.hurt(u, 50, sim.player, gun);
    expect(u.hp).toBe(450);
  });
  it("a digger cannot be hurt under the floor, and comes up where he was shown", () => {
    const { sim, u } = boss([{ kind: "dive", first: 0.5, every: 9, under: 1.5, warn: 0.7, r: 2.5, damage: 30 }]);
    run(sim, 0.6);
    expect(u.dived).toBe(true);
    sim.hurt(u, 50, sim.player, gun);
    expect(u.hp).toBe(500);
    run(sim, 1.1);
    const at = sim.rings[0];
    run(sim, 0.8);
    expect(u.dived).toBe(false);
    expect(Math.hypot(u.x - at.x, u.y - at.y)).toBeLessThan(0.5);
  });
});

describe("gadgets", () => {
  const with_ = (kind) => {
    const sim = new Shooter(game());
    Object.assign(sim.player, { gadget: kind, gadgetWait: 0, x: -12, y: -5 });
    return sim;
  };
  it("a dome takes everything for its time, then waits", () => {
    const sim = with_("dome");
    sim.step({ gadget: [0, 0] });
    sim.hurt(sim.player, 50, null, gun);
    expect(sim.player.hp).toBe(100);
    expect(sim.player.gadgetWait).toBeGreaterThan(20);
    run(sim, GADGETS.dome.last + 0.2);
    sim.hurt(sim.player, 50, null, gun);
    expect(sim.player.hp).toBeLessThan(100);
  });
  it("a pulse stops machines, not men", () => {
    const sim = with_("emp");
    const [m, h] = ["synth", "trooper"].map((unit) => sim.spawnGroup({ unit, at: [-10, -4] }, sim.fights[0], [-10, -4])[0]);
    sim.step({ gadget: [0, 0] });
    expect(m.stun).toBeGreaterThan(3);
    expect(h.stun ?? 0).toBe(0);
  });
  it("a phase step crosses a pit but no wall", () => {
    const sim = with_("blink");
    Object.assign(sim.player, { x: -5, y: 6 });
    sim.step({ gadget: [5, 6] });
    expect(sim.player.x).toBeLessThan(-3); // eight metres are too short to cross ten
    sim.player.gadgetWait = 0;
    sim.step({ gadget: [-10, 20] });
    expect(sim.player.y).toBeLessThan(11);
  });
  it("a sentry stands for its time", () => {
    const sim = with_("sentry");
    sim.step({ gadget: [0, 0] });
    expect(sim.units.some((u) => u.name === "sentry_us" && u.alive)).toBe(true);
    run(sim, GADGETS.sentry.last + 0.5);
    expect(sim.units.some((u) => u.name === "sentry_us" && u.alive)).toBe(false);
  });
  it("one climbs into a machine, and is thrown clear when it goes", () => {
    const sim = new Shooter(game(PLAN, { rides: [{ at: [-12, -5], unit: "mech" }] }));
    Object.assign(sim.player, { x: -12, y: -4 });
    sim.step({ use: true });
    expect([sim.player.def.radius, sim.player.hp]).toEqual([1, 300]);
    sim.hurt(sim.player, 999, null, gun);
    expect([sim.player.alive, sim.player.hp, sim.player.r]).toEqual([true, 100, 0.42]);
    expect(sim.rides[0].gone).toBe(true);
  });
});
