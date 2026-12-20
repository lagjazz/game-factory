// Street Fighter's combo tools on top of chains and target combos: EX (OD) specials, the rush cancel (SF6's Drive
// Rush) and counter / punish counter hitstun.
import { describe, expect, it } from "vitest";
import { COUNTER_STUN, EX, JUMP_IN, PUNISH_STUN, RUSH, THEN_AFTER, exOf } from "../brawler/combo.js";
import { InputLog, ordered, wanted } from "../brawler/inputs.js";
import { TIERS } from "../brawler/rules.js";
import { MOVES, STICK, duel, idle, motion, press, run } from "./brawler_fixture.js";

/** A motion whose last frame presses both buttons. */
const chord = (digits, a, b) => motion(digits, a).map((c, i, all) => (i === all.length - 1 ? { ...c, pressed: [a, b] } : c));
const feed = (sim, frames) => run(sim, frames.length, (i) => frames[i]);
const stick = (d) => ({ sx: STICK[d][0], sy: STICK[d][1] });

describe("EX specials", () => {
  it("the EX version is the move with its ex changes laid over it; the projectile merges and drops by_button", () => {
    const ex = exOf({ ...MOVES.palm, projectile: { ...MOVES.palm.projectile, by_button: { HP: { look: "crimson" } } } });
    expect(ex.damage).toBe(100);
    expect(ex.projectile).toMatchObject({ look: "ember", speed: 14, damage: 100, range: 14, size: 0.38 });
    expect(ex.projectile.by_button).toBeUndefined();
    expect(ex.isEx).toBe(true);
    expect(exOf(MOVES.jab)).toBeNull();
  });

  it("both punches with the motion ask for the EX version, if there is meter for it", () => {
    const list = ordered(MOVES);
    const log = new InputLog();
    [2, 3, 6].forEach((d, i) => log.push(i, d, i === 2 ? ["LP", "HP"] : []));
    expect(wanted(log, list, { meter: EX.cost })).toMatchObject({ key: "palm", ex: true });
    expect(wanted(log, list, { meter: EX.cost - 1 })).toMatchObject({ key: "palm", ex: false });
    const one = new InputLog();
    [2, 3, 6].forEach((d, i) => one.push(i, d, i === 2 ? ["HP"] : []));
    expect(wanted(one, list, { meter: 300 })).toMatchObject({ key: "palm", ex: false });
  });

  it("a motion drawn the way the fighter faces wins over one only found turned (214 then 623 is the uppercut)", () => {
    const log = new InputLog();
    [2, 1, 4, 5, 6, 2, 3].forEach((d, i) => log.push(i, d, i === 6 ? ["LP"] : []));
    expect(wanted(log, ordered(MOVES), { meter: 0 })?.key).toBe("rise");
  });

  it("an EX fireball costs half a bar and flies faster, harder and in its own colour", () => {
    const { sim, p, d } = duel(4);
    p.meter = 100;
    const ev = feed(sim, chord("236", "LP", "HP"));
    expect(ev.some((e) => e.type === "ex" && e.f === p)).toBe(true);
    expect(p.meter).toBe(100 - EX.cost);
    const later = run(sim, 80);
    expect(later.find((e) => e.type === "shot").look).toBe("ember");
    const hit = later.find((e) => e.type === "hit" && e.o === d);
    expect(hit.damage).toBe(100);
  });

  it("without the meter both punches throw the plain fireball and spend nothing", () => {
    const { sim, p } = duel(4);
    p.meter = 20;
    const ev = feed(sim, chord("236", "LP", "HP"));
    expect(ev.some((e) => e.type === "ex")).toBe(false);
    expect(p.meter).toBe(20);
    expect(run(sim, 40).find((e) => e.type === "shot").look).toBe("tide");
  });

  it("the second button a frame or two late still makes it EX (fighting-game chord leniency)", () => {
    const { sim, p } = duel(4);
    p.meter = 100;
    const ev = feed(sim, [...motion("236", "LP"), idle, { pressed: ["HP"] }]);
    expect(ev.some((e) => e.type === "ex")).toBe(true);
    expect(p.move.isEx).toBe(true);
    expect(p.meter).toBe(100 - EX.cost);
  });

  it("an EX uppercut is invincible longer and hits harder", () => {
    const { sim, p } = duel(0.9);
    p.meter = 300;
    feed(sim, chord("623", "LP", "HP"));
    expect(p.moveKey).toBe("rise");
    expect(p.move.invuln).toEqual([0, 0.5]);
    expect(p.move.damage).toBe(150);
  });
});

