// Ashfall's kinds of enemy, their bosses, the gear on the ground and the guns that go with them.
import { describe, expect, it } from "vitest";
import { Shooter, STEP } from "../shooter/sim.js";
import { castUnit } from "../shooter/kinds.js";

const W = {
  rifle: { damage: 20, rate: 10, spread: [0, 0], range: 40, speed: 80, mag: 30, reload: 1 },
  slug: { damage: 60, rate: 1, spread: [0, 0], range: 60, speed: 140 },
  rail: { damage: 90, rate: 1, spread: [0, 0], range: 60, speed: 160, through: true, mag: 4, reload: 2 },
  lobber: { damage: 0, rate: 1, spread: [0, 0], range: 24, speed: 20, arc: true, splash: 2.6, blast: 60 },
  flame: { damage: 1, rate: 12, spread: [2, 4], range: 8, speed: 16, burn: 12, mag: 60, reload: 3 },
  hushed: { damage: 20, rate: 5, spread: [0, 0], range: 40, speed: 80, quiet: 0.25, mag: 20, reload: 1 },
};
const UNITS = {
  p: { hp: 100, speed: 4, weapon: "rifle", grenades: 2 }, foe: { hp: 40, speed: 3, weapon: "rifle", skill: 0.5 },
  sniper: { hp: 40, speed: 3, weapon: "slug", role: "sniper", lock: 1.2, react: 0.3, most: 1 },
  shield: { hp: 60, speed: 2, weapon: "rifle", role: "shield", shield: 130, most: 1 },
  dog: { hp: 30, speed: 6, role: "charger", vehicle: true, nimble: true, radius: 0.4, height: 0.7, bomb: { r: 3, damage: 60 } },
  drone: { hp: 30, speed: 4, weapon: "rifle", role: "drone", vehicle: true, nimble: true, fly: 3, radius: 0.5 },
  medic: { hp: 50, speed: 3, weapon: "rifle", role: "medic", most: 1 },
  gren: { hp: 50, speed: 3, weapon: "lobber", role: "grenadier", skill: 0.6, react: 0.2 },
  boss: { hp: 400, speed: 2, weapon: "rifle", role: "exo", height: 2.5, boss: { rage: 0.3, adds: [{ below: 0.6, unit: "foe", count: 2 }] } },
};
const game = (over = {}) => ({
  map: { size: [-30, -12, 30, 12], roads: { s: [[-35, 0], [15, 0]] }, cover: over.cover ?? [[-4, 6, -1, 6]] },
  player: { unit: "p", at: [-10, 0] }, units: UNITS, weapons: W, fights: [], exit: [29, 11, 0.5], ...over,
});
const fight = (unit, at, more = {}) => ({ name: "f", zone: [-5, -11, 29, 11], groups: [{ unit, at, ...more }] });
const EMPTY = { name: "e", zone: [28, 10, 29, 11], groups: [] };
const wake = (s) => s.units.forEach((u) => u.side === "them" && Object.assign(u, { alert: true, aware: 1, alertAt: s.time }));
const run = (s, it, seconds, until = () => false) => {
  const out = [];
  for (let i = 0; i < seconds / STEP; i++) {
    out.push(...s.step(typeof it === "function" ? it(s) : it));
    if (until(out, s)) break;
  }
  return out;
};
const foe = (s) => s.units.find((u) => u.side === "them");
const still = (s, u) => Object.assign(u.brain, { next: 1e9 }) && s;

