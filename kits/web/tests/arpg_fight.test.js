import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { bot, Fight, STEP } from "../arpg/src/play/fight.js";
import { worldOf } from "../arpg/src/play/place.js";
import { AREAS, CASTS, FOES, GIFTS, HERO, SPELLS } from "../arpg/src/play/rules.js";

// the clips' numbers as baked (chars/*.json with gf web-char); blades are a straight cut from right to left, long as measured
const cut = (duration, window, reach) => ({ duration, rate: 1, window, reach, fps: 30, ...blade(duration, window, reach) });
function blade(duration, [a, b], reach) {
  const base = [], tip = [];
  for (let i = 0; i <= duration * 30; i++) { const k = Math.min(1, Math.max(0, (i / 30 - a) / (b - a))), w = 1.2 - 2.4 * k; base.push([0.3 * Math.cos(w), 0.3 * Math.sin(w), 1.1]); tip.push([reach * Math.cos(w), reach * Math.sin(w), 1.1]); }
  return { base, tip };
}
const plain = (duration, loop) => ({ duration, rate: 1, loop });
const CHARS = {
  arpg_knight: { name: "arpg_knight", height: 1.85, clips: { idle: plain(1.5, true), run: plain(0.73, true), dodge: plain(1.13), hurt: plain(0.69), hurt_l: plain(0.69), hurt_r: plain(0.69), hurt_back: plain(0.69), death: plain(2.2), cast: plain(3), attack1: cut(0.91, [0.22, 0.47], 1.85), attack2: cut(1.07, [0.29, 0.62], 1.8), attack3: cut(0.93, [0.37, 0.5], 1.7), heavy: cut(0.92, [0.22, 0.47], 1.88), spin: cut(0.95, [0.36, 0.51], 1.75) } },
  arpg_skeleton: { name: "arpg_skeleton", height: 1.8, clips: { idle: plain(6, true), run: plain(1, true), dodge: plain(1.2), hurt: plain(0.69), death: plain(2.9), cast: plain(4.36), rise: plain(4.2), attack1: cut(1.57, [0.7, 1.07], 1.52), attack2: cut(1.43, [0.73, 0.93], 1.58) } },
  arpg_brute: { name: "arpg_brute", height: 2.3, clips: { idle: plain(6, true), run: plain(1, true), dodge: plain(1.3), hurt: plain(0.73), death: plain(3.5), attack1: cut(1.7, [0.82, 1.04], 1.98), attack2: cut(1.8, [0.77, 1.1], 1.95) } },
  arpg_demon: { name: "arpg_demon", height: 3.1, clips: { idle: plain(2, true), run: plain(1.3, true), dodge: plain(1.3), hurt: plain(1.27), death: plain(2.4), cast: plain(4.8), roar: plain(2.6), attack1: cut(1.96, [0.86, 1.1], 3.42), attack2: cut(1.96, [0.9, 1.18], 3.58) } },
};
const scene = (n) => JSON.parse(readFileSync(new URL(`../arpg/public/scenes/${n}.json`, import.meta.url), "utf8")).scene;
const make = (i = 0, seed = 1, carry = {}) => { const s = scene(AREAS[i].scene); return new Fight(AREAS[i], CHARS, worldOf(s), [s.people[0].at[0], -s.people[0].at[1]], seed, carry); };
const run = (sim, seconds, input = () => ({})) => { const seen = []; for (let t = 0; t < seconds; t += STEP) seen.push(...sim.step(input(sim))); return seen; };
/** A field with one foe standing d metres in front of the hero. */
function duel(type, d = 1.5) {
  const sim = make();
  sim.phase = "test";
  const p = sim.player, f = sim.arrive(type);
  Object.assign(p, { x: 0, y: 0, yaw: 0 });
  sim.world.circles = [];
  Object.assign(f, { x: d, y: 0, state: "idle", clip: "idle", t: 0, wait: 99, cooldown: 99 });
  return { sim, p, f };
}