describe("rush cancel (66 after a blow lands)", () => {
  /** Jab the dummy, then tap forward twice the moment it lands. */
  function jabThenRush(gap, meter) {
    const { sim, p, d } = duel(gap);
    Object.assign(d, { hp: 1e6, hpMax: 1e6 });
    p.meter = meter;
    const ev = [];
    for (let i = 0; i < 40 && !ev.some((e) => e.type === "hit" || e.type === "swing"); i++) ev.push(...run(sim, 1, i === 0 ? press("LP") : idle));
    run(sim, 6); // the hitstop
    const before = p.meter;
    const rush = feed(sim, [stick(6), idle, stick(6)]);
    return { sim, p, d, ev, rush, before };
  }

  it("a landed normal cancels into a forward rush for half a bar", () => {
    const { p, rush, before } = jabThenRush(0.95, 100);
    expect(rush.some((e) => e.type === "rush" && e.f === p)).toBe(true);
    expect(p.state).toBe("dash");
    expect(p.rush).toBe(true);
    expect(p.meter).toBe(before - RUSH.cost);
  });

  it("the normal thrown out of the rush keeps the foe in hitstun longer, so it combos", () => {
    const { sim, p, d } = jabThenRush(0.95, 100);
    let hit = null;
    for (let i = 0; i < 60 && !hit; i++) {
      sim.step(i === 0 ? press("HP") : idle);
      hit = sim.drain().find((e) => e.type === "hit" && e.att === p) ?? null;
    }
    expect(hit?.key).toBe("hook");
    expect(hit.rushed).toBe(true);
    expect(hit.combo).toBe(2);
    expect(d.stunFrames).toBe(TIERS.medium.stun + RUSH.stun);
  });

  it("the double tap may come during the blow's hitstop, as a player taps on contact", () => {
    const { sim, p } = duel(0.95);
    p.meter = 100;
    let ev = [];
    for (let i = 0; i < 40 && !ev.some((e) => e.type === "hit"); i++) ev = run(sim, 1, i === 0 ? press("LP") : idle);
    expect(p.hitstop).toBeGreaterThan(3);
    const all = feed(sim, [stick(6), idle, stick(6), idle, idle, idle, idle, idle, idle]);
    expect(all.filter((e) => e.type === "rush").length).toBe(1);
  });

  it("one double tap is one dash: holding forward after it does not dash again", () => {
    const { sim, p } = duel(5);
    const ev = feed(sim, [stick(6), idle, ...Array(40).fill(stick(6))]);
    expect(ev.filter((e) => e.type === "dash" && e.f === p).length).toBe(1);
  });

  it("a whiffed blow cannot rush, nor one without half a bar", () => {
    expect(jabThenRush(3, 100).rush.some((e) => e.type === "rush")).toBe(false);
    const poor = jabThenRush(0.95, 0); // the jab itself gains a little, not half a bar
    expect(poor.rush.some((e) => e.type === "rush")).toBe(false);
    expect(poor.p.meter).toBe(poor.before);
  });
});

describe("counter hits", () => {
  it("a blow into a foe's start-up stuns longer (counter), into its recovery longer still (punish counter)", () => {
    const { sim, p, d } = duel(0.95);
    sim.startMove(d, "hook", d.moves.hook);
    d.t = 0.05;
    sim.hit(p, d, MOVES.jab, [d.x, d.y, 1], 0);
    expect(d.stunFrames).toBe(TIERS.light.stun + COUNTER_STUN);
    const two = duel(0.95);
    two.sim.startMove(two.d, "hook", two.d.moves.hook);
    two.d.t = two.d.row.hits.at(-1).window[1] + 0.05;
    two.d.mt = 30;
    two.sim.hit(two.p, two.d, MOVES.jab, [two.d.x, two.d.y, 1], 0);
    expect(two.d.stunFrames).toBe(TIERS.light.stun + PUNISH_STUN);
  });
});

describe("jump-ins and super follow-ups", () => {
  it("a jumping blow on a standing foe stuns longer, and the normal right after landing snaps out", () => {
    const { sim, p, d } = duel(0.95);
    Object.assign(p, { state: "jump", z: 0.8, vz: -2, onGround: false });
    sim.startMove(p, "jump_kick", MOVES.jump_kick);
    sim.hit(p, d, MOVES.jump_kick, [d.x, d.y, 1.2], 0);
    expect(d.stunFrames).toBe(TIERS.medium.stun + JUMP_IN.stun);
    Object.assign(p, { state: "idle", air: false, z: 0, onGround: true });
    sim.startMove(p, "hook", MOVES.hook);
    expect(p.linked).toBe(true);
    sim.frame += JUMP_IN.link + 1;
    Object.assign(p, { state: "idle" });
    sim.startMove(p, "hook", MOVES.hook);
    expect(p.linked).toBe(false);
  });

  it("a super's follow-up comes as soon as its last blow is out, so the finisher stays in the combo", () => {
    const { sim, p, d } = duel(0.9);
    Object.assign(d, { hp: 1e6, hpMax: 1e6 });
    p.meter = 300;
    sim.startMove(p, "rush", MOVES.rush);
    let follow = null;
    const hits = [];
    for (let i = 0; i < 200 && !follow; i++) {
      sim.step(idle);
      for (const e of sim.drain()) {
        if (e.type === "hit" && e.att === p) hits.push(e);
        if (e.type === "startup" && e.key === "finish") follow = { t: p.mt, last: hits.at(-1) };
      }
    }
    expect(follow).not.toBeNull();
    expect(p.moveKey).toBe("finish");
    const fin = run(sim, 60).find((e) => e.type === "hit" && e.key === "finish");
    expect(fin.combo).toBe(hits.length + 1);
  });

  it("a foe's super holds the hero for its finisher too, so a boss's super finisher is guaranteed (user, 2026-12)", () => {
    const { sim, p, d } = duel(0.9);
    d.moves = { ...d.moves, rush: MOVES.rush, finish: MOVES.finish };
    sim.hit(d, p, MOVES.rush, [p.x, p.y, 1], 0);
    expect(p.stunFrames).toBeGreaterThan(TIERS.heavy.stun);
    const shot = duel(0.9);
    shot.d.moves = d.moves;
    shot.sim.hit(shot.d, shot.p, MOVES.rush, [shot.p.x, shot.p.y, 1], 0, true);
    expect(shot.p.stunFrames).toBe(TIERS.heavy.stun);
    sim.hit(p, d, MOVES.rush, [d.x, d.y, 1], 0);
    expect(d.stunFrames).toBeGreaterThan(TIERS.heavy.stun);
  });
});