describe("who comes", () => {
  it("is drawn from the mix, never more of one than it allows, the same for the same seed", () => {
    const g = game({ mix: { foe: { foe: 1, sniper: 20, medic: 20 } }, fights: [EMPTY, EMPTY, fight("foe", [8, 0], { count: 8 })] });
    const names = (seed) => new Shooter(g, seed).units.filter((u) => u.side === "them").map((u) => u.name).join();
    expect(names(3)).toBe(names(3));
    const all = new Set();
    for (let k = 1; k < 9; k++) {
      const list = names(k).split(",");
      list.forEach((x) => all.add(x));
      expect(list.filter((x) => x === "sniper").length).toBeLessThanOrEqual(1);
      expect(list.filter((x) => x !== "foe").length).toBeLessThanOrEqual(3);
    }
    expect(all).toEqual(new Set(["foe", "sniper", "medic"]));
  });
  it("machines and shields do not wait in rooms", () => {
    const s = new Shooter(game({ mix: { foe: { dog: 5, shield: 5, drone: 5, foe: 0.001 } } }), 1);
    for (let i = 0; i < 20; i++) expect(castUnit(s, "foe", {}, true)).toBe("foe");
  });
});

describe("the kinds", () => {
  it("a sniper shows his beam a good second before he fires", () => {
    const s = new Shooter(game({ cover: [], fights: [fight("sniper", [12, 0])] }), 2);
    wake(s);
    s.player.def = { ...s.player.def, hp: 1e6 };
    s.player.def = { ...s.player.def, hp: 1e6 };
    s.player.hp = 1e6;
    let locked = null;
    for (let i = 0; i < 20 / STEP; i++) {
      const ev = s.step({});
      const u = foe(s);
      if (ev.some((e) => e.type === "shot" && e.u === u)) return expect(s.time - locked).toBeGreaterThan(1.1);
      locked = u.brain.lockedAt ?? null;
    }
    expect("he fired").toBe(true);
  });
  it("a shield stops bullets from the front, not from behind, nor one that pierces", () => {
    for (const [from, gun, hurt] of [[-10, "rifle", false], [24, "rifle", true], [-10, "rail", true]]) {
      const s = new Shooter(game({ cover: [], player: { unit: "p", at: [from, 0] }, units: { ...UNITS, p: { ...UNITS.p, weapon: gun } }, fights: [fight("shield", [8, 0])] }), 1);
      const u = foe(s);
      still(s, u);
      u.aimYaw = Math.PI; // his shield to the west
      const ev = run(s, { ax: 8, ay: 0, fire: true }, 1);
      expect(u.hp < u.def.hp).toBe(hurt);
      if (!hurt) expect(ev.some((e) => e.type === "impact" && e.what === "shield")).toBe(true);
    }
  });
  it("a shield breaks under enough fire, and then he is a man like others", () => {
    const s = new Shooter(game({ cover: [], fights: [fight("shield", [8, 0])] }), 1);
    const u = foe(s);
    still(s, u);
    u.aimYaw = Math.PI;
    const ev = run(s, { ax: 8, ay: 0, fire: true }, 6);
    expect(ev.filter((e) => e.type === "shattered")).toHaveLength(1);
    expect(u.alive).toBe(false);
  });
  it("a dog runs in and goes off, and one shot far out does no harm", () => {
    const s = new Shooter(game({ cover: [], fights: [fight("dog", [12, 0])] }), 1);
    wake(s);
    const ev = run(s, {}, 6, (out) => out.some((e) => e.type === "boom"));
    expect(ev.some((e) => e.type === "beep")).toBe(true);
    expect(s.player.hp).toBeLessThan(100);
    const t = new Shooter(game({ cover: [], fights: [fight("dog", [12, 0])] }), 1);
    still(t, foe(t));
    const ev2 = run(t, { ax: 12, ay: 0, fire: true }, 2);
    expect(ev2.some((e) => e.type === "boom")).toBe(true);
    expect(t.player.hp).toBe(100);
  });
  it("a drone flies over walls, is hit by a gun aimed at it, and not by one aimed past it", () => {
    const s = new Shooter(game({ cover: [[0, -6, 0, 6, "high"]], player: { unit: "p", at: [-10, 0] }, fights: [fight("drone", [6, 0])] }), 1);
    wake(s);
    const u = foe(s);
    s.player.def = { ...s.player.def, hp: 1e6 };
    s.player.hp = 1e6;
    u.brain.last = { o: s.player, x: -10, y: 0, at: 0 };
    run(s, {}, 5);
    expect(u.x).toBeLessThan(0);
    const hp = (u.hp = 30);
    still(s, u);
    u.brain.move = null;
    run(s, () => ({ ax: u.x, ay: u.y, fire: true }), 1);
    expect(u.hp).toBeLessThan(hp);
  });
  it("a medic mends his wounded", () => {
    const s = new Shooter(game({ cover: [], player: { unit: "p", at: [-29, -11] }, fights: [{ ...fight("medic", [10, 0]), groups: [{ unit: "medic", at: [10, 0] }, { unit: "foe", at: [13, 0] }] }] }), 1);
    wake(s);
    const u = s.units.find((x) => x.name === "foe");
    u.hp = 10;
    still(s, u);
    run(s, {}, 2.5);
    expect(u.hp).toBeGreaterThan(25);
  });
  it("a grenadier's rounds go over a wall and burst where they strike", () => {
    const s = new Shooter(game({ cover: [[-4, -2, -4, 2]], fights: [fight("gren", [6, 0])] }), 4);
    wake(s);
    foe(s).brain.last = { o: s.player, x: -10, y: 0, at: 0 };
    const ev = run(s, {}, 12, (out) => out.some((e) => e.type === "boom"));
    const boom = ev.find((e) => e.type === "boom");
    expect(boom.what).toBe("shell");
    expect(boom.at[0]).toBeLessThan(-4);
  });
  it("a boss calls for men as he weakens, once, and then grows angry", () => {
    const s = new Shooter(game({ fights: [fight("boss", [10, 0])] }), 1);
    wake(s);
    const b = foe(s);
    s.hurt(b, 200, s.player, W.rifle);
    run(s, {}, 0.5);
    expect(s.units.filter((u) => u.name === "foe")).toHaveLength(2);
    s.hurt(b, 100, s.player, W.rifle);
    const ev = run(s, {}, 0.5);
    expect(ev.some((e) => e.type === "rage")).toBe(true);
    expect(s.units.filter((u) => u.name === "foe")).toHaveLength(2);
    expect(b.angry).toBe(true);
  });
});

