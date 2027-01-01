import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { bot, Fight, STEP } from "../arpg/src/play/fight.js";
import { worldOf } from "../arpg/src/play/place.js";
import { AREAS, castOf, CASTS, FOES, GIFTS, HERO, SHARDS, SPELL_TEXT, SPELLS, TRIAL } from "../arpg/src/play/rules.js";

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
  arpg_ghoul: { name: "arpg_ghoul", height: 1.9, clips: { idle: plain(2, true), run: plain(0.84, true), dodge: plain(1), hurt: plain(0.88), death: plain(2.2), attack1: cut(1.04, [0.25, 0.4], 1.6), attack2: cut(1.72, [0.14, 1.03], 1.6), leap: cut(1.4, [0.59, 0.92], 1.7) } },
  arpg_wolf: { name: "arpg_wolf", height: 2.2, clips: { idle: plain(2, true), run: plain(0.84, true), hurt: plain(1), death: plain(3.6), roar: plain(2.7), attack1: cut(1.04, [0.44, 0.6], 2.2), attack2: cut(1.72, [0.41, 1.24], 2.2), leap: cut(1.56, [0.78, 1.12], 2.3) } },
  arpg_spider: { name: "arpg_spider", height: 3, clips: { idle: plain(2.7, true), run: plain(1, true), hurt: plain(0.9), death: plain(3.4), roar: plain(4), rise: plain(4), cast: plain(3.7), attack1: cut(3, [0.3, 0.6], 3.3), attack2: cut(2.2, [0.67, 0.94], 3.6), attack3: cut(2.7, [0.87, 1.15], 3.5) } },
  ...Object.fromEntries([["gargoyle", 2.35], ["toad", 1.9], ["drake", 2.35]].map(([n, height]) => [`arpg_${n}`, { name: `arpg_${n}`, height, clips: { idle: plain(2, true), run: plain(0.7, true), dodge: plain(1.2), hurt: plain(0.73), death: plain(2.6), attack1: cut(1.63, [0.77, 1.13], 2.24), attack2: cut(1.63, [0.8, 1.03], 2.5), leap: cut(1.9, [0.9, 1.3], 2.38) } }])),
  ...Object.fromEntries([["orc", 2.1, 1.9], ["scale", 2.1, 2.1], ["priest", 2, 2.3], ["guard", 2.6, 2.4], ["tyrant", 3.7, 3.5], ["ringer", 3.3, 3.8], ["minotaur", 2.75, 2.9], ["goldking", 3.2, 3.6], ["treant", 3.2, 3.2], ["mushroom", 1.9, 1.9], ["frostgiant", 3.1, 3.3], ["salamander", 2.3, 2.5], ["bishop", 2.1, 2.1], ["pilgrim", 1.95, 2.2]].map(([n, height, reach]) => [`arpg_${n}`, { name: `arpg_${n}`, height, clips: { idle: plain(2, true), run: plain(0.9, true), dodge: plain(1.2), hurt: plain(0.8), death: plain(2.6), cast: plain(4.4), roar: plain(2.6), attack1: cut(1.8, [0.8, 1.1], reach), attack2: cut(1.8, [0.8, 1.1], reach), attack3: cut(1.8, [0.8, 1.1], reach) } }])),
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
test("eight areas lead on: each has a scene, a cast, and seven of them a new magic", () => {
  expect(AREAS).toHaveLength(8);
  const found = AREAS.map((a) => a.shard).filter(Boolean);
  expect(new Set(found).size).toBe(7);
  expect(found).toEqual(Object.keys(SHARDS));
  for (const k of found) { expect(SPELLS[k]).toBeTruthy(); expect(SPELL_TEXT[k]).toBeTruthy(); }
  for (const a of AREAS) { expect(scene(a.scene).people.length).toBeGreaterThan(0); for (const k of castOf(a)) expect(FOES[k], k).toBeTruthy(); }
  expect(castOf(AREAS[2])).toContain("ghoul");
});
test("the last wave won gives the area's magic, and it comes along", () => {
  const sim = make(0, 4);
  sim.wave = AREAS[0].waves.length - 1; sim.phase = "fight"; sim.foesLeft = 0; sim.coming = [];
  run(sim, 4);
  expect(sim.result).toBe("win");
  expect(sim.learned).toBe("chain");
  expect(make(1, 1, sim.carry()).known).toContain("chain");
});
test("every spell of a master can hurt one who stands still, and never at once", () => {
  for (const [who, f0] of Object.entries(FOES).filter(([, f]) => f.boss)) for (const spell of new Set(f0.far.filter((s) => s !== "leap"))) {
    const { sim, p, f } = duel(who, 5);
    f.yaw = Math.PI;
    sim.mind = () => ({});
    sim.most = p.hp = 5000;
    sim.send(f, spell);
    let first = null;
    for (let t = 0; t < 7; t += STEP) if (sim.step({}).some((e) => e.type === "hit" && e.e === p)) first ??= t;
    if (spell !== "souls") expect(first, `${who} ${spell}`).not.toBeNull();       // the ring of souls has gaps to stand in
    if (first !== null) expect(first, `${who} ${spell}`).toBeGreaterThan(0.9);
  }
});
test("a master calls for help twice, and his fall ends it all", () => {
  const { sim, f } = duel("goldking", 6);
  Object.assign(sim, { phase: "fight", foesLeft: 1 });
  f.hp = f.def.hp * 0.6; f.wait = 0;
  const seen = run(sim, 4);
  expect(seen.filter((e) => e.type === "roar")).toHaveLength(1);
  expect(sim.alive("enemy").length + sim.coming.length + sim.fighters.filter((e) => e.state === "rise").length).toBeGreaterThan(2);
});
test("melt burns the hero and whoever is knocked into it, not those who walk by", () => {
  const { sim, p, f } = duel("skeleton", 3);
  sim.mind = () => ({});
  sim.hot = () => true;
  run(sim, 1);
  expect(p.hp).toBeLessThan(HERO.hp);
  expect(f.hp).toBe(f.def.hp);
  f.state = "hurt"; f.clip = "hurt"; f.t = 0;
  run(sim, 0.6);
  expect(f.hp).toBeLessThan(f.def.hp);
});
test("time standing still holds a master's spells too", () => {
  const { sim, f } = duel("ringer", 6);
  sim.hazards.push({ kind: "star", team: "enemy", by: f, x: 0, y: 0, t: 0, at: 1.35, big: 0.45 });
  sim.still = 1;
  run(sim, 0.9);
  expect(sim.hazards[0].t).toBe(0);
});
test("every foe stands somewhere on the way, and from the second area on each has a face of its own", () => {
  const met = AREAS.map((a) => new Set(castOf(a))), all = new Set(met.flatMap((m) => [...m]));
  for (const k of Object.keys(FOES)) expect(all.has(k), k).toBe(true);
  met.forEach((m, i) => i && expect([...m].some((k) => !met.some((o, j) => j !== i && o.has(k))), AREAS[i].name).toBe(true));
});
test("a mushroom leaves slime where it falls, a salamander a fire that bursts later", () => {
  const fall = (type) => { const { sim, p, f } = duel(type, 1.5); p.hp = sim.most = 5000; sim.harm(f, { damage: 9999, angle: 0, by: p }); return { sim, p, f }; };
  const slime = fall("mushroom");
  expect(slime.sim.hazards.filter((z) => z.kind === "pool" && z.team === "enemy").length).toBeGreaterThan(0);
  const { sim, p, f } = fall("salamander"), z = sim.hazards.find((h) => h.kind === "ember");
  expect(Math.hypot(z.x - f.x, z.y - f.y)).toBeLessThan(0.5);
  Object.assign(p, { x: f.x + 0.8, y: f.y });
  let first = null;
  for (let t = 0; t < 3; t += STEP) if (sim.step({}).some((e) => e.type === "hit" && e.e === p)) first ??= t;
  expect(first).toBeGreaterThan(0.9);                       // time enough to walk away
});
test("the trial area only shows foes that exist, and can be won", () => {
  for (const k of castOf(TRIAL)) expect(FOES[k], k).toBeTruthy();
  const s = scene(TRIAL.scene), won = [1, 2, 3, 4, 5].filter((seed) => {
    const sim = new Fight(TRIAL, CHARS, worldOf(s), [s.people[0].at[0], -s.people[0].at[1]], seed);
    while (!sim.result && sim.time < 300) { sim.step(bot(sim, 0.7)); if (sim.phase === "gift") sim.take(sim.offers[0]); }
    return sim.result === "win";
  });
  expect(won.length).toBeGreaterThanOrEqual(3);
}, 60000);