test("the sword hits what it passes, gives mana, and kills in a few blows", () => {
  const { sim, p, f } = duel("skeleton");
  p.mana = 0;
  const seen = run(sim, 0.7, (s) => ({ attack: s.time < 0.05 }));
  expect(seen.filter((e) => e.type === "hit" && e.e === f)).toHaveLength(1);
  expect(p.mana).toBeGreaterThan(7);
  let blows = 1;
  for (; blows < 12 && f.hp > 0; blows++) { Object.assign(f, { x: p.x + 1.4, y: p.y }); run(sim, 0.75, (() => { let once = true; return () => ({ attack: once && !(once = false) }); })()); }
  expect(blows).toBeGreaterThan(2);
  expect(blows).toBeLessThan(6);
});
test("a roll goes through a blow, standing still does not", () => {
  for (const [roll, hurt] of [[false, 1], [true, 0]]) {
    const { sim, f } = duel("skeleton", 1.3);
    sim.attack(f, f.def.attacks[0]);
    const seen = run(sim, 1.3, () => ({ dodge: roll && Math.abs(f.t - 0.68) < 0.01, my: roll ? 1 : 0 }));
    expect(seen.filter((e) => e.type === "hit" && e.e === sim.player).length).toBe(hurt);
  }
});
test("each spell costs mana, waits, and does its own thing", () => {
  const once = (k) => { let fresh = true; return () => (fresh ? ((fresh = false), { [k]: true }) : {}); };
  for (const k of ["fire", "frost", "venom", "chain", "spikes", "blades", "hole", "phoenix", "star"]) {
    const { sim, p, f } = duel("brute", 4), hp = f.hp;
    f.def.hp = f.hp = 900;
    sim.slots = [k];
    const seen = run(sim, k === "hole" ? 4 : 3, once("s1"));
    expect(seen.some((e) => e.type === "release" && e.spell === k)).toBe(true);
    expect(f.hp, k).toBeLessThan(900);
    expect(p.waits[k]).toBeLessThan(SPELLS[k].wait);
    if (k === "frost") expect(f.slow).toBeGreaterThan(0.3);
    if (k === "venom") expect(f.hp).toBeLessThan(900 - 12 - 8);
  }
  const { sim, p, f } = duel("skeleton", 1.8);
  p.mana = 5;
  expect(run(sim, 0.5, once("s4")).some((e) => e.type === "deny")).toBe(true);
  p.mana = 100;
  run(sim, 0.9, once("s4"));
  expect(f.hp).toBeLessThan(f.def.hp);
});
test("a bolt met by the sword flies back to who sent it", () => {
  const { sim, p, f } = duel("mage", 7);
  sim.soul(f);
  const seen = run(sim, 2.4, (s) => ({ attack: s.shots.some((q) => q.team === "enemy" && Math.hypot(q.x - p.x, q.y - p.y) < 3.1) }));
  expect(seen.some((e) => e.type === "parry")).toBe(true);
  expect(f.hp).toBeLessThan(f.def.hp);
  expect(p.hp).toBe(HERO.hp);
});
test("big ones do not flinch until they are broken", () => {
  const { sim, f } = duel("brute");
  sim.harm(f, { damage: 20, angle: 0, by: sim.player });
  expect(f.state).toBe("idle");
  sim.harm(f, { damage: 50, angle: 0, by: sim.player });
  expect(f.state).toBe("hurt");
});
test("the hammer's shock and the fire rain can be escaped, and are seen first", () => {
  const { sim, f } = duel("demon", 6);
  sim.rain(f);
  const at = sim.hazards.map((h) => h.at - h.t);
  expect(Math.min(...at)).toBeGreaterThan(1.1);
  const seen = run(sim, 0.9);
  expect(seen.filter((e) => e.type === "blast")).toHaveLength(0);
});
test("waves, gifts and the way on", () => {
  const sim = make(0, 3);
  let gifts = 0;
  for (let i = 0; i < 60 * 240 && !sim.result; i++) {
    sim.step({});
    if (sim.phase === "gift") { gifts += 1; expect(new Set(sim.offers).size).toBe(3); expect(sim.offers.every((g) => GIFTS[g])).toBe(true); sim.take(sim.offers[0]); }
    for (const e of sim.alive("enemy")) sim.harm(e, { damage: 999, angle: 0, by: sim.player });
    sim.player.hp = sim.most;
  }
  expect(sim.result).toBe("win");
  expect(gifts).toBe(AREAS[0].waves.length - 1);
  expect(sim.killed).toBe(AREAS[0].waves.flatMap((w) => Object.values(w)).reduce((a, b) => a + b));
  expect(make(1, 1, sim.carry()).killed).toBe(sim.killed);
});
test("never more attackers at once than the area allows, and nobody stands in a wall", () => {
  const sim = make(1, 5);
  let most = 0;
  for (let i = 0; i < 60 * 50; i++) {
    sim.step(bot(sim, 0.9));
    if (sim.phase === "gift") sim.take(sim.offers[1]);
    sim.player.hp = sim.most;
    most = Math.max(most, sim.alive("enemy").filter((e) => e.state === "attack").length);
    for (const f of sim.fighters) for (const [x, y, r] of sim.world.circles) expect(Math.hypot(f.x - x, f.y - y)).toBeGreaterThan(r * 0.5);
  }
  expect(most).toBeLessThanOrEqual(AREAS[1].attackers);
});
test("every casting clip is long enough, every foe has its numbers", () => {
  for (const [c, t] of Object.entries(CASTS)) { expect(t.begin).toBeLessThan(t.release); expect(t.end).toBeLessThanOrEqual(CHARS[c].clips.cast.duration); }
  for (const f of Object.values(FOES)) for (const m of f.attacks) expect(CHARS[f.char].clips[m.clip].window).toBeTruthy();
});
test("two elements on one body do more than each alone", () => {
  for (const [first, second, how] of [["frost", "chain", "shatter"], ["venom", "fire", "toxic"], ["frost", "phoenix", "steam"]]) {
    const { sim, f } = duel("brute", 3);
    f.hp = 900;
    if (first === "venom") sim.poison(f); else f.slow = 3;
    sim.events = [];
    sim.harm(f, { damage: 20, angle: 0, by: sim.player, kind: second });
    expect(sim.events.find((e) => e.type === "react")?.how).toBe(how);
    expect(900 - f.hp).toBeGreaterThan(28);
    expect(first === "venom" ? f.venom : f.slow).toBe(0);
  }
});
test("time stands still for foes and not for the hero", () => {
  const { sim, p, f } = duel("skeleton", 5);
  sim.still = 1;
  Object.assign(f, { state: "run", wait: 0 });
  const x = f.x;
  run(sim, 0.8, () => ({ my: 1 }));
  expect(f.x).toBe(x);
  expect(p.y).toBeGreaterThan(2);
  run(sim, 1, () => ({ my: 1 }));
  expect(f.x).not.toBe(x);
});
test("the great bell: filled by blows, rings three times, clears the air", () => {
  const { sim, p, f } = duel("brute", 5);
  f.hp = f.def.hp = 900;
  expect(run(sim, 0.2, () => ({ great: true })).some((e) => e.type === "deny")).toBe(true);
  sim.charge = 100;
  let one = true;
  const seen = run(sim, 5, () => ({ great: one && !(one = false) }));
  expect(seen.filter((e) => e.type === "toll")).toHaveLength(3);
  expect(900 - f.hp).toBeGreaterThan(120);
  expect(sim.charge).toBe(0);
  expect(p.hp).toBe(HERO.hp);
});