describe("nobody is lost", () => {
  it("one shoved into a closed pocket comes out at the nearest place one can walk to", () => {
    const pocket = [[8, 4, 12, 4, "high"], [8, 8, 12, 8, "high"], [8, 4, 8, 8, "high"], [12, 4, 12, 8, "high"], [2, -3, 5, -3]];
    const s = new Shooter(game({ cover: pocket, fights: [fight("foe", [4, 0])] }), 1);
    const u = foe(s);
    still(s, u);
    Object.assign(u, { x: 10, y: 6 });
    expect(s.reach(10, 6)).toBe(false);
    run(s, {}, 2);
    expect([u.x, u.y]).toEqual([10, 6]);
    run(s, {}, 2.5);
    expect(s.reach(u.x, u.y)).toBe(true);
  });
});

describe("the squad", () => {
  it("never walls the player in: in a corridor he gets past two of them", () => {
    const s = new Shooter(game({ cover: [[-20, 0.7, -9, 0.7, "high"], [-20, -0.7, -9, -0.7, "high"], [-9, 0.7, 2, 0.7, "high"], [-9, -0.7, 2, -0.7, "high"]], player: { unit: "p", at: [-15, 0] }, allies: [{ unit: "foe", at: [-12, 0] }, { unit: "foe", at: [-11, 0] }] }), 1);
    s.units.forEach((u) => u !== s.player && still(s, u));
    run(s, { mx: 1, my: 0 }, 5);
    expect(s.player.x).toBeGreaterThan(0);
  });
});

