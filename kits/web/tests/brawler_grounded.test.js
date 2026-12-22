// Fights blow by blow: a guard keeps every bit of health, a blocked rush leaves its man open to a throw, one foe at a
// time comes in, and one kick does not fell a crowd.
import { describe, expect, it } from "vitest";
import { BrawlSim } from "../brawler/sim.js";
import { decide, isRush } from "../brawler/ai.js";
import { TIERS } from "../brawler/rules.js";
import { BUMP } from "../brawler/bump.js";
import { CHARS, GAME, MOVES, blow, clip, duel, idle, press } from "./brawler_fixture.js";

const SHOVE = { clip: "wheel", input: "[4]6P", kind: "special", damage: 90, tier: "heavy", guard: "mid", on_hit: "knockdown", chip: 0.2, travel: 2.6 };
const run = (sim, n, c = idle, until = () => false) => {
  const seen = [];
  for (let i = 0; i < n; i++) {
    sim.step(typeof c === "function" ? c(i) : c);
    seen.push(...sim.drain());
    if (until(seen)) break;
  }
  return seen;
};
/** The dummy rushes at a hero who holds the guard. */
function rushed(chars = CHARS) {
  const { sim, p, d } = duel(1.8);
  if (chars !== CHARS) for (const f of [p, d]) f.char = chars[f === p ? "a" : "b"];
  d.moves = { ...d.moves, shove: SHOVE };
  run(sim, 5, { guard: true });
  sim.startMove(d, "shove", SHOVE);
  const seen = run(sim, 60, { guard: true }, (s) => s.some((e) => e.type === "open"));
  return { sim, p, d, seen };
}
// a pair of clips baked for each other: he is taken hold of, goes over the shoulder and lands behind (grapple.js)
const PAIRED = {
  a: { ...CHARS.a, clips: { ...CHARS.a.clips, throw: { ...clip(1.7, [blow(1.1, 1.15, "rfist", 0.6)]), pair: true } } },
  b: { ...CHARS.b, clips: { ...CHARS.b.clips, thrown: clip(1.7) } },
};

describe("the guard", () => {
  it("takes a rush whole, and leaves its man open", () => {
    const { p, d, seen } = rushed();
    expect(seen.some((e) => e.type === "block")).toBe(true);
    expect(seen.find((e) => e.type === "open")?.f).toBe(d);
    expect(p.hp).toBe(p.hpMax);
    expect(d.state).toBe("hitstun");
    expect(d.stunFrames).toBeGreaterThan(45); // time to see it and answer
  });

  it("takes a fireball whole", () => {
    const { sim, p, d } = duel(4);
    d.guarding = true;
    d.memory.plan = null;
    sim.block(p, d, { ...MOVES.palm, damage: 80 }, [d.x, d.y, 1.2], true);
    expect(d.hp).toBe(d.hpMax);
  });
});

describe("the throw", () => {
  it("is one punch at a man left open, from as far as the block pushed him", () => {
    const { sim, p, d } = rushed();
    run(sim, 14, { guard: true });
    const seen = run(sim, 90, (i) => (i === 0 ? press("LP") : idle), (s) => s.some((e) => e.throw));
    expect(seen.some((e) => e.type === "hit" && e.throw && e.att === p && e.o === d)).toBe(true);
  });

  it("is guard and punch up close at any time; a punch alone stays a punch", () => {
    for (const [c, key] of [[press("LP", { guard: true }), "toss"], [press("LP"), "jab"]]) {
      const { sim, p } = duel(0.9);
      run(sim, 3);
      sim.step(c);
      expect(p.moveKey).toBe(key);
    }
  });

  it("carries him over the shoulder and puts him down behind", () => {
    const { sim, p, d } = rushed(PAIRED);
    run(sim, 14, { guard: true });
    const side = Math.sign(d.x - p.x);
    const hp = d.hp;
    run(sim, 12, (i) => (i === 0 ? press("LP", { guard: true }) : { guard: true }), () => d.state === "held");
    expect(d.state).toBe("held");
    let top = 0;
    const seen = [];
    for (let i = 0; i < 130 && d.state === "held"; i++) {
      sim.step(idle);
      const now = sim.drain();
      if (now.some((e) => e.slam)) expect([p.hitstop, d.hitstop]).toEqual([TIERS.heavy.stop, TIERS.heavy.stop]);
      seen.push(...now);
      expect(d.clip).toBe("thrown");
      expect(sim.untouchable(p)).toBe(true); // nobody cuts in
      if (d.state === "held") expect(Math.abs(d.t - p.t)).toBeLessThan(0.03);
      top++;
    }
    expect(top).toBeGreaterThan(60);
    expect(seen.filter((e) => e.type === "hit" && e.throw)).toHaveLength(1);
    expect(d.hp).toBeLessThan(hp);
    expect(Math.sign(d.x - p.x)).toBe(-side);
    expect(d.state).toBe("knockdown");
    run(sim, 200);
    expect(["idle", "walk", "run", "attack", "crouch", "block"]).toContain(d.state); // he gets up again
  });

  it("can finish him", () => {
    const { sim, d } = rushed(PAIRED);
    d.hp = 5;
    run(sim, 14, { guard: true });
    const seen = run(sim, 160, (i) => (i === 0 ? press("LP") : idle));
    expect(seen.filter((e) => e.type === "ko" && e.o === d)).toHaveLength(1);
    expect(d.state).toBe("ko");
    expect(d.clip).toBe("thrown"); // he stays as he fell
  });
});

