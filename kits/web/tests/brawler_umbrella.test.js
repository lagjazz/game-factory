// The iron-umbrella boss (brawler/umbrella.js): an open umbrella takes every blow and fireball from the front, so the
// hero goes round it, throws him or batters the umbrella down; below half health signs fall where the hero stands.
import { describe, expect, it } from "vitest";
import { covers, falls, hazardFor, phaseOf, soak, tick, up } from "../brawler/umbrella.js";
import { duel, run } from "./brawler_fixture.js";

const SHIELD = { arc: 140, breaks: 3, rest: 90 };
const boss = (over = {}) => ({ id: 1, state: "idle", onGround: true, x: 0, y: 0, yaw: 0, hp: 1000, hpMax: 1000, def: { shield: SHIELD }, ...over });

describe("the umbrella", () => {
  it("is up while he stands, walks or guards; down while he attacks, reels or lies", () => {
    for (const state of ["idle", "walk", "run", "block", "blockstun"]) expect(up(boss({ state }))).toBe(true);
    for (const state of ["attack", "hitstun", "knockdown", "launched", "dizzy", "thrown", "ko"]) expect(up(boss({ state }))).toBe(false);
    expect(up(boss({ def: {} }))).toBe(false);
    expect(up(boss({ onGround: false }))).toBe(false);
    expect(up(boss({ shieldDown: 10 }))).toBe(false);
  });
  it("covers what comes from the front, not from behind", () => {
    expect(covers(boss(), { x: 2, y: 0.5 })).toBe(true);
    expect(covers(boss(), { x: 0.6, y: 1.5 })).toBe(true); // 68 degrees off: inside half of 140
    expect(covers(boss(), { x: -2, y: 0 })).toBe(false);
    expect(covers(boss(), { x: 0, y: -2 })).toBe(false); // 90 degrees: outside
  });
  it("is battered down after enough blows and comes back up", () => {
    const b = boss();
    expect(soak(b)).toBe(false);
    expect(soak(b)).toBe(false);
    expect(soak(b)).toBe(true);
    expect(up(b)).toBe(false);
    for (let i = 0; i < 90; i++) tick(b);
    expect(up(b)).toBe(true);
    expect(b.shieldHits).toBe(0);
  });
  it("forgets old blows: battering must be kept up", () => {
    const b = boss();
    soak(b);
    soak(b);
    for (let i = 0; i < 240; i++) tick(b);
    expect(soak(b)).toBe(false);
  });
});

describe("phases and falling signs", () => {
  const phases = [{ below: 0.5, hazard: { every: 120, warn: 50, r: 1.2, damage: 60 } }];
  it("a phase starts below its share of health", () => {
    expect(phaseOf(boss({ def: { phases } }))).toBe(0);
    expect(phaseOf(boss({ def: { phases }, hp: 500 }))).toBe(1);
    expect(phaseOf(boss({ hp: 100 }))).toBe(0);
  });
  it("a sign is called where the hero stands, warned before it falls", () => {
    const b = boss({ def: { phases }, hp: 400 });
    const h = hazardFor(b, { x: 3, y: 1 }, 1000, () => 0.5);
    expect(h).toMatchObject({ r: 1.2, damage: 60, fall: 1050, by: b });
    expect(Math.hypot(h.at[0] - 3, h.at[1] - 1)).toBeLessThan(1.3);
    b.lastHazard = 1000;
    expect(hazardFor(b, { x: 3, y: 1 }, 1100, () => 0.5)).toBe(null); // not again so soon
    expect(hazardFor(boss({ def: { phases } }), { x: 3, y: 1 }, 1000, () => 0.5)).toBe(null); // not in phase 0
  });
  it("a falling sign hurts whoever stands under it, the boss's men too", () => {
    const h = { at: [0, 0], r: 1.2, fall: 10 };
    const fs = [{ id: 1, x: 0.5, y: 0, state: "idle" }, { id: 2, x: 2, y: 0, state: "idle" }, { id: 3, x: 0, y: 0.3, state: "ko" }];
    expect(falls(h, fs).map((f) => f.id)).toEqual([1]);
  });
});

describe("in the sim", () => {
  const shielded = (over = {}) => {
    const { sim, p, d } = duel(0.9);
    d.def = { ...d.def, shield: SHIELD, ...over };
    return { sim, p, d };
  };
  it("the hero's jab on the open umbrella is stopped dead: no damage, a shield event", () => {
    const { sim, p, d } = shielded();
    const ev = run(sim, 30, (i) => (i === 0 ? { pressed: ["LP"] } : {}));
    expect(d.hp).toBe(d.hpMax);
    expect(ev.some((e) => e.type === "block" && e.o === d && e.shield)).toBe(true);
    void p;
  });
  it("from behind the blow lands; from the front the umbrella takes it", () => {
    const { sim, p, d } = shielded();
    const jab = sim.player.moves.jab;
    Object.assign(d, { yaw: Math.PI, state: "idle" }); // facing the hero, who stands at -x
    expect(sim.blocks(d, p, jab)).toBe("shield");
    d.yaw = 0; // turned away
    expect(sim.blocks(d, p, jab)).toBe(false);
  });
  it("a throw goes through the umbrella", () => {
    const { sim, d } = shielded();
    run(sim, 60, (i) => (i === 0 ? { pressed: ["LP", "LK"] } : {}));
    expect(d.hp).toBeLessThan(d.hpMax);
  });
  it("below half health signs start to fall near the hero and hurt him", () => {
    const { sim, p, d } = shielded({ phases: [{ below: 0.5, hazard: { every: 60, warn: 30, r: 1.5, damage: 60 } }] });
    d.hp = d.hpMax * 0.4;
    p.x = -3; // out of the boss's reach
    const ev = run(sim, 120);
    expect(ev.some((e) => e.type === "phase" && e.f === d && e.phase === 1)).toBe(true);
    const warn = ev.find((e) => e.type === "hazard_warn");
    expect(warn).toBeTruthy();
    expect(ev.some((e) => e.type === "hazard_fall" && e.frame === warn.fall)).toBe(true);
    expect(p.hp).toBeLessThan(p.hpMax);
  });
});

describe("the computer's hands", () => {
  it("facing an open umbrella up close, the bot reaches for a throw far more often", async () => {
    const { _test } = await import("../brawler/ai.js");
    const count = (shield) => {
      const { sim, p, d } = duel(0.9);
      if (shield) d.def = { ...d.def, shield: SHIELD };
      let throws = 0;
      for (let i = 0; i < 300; i++) {
        const plan = _test.plan(sim, p, d, 0.9, 0.8, 1);
        if (plan.move && p.moves[plan.move].kind === "throw") throws++;
      }
      return throws;
    };
    expect(count(true)).toBeGreaterThan(count(false) * 2 + 10);
  });
});