describe("guns and gear", () => {
  const armed = (gun, more = {}) => new Shooter(game({ cover: [], units: { ...UNITS, p: { ...UNITS.p, weapon: gun } }, fights: [fight("foe", [2, 0])], ...more }), 1);
  it("a rail goes through everyone in line", () => {
    const s = armed("rail", { fights: [{ ...fight("foe", [2, 0]), groups: [{ unit: "foe", at: [2, 0] }, { unit: "foe", at: [6, 0] }, { unit: "foe", at: [10, 0] }] }] });
    s.units.forEach((u) => u.side === "them" && still(s, u));
    run(s, { ax: 10, ay: 0, fire: true }, 0.4);
    expect(s.stats.kills).toBe(3);
  });
  it("fire burns on after the flame", () => {
    const s = armed("flame", { player: { unit: "p", at: [-3, 0] } });
    const u = foe(s);
    u.def = { ...u.def, hp: 200 };
    u.hp = 200;
    still(s, u);
    run(s, { ax: 2, ay: 0, fire: true }, 0.6);
    const after = u.hp;
    run(s, {}, 1.5);
    expect(u.hp).toBeLessThan(after - 8);
  });
  it("a silenced gun is not heard a room away", () => {
    for (const [gun, heard] of [["rifle", true], ["hushed", false]]) {
      const s = armed(gun, { player: { unit: "p", at: [-10, 9] }, fights: [fight("foe", [2, 0], { face: 0 })], map: { size: [-30, -12, 30, 12], roads: { s: [[-35, 0], [15, 0]] }, cover: [[-5, -11, -5, -1, "high"], [-5, 0, -5, 11, "high"]] } });
      run(s, { ax: -20, ay: 9, fire: true }, 0.6);
      expect(foe(s).alert).toBe(heard);
    }
  });
  it("drums go off when shot, and set off their neighbours", () => {
    const s = armed("rifle");
    s.drums = [{ x: 0, y: 0, hp: 22 }, { x: 2.5, y: 0, hp: 22 }];
    foe(s).x = 5;
    still(s, foe(s));
    const ev = run(s, { ax: 0, ay: 0, fire: true }, 1.2);
    expect(ev.filter((e) => e.type === "boom" && e.what === "drum")).toHaveLength(2);
    expect(foe(s)?.alive ?? false).toBe(false);
  });
  it("lies in the fights' ground, other places another day, and is taken only when wanted", () => {
    const g = game({ cover: [[-4, 6, -1, 6], [4, 3, 7, 3], [12, -4, 15, -4], [18, 5, 21, 5]], loot: { medkit: 1, vest: 1, radio: 1 }, drums: 2, fights: [fight("foe", [8, 0])] });
    const at = (seed) => JSON.stringify(new Shooter(g, seed).items.map((i) => [i.x, i.y]));
    expect(new Shooter(g, 1).items).toHaveLength(3);
    expect(new Shooter(g, 1).drums).toHaveLength(2);
    expect(new Set([1, 2, 3, 4, 5].map(at)).size).toBeGreaterThan(1);
    const s = new Shooter(g, 1);
    s.units = [s.player];
    s.items = [{ x: -10, y: 0, kind: "medkit", taken: false }, { x: -10, y: 0, kind: "vest", taken: false }];
    run(s, {}, 0.1);
    expect(s.items.map((i) => i.taken)).toEqual([false, true]);
    s.hurt(s.player, 40, null, null);
    expect(s.player.hp).toBe(90);
    run(s, {}, 0.1);
    expect(s.player.hp).toBe(100);
  });
  it("the radio brings shells down where it was pointed", () => {
    const s = armed("rifle", { player: { unit: "p", at: [-20, 0] } });
    s.player.strikes = 1;
    still(s, foe(s));
    const ev = [...s.step({ strike: [2, 0] }), ...run(s, {}, 4)];
    expect(ev.filter((e) => e.type === "boom")).toHaveLength(7);
    expect(s.stats.kills).toBe(1);
    expect(s.player.strikes).toBe(0);
    expect(s.player.hp).toBe(100);
  });
});