/** The hero with n dummies shoulder to shoulder before him. */
function crowd(n) {
  const sim = new BrawlSim({ ...GAME, waves: [{ name: "x", enemies: [{ fighter: "dummy", count: n }] }] }, CHARS, 3);
  sim.start();
  sim.state = "fight";
  const p = sim.player;
  Object.assign(p, { x: 0, y: 0, yaw: 0 });
  const foes = sim.fighters.filter((f) => f.team === "enemy");
  foes.forEach((d, i) => {
    Object.assign(d, { x: 0.95, y: (i - (n - 1) / 2) * 0.3, yaw: Math.PI });
    d.def = { ...d.def, ai: { skill: 0, aggro: 0 } };
    d.memory.asleep = true;
  });
  return { sim, p, foes };
}

describe("one blow, one man", () => {
  it("a normal lands on one, a special on two at most", () => {
    for (const [key, most] of [["hook", 1], ["sweep", 1], ["wheel", 2]]) {
      const { sim, p } = crowd(4);
      sim.startMove(p, key, MOVES[key]);
      const seen = run(sim, 50);
      const struck = new Set(seen.filter((e) => e.type === "hit" && !e.bump).map((e) => e.o.id));
      expect(struck.size).toBeGreaterThan(0);
      expect(struck.size).toBeLessThanOrEqual(most);
    }
  });

  it("a body knocked into the others only jostles them", () => {
    expect(BUMP.on_hit).toBe("stun");
    expect(BUMP.damage).toBeLessThanOrEqual(10);
  });
});

describe("the foes", () => {
  it("call every long lunge a rush, and rush seldom", () => {
    expect(isRush({ kind: "special", travel: 1.6 })).toBe(true);
    expect(isRush({ kind: "special", travel: 0.9 })).toBe(false);
    const { sim, d } = duel(2.4);
    d.def = { ...d.def, ai: { skill: 0.5, aggro: 0.9 } };
    d.moves = { shove: SHOVE };
    d.memory.next = 0;
    let warns = 0;
    for (let i = 0; i < 60 * 60; i++) {
      sim.player.hp = sim.player.hpMax;
      sim.step({ guard: true });
      warns += sim.drain().filter((e) => e.type === "warn").length;
    }
    expect(warns).toBeGreaterThan(0);
    expect(warns).toBeLessThanOrEqual(3); // in a minute, with nothing else to do
  });

  it("come one at a time: the others stand off", () => {
    const { sim, p, foes } = crowd(3);
    foes.forEach((d, i) => {
      Object.assign(d, { x: 3 + i, y: i - 1 });
      d.memory.asleep = false;
      d.def = { ...d.def, ai: { skill: 0.3, aggro: 0.8 } };
    });
    let near = 0;
    for (let i = 0; i < 900; i++) {
      p.hp = p.hpMax;
      sim.step({ guard: true });
      sim.drain();
      if (i > 120 && foes.filter((d) => Math.hypot(d.x - p.x, d.y - p.y) < 2.0).length > 1) near++;
    }
    expect(near / 780).toBeLessThan(0.15);
  });

  it("mostly see a fireball coming and guard it, even the poor ones", () => {
    let guarded = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const sim = new BrawlSim(GAME, CHARS, seed * 7919);
      sim.start();
      sim.state = "fight";
      const d = sim.fighters.find((f) => f.team === "enemy");
      Object.assign(sim.player, { x: 0, y: 0, yaw: 0 });
      Object.assign(d, { x: 4.5, y: 0, yaw: Math.PI });
      d.def = { ...d.def, ai: { skill: 0.12, aggro: 0 } };
      sim.startMove(sim.player, "palm", MOVES.palm);
      const seen = run(sim, 60);
      const b = seen.find((e) => e.shot || (e.type === "block" && e.o === d));
      if (b?.type === "block") guarded++;
    }
    expect(guarded).toBeGreaterThan(20);
    expect(guarded).toBeLessThan(40); // not always
  });

  it("decide nothing while held", () => {
    const { sim, d } = duel(1);
    d.state = "held";
    expect(decide(sim, d)).toEqual({});
  });
});
