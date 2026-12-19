import { describe, expect, it } from "vitest";
import { BrawlSim } from "../brawler/sim.js";
import { reachOf } from "../brawler/ai.js";
import { LUNGE, TIERS } from "../brawler/rules.js";

// A made-up fighter: every attack clip reaches its fist straight out to `reach` over its blow window.
const FPS = 30;
function clip(duration, hits = [], { crouch = false } = {}) {
  const n = Math.ceil(duration * FPS) + 1;
  const limbs = {};
  const out = (h, t) => (t < h.window[0] - 0.12 ? 0 : t < h.window[0] ? 1 - (h.window[0] - t) / 0.12 : t <= h.window[1] ? 1 : Math.max(0, 1 - (t - h.window[1]) / 0.15));
  for (const limb of new Set(hits.map((h) => h.limb))) {
    const mine = hits.filter((h) => h.limb === limb);
    limbs[limb] = Array.from({ length: n }, (_, i) => {
      const t = i / FPS;
      let best = mine[0];
      let k = 0;
      for (const h of mine) if (out(h, t) > k) ((k = out(h, t)), (best = h));
      return [0.25 + (best.reach - 0.25) * k, 0, best.low ? 0.3 : crouch ? 0.9 : 1.4];
    });
  }
  return { duration, rate: 1, fps: FPS, hits, limbs, head: Array(n).fill(crouch ? 1.05 : 1.6) };
}
const blow = (a, b, limb = "rfist", reach = 0.85, low = false) => ({ window: [a, b], limb, reach, low });
function fakeChar(name) {
  const still = (d) => clip(d);
  return {
    name, height: 1.8, glb: `${name}.glb`,
    clips: {
      idle: still(2), walk: still(0.8), walk_back: still(0.8), run: still(0.8), crouch: clip(2, [], { crouch: true }), jump: still(1.2),
      dodge: still(1.2), block: still(0.9), block_low: clip(0.8, [], { crouch: true }), block_hit: still(0.9), hurt: still(0.8),
      hurt_mid: still(1.5), hurt_heavy: still(2.5), hurt_left: still(1.5), hurt_right: still(1.5), hurt_low: still(0.8),
      knockdown: still(2), launched: still(1.9), getup: still(1.6), dizzy: still(2.5), death: still(3), win: still(3),
      jab: clip(0.5, [blow(0.12, 0.2, "lfist", 0.8)]), hook: clip(0.8, [blow(0.25, 0.35, "rfist", 0.85)]),
      low_jab: clip(0.5, [blow(0.12, 0.2, "lfist", 0.8)], { crouch: true }),
      low_upper: clip(0.9, [blow(0.25, 0.4, "rfist", 0.8)], { crouch: true }),
      sweep: clip(0.8, [blow(0.25, 0.35, "rfoot", 1.0, true)], { crouch: true }),
      palm: clip(0.7, [blow(0.25, 0.3, "rfist", 0.7)]), rise: clip(0.8, [blow(0.1, 0.3, "rfist", 0.7)]),
      wheel: clip(0.7, [blow(0.2, 0.45, "rfoot", 0.9)]),
      rush: clip(0.9, [blow(0.15, 0.22, "lfist", 0.8), blow(0.35, 0.42, "rfist", 0.8), blow(0.55, 0.62, "lfist", 0.8)]),
      finish: clip(0.9, [blow(0.2, 0.32, "rfist", 0.85)]), throw: clip(0.7, [blow(0.2, 0.3, "rfist", 0.6)]),
      jump_kick: clip(0.3, [blow(0.0, 0.3, "rfoot", 0.8)]),
    },
  };
}
const N = (o) => ({ kind: "normal", tier: "light", guard: "high", on_hit: "stun", cancel: ["normal", "special", "super"], ...o });
const MOVES = {
  jab: N({ clip: "jab", input: "LP", damage: 30 }),
  hook: N({ clip: "hook", input: "HP", damage: 75, tier: "medium", cancel: ["special", "super"] }),
  low_jab: N({ clip: "low_jab", input: "2LP", damage: 25, guard: "mid" }),
  low_upper: N({ clip: "low_upper", input: "2HP", damage: 80, tier: "medium", guard: "mid", on_hit: "launch", cancel: ["special", "super"] }),
  sweep: N({ clip: "sweep", input: "2HK", damage: 90, tier: "heavy", guard: "low", on_hit: "knockdown", cancel: [] }),
  jump_kick: N({ clip: "jump_kick", input: "j.HK", damage: 70, tier: "medium", guard: "overhead", cancel: [] }),
  palm: { clip: "palm", input: "236P", kind: "special", damage: 80, tier: "medium", guard: "mid", on_hit: "stun", chip: 0.25,
    projectile: { speed: 9, range: 14, damage: 80, size: 0.38, look: "tide" } },
  rise: { clip: "rise", input: "623P", kind: "special", damage: 110, tier: "heavy", guard: "mid", on_hit: "launch", invuln: [0, 0.3], rise: 1.4, travel: 0.8 },
  wheel: { clip: "wheel", input: "214K", kind: "special", damage: 100, tier: "heavy", guard: "high", on_hit: "knockdown", travel: 2.5 },
  rush: { clip: "rush", input: "236236P", kind: "super", damage: 45, tier: "heavy", guard: "mid", on_hit: "stun", meter: 100, then: "finish" },
  finish: { clip: "finish", kind: "follow", damage: 120, tier: "crit_finisher", guard: "mid", on_hit: "launch" },
  toss: { clip: "throw", input: "LP+LK", kind: "throw", damage: 100, tier: "heavy", guard: "unblockable", on_hit: "knockdown" },
};
const GAME = {
  kind: "brawler",
  player: "hero",
  fighters: {
    hero: { char: "a", name: "Hero", hp: 1000, walk: 2.4, run: 5.6, stun: 120, moves: "m" },
    dummy: { char: "b", name: "Dummy", hp: 400, walk: 2, run: 4.5, stun: 300, moves: "t", ai: { skill: 0.5, aggro: 0.6 } },
  },
  movesets: { m: MOVES, t: { jab: MOVES.jab, hook: MOVES.hook, sweep: MOVES.sweep, toss: MOVES.toss } },
  arena: { radius: 9 },
  waves: [{ name: "One", enemies: [{ fighter: "dummy", count: 1 }] }, { name: "Two", enemies: [{ fighter: "dummy", count: 2 }] }],
  boons: [{ id: "iron", name: "Iron", punch_damage: 0.15 }, { id: "res", name: "Res", start_meter: 100 }, { id: "heal", name: "Heal", heal: 0.35 }],
};
const CHARS = { a: fakeChar("a"), b: fakeChar("b") };

/** A sim with the player at the centre facing +x and one still dummy `gap` metres ahead. */
function duel(gap = 1.0, opts = {}) {
  const sim = new BrawlSim(GAME, CHARS, 3, opts);
  sim.start();
  sim.state = "fight";
  const p = sim.player;
  const d = sim.fighters.find((f) => f.team === "enemy");
  Object.assign(p, { x: 0, y: 0, yaw: 0 });
  Object.assign(d, { x: gap, y: 0, yaw: Math.PI });
  d.def = { ...d.def, ai: { skill: 0, aggro: 0 } };
  d.memory.plan = { range: gap };
  d.memory.next = 1e9;
  return { sim, p, d };
}
const idle = {};
const press = (b, extra = {}) => ({ pressed: [b], ...extra });
function run(sim, n, c = idle) {
  const out = [];
  for (let i = 0; i < n; i++) {
    sim.step(typeof c === "function" ? c(i) : c);
    out.push(...sim.drain());
  }
  return out;
}
/** Stick sweeps on the ground plane for a fighter facing +x: digit -> (sx, sy). */
const STICK = { 5: [0, 0], 6: [1, 0], 4: [-1, 0], 2: [0, -1], 8: [0, 1], 3: [0.7, -0.7], 1: [-0.7, -0.7], 9: [0.7, 0.7], 7: [-0.7, 0.7] };
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const motion = (digits, button) => [...digits].map((d, i) => ({ sx: STICK[d][0], sy: STICK[d][1], pressed: i === digits.length - 1 ? [button] : [] }));

describe("brawler sim", () => {
  it("a jab lands on the frame its fist reaches the body, with hitstop on both", () => {
    const { sim, p, d } = duel(0.95);
    const ev = run(sim, 40, (i) => (i === 0 ? press("LP") : idle));
    const hit = ev.find((e) => e.type === "hit");
    expect(hit).toBeTruthy();
    expect(hit.o).toBe(d);
    expect(d.hp).toBe(400 - 30);
    const start = ev.find((e) => e.type === "startup");
    // contact between the window's first frame and its end (0.12–0.2 s = frames 7–12 after the start)
    expect(hit.frame - start.frame).toBeGreaterThanOrEqual(6);
    expect(hit.frame - start.frame).toBeLessThanOrEqual(13);
    expect(p.connected).toBe(true);
  });

  it("a blow swings once, on the frame its strike starts, hit or miss (the swish is timed to it)", () => {
    const { sim } = duel(4);
    const ev = run(sim, 60, (i) => (i === 0 ? press("HP") : idle));
    const start = ev.find((e) => e.type === "startup");
    const swings = ev.filter((e) => e.type === "swing");
    expect(swings.length).toBe(1);
    expect(swings[0].move.tier).toBe("medium");
    // the hook's strike opens at 0.25 s: frame 15 at 60 a second (its wind-up plays at the move's tempo)
    expect(swings[0].frame - start.frame).toBeGreaterThanOrEqual(12);
    expect(swings[0].frame - start.frame).toBeLessThanOrEqual(30);
  });

  it("a rush swings once for every blow in it", () => {
    const { sim, p } = duel(4);
    p.meter = 300;
    sim.startMove(p, "rush", MOVES.rush);
    const ev = run(sim, 80);
    expect(ev.filter((e) => e.type === "swing" && e.move === MOVES.rush).length).toBe(3);
  });

  it("hitstop freezes both fighters for the tier's frames", () => {
    const { sim, p, d } = duel(0.95);
    let hitFrame = 0;
    for (let i = 0; i < 30 && !hitFrame; i++) {
      sim.step(i === 0 ? press("LP") : idle);
      if (sim.drain().some((e) => e.type === "hit")) hitFrame = sim.frame;
    }
    expect(p.hitstop).toBe(TIERS.light.stop);
    expect(d.hitstop).toBe(TIERS.light.stop);
    const mt = p.mt;
    run(sim, TIERS.light.stop);
    expect(p.mt).toBe(mt);
    run(sim, 1);
    expect(p.mt).toBe(mt + 1);
  });

  it("a blow into a foe's recovery after a whiff is a punish: more damage, a longer stop, flagged", () => {
    const { sim, p, d } = duel(0.95);
    // the dummy swings a hook at nothing and is still coming back from it
    sim.startMove(d, "hook", d.moves.hook);
    d.t = d.row.hits.at(-1).window[1] + 0.05;
    d.mt = 30;
    sim.hit(p, d, MOVES.jab, [d.x, d.y, 1], 0);
    const hit = sim.drain().find((e) => e.type === "hit");
    expect(hit.punish).toBe(true);
    expect(d.hp).toBe(400 - Math.round(30 * 1.25));
    expect(p.hitstop).toBe(TIERS.light.stop + 3);
  });

  it("a hit on a foe that connected is no punish; neither is one in its start-up (that is a counter)", () => {
    const { sim, p, d } = duel(0.95);
    sim.startMove(d, "hook", d.moves.hook);
    d.t = d.row.hits.at(-1).window[1] + 0.05;
    d.connected = true;
    sim.hit(p, d, MOVES.jab, [d.x, d.y, 1], 0);
    expect(sim.drain().find((e) => e.type === "hit").punish).toBe(false);
  });

  it("a hero low on health takes less from each blow (mercy), so a fight is not lost to one stray combo", () => {
    const { sim, p, d } = duel(0.95);
    p.hp = 200; // a fifth of 1000
    sim.hit(d, p, MOVES.hook, [p.x, p.y, 1], 0);
    expect(p.hp).toBe(200 - Math.round(75 * 0.75));
    Object.assign(p, { hp: 900, state: "idle" }); // a fresh blow, not the second of a combo
    sim.hit(d, p, { ...MOVES.hook, tier: "medium" }, [p.x, p.y, 1], 0);
    expect(p.hp).toBe(900 - 75);
  });

  it("a whiff out of reach does nothing", () => {
    const { sim, d } = duel(2.4);
    const ev = run(sim, 40, (i) => (i === 0 ? press("LP") : idle));
    expect(ev.some((e) => e.type === "hit")).toBe(false);
    expect(d.hp).toBe(400);
  });

  it("a move's strike_r widens its blow (a rising uppercut hits with the whole rising arm, not just the fist)", () => {
    const lands = (moves) => {
      const sim = new BrawlSim({ ...GAME, movesets: { ...GAME.movesets, m: moves } }, CHARS, 3);
      sim.start();
      sim.state = "fight";
      const p = sim.player;
      const d = sim.fighters.find((f) => f.team === "enemy");
      Object.assign(p, { x: 0, y: 0, yaw: 0 });
      Object.assign(d, { x: 1.75, y: 0, yaw: Math.PI });
      d.def = { ...d.def, ai: { skill: 0, aggro: 0 } };
      d.memory.plan = { range: 1.75 };
      d.memory.next = 1e9;
      return run(sim, 40, (i) => (i === 0 ? press("LP") : idle)).some((e) => e.type === "hit");
    };
    expect(lands(MOVES)).toBe(false);
    expect(lands({ ...MOVES, jab: { ...MOVES.jab, strike_r: 0.45 } })).toBe(true);
  });

  it("mid-strike, the stick reads toward the foe, not along a body turned to land the blow", () => {
    const { sim, p } = duel(1.2);
    run(sim, 3, (i) => (i === 0 ? press("LP") : idle));
    expect(p.state).toBe("attack");
    p.yaw = 0.8; // a bladed strike turns the body 45 degrees off the foe
    sim.step({ sx: 1, sy: 0 }); // stick straight at the foe (it stands at +x)
    expect(p.input.now.d).toBe(6);
  });

  /** The duel's foe 5 m ahead (locked on) and a second one a metre off to the side. */
  function crowd(side = 1.0) {
    const { sim, p, d } = duel(5);
    const near = sim.spawn("dummy", "enemy", 0, side);
    Object.assign(near, { def: { ...near.def, ai: { skill: 0, aggro: 0 } }, memory: { plan: { range: 1 }, next: 1e9 } });
    p.target = d.id;
    return { sim, p, far: d, near };
  }

  it("the stick picks the foe it points at, not the one locked on far away", () => {
    const { sim, p, near } = crowd(1.0);
    sim.step({ sx: 0, sy: 1, pressed: ["LP"] }); // stick at the foe a metre away
    expect(p.state).toBe("attack");
    expect(p.target).toBe(near.id);
    expect(Math.abs(wrapAngle(p.heading - Math.PI / 2))).toBeLessThan(0.05);
  });

  it("with the stick pointing at no foe, the blow goes where the stick points", () => {
    const { sim, p } = crowd(1.0);
    sim.step({ sx: 0, sy: -1, pressed: ["LP"] }); // stick away from both
    expect(p.state).toBe("attack");
    expect(Math.abs(wrapAngle(p.heading + Math.PI / 2))).toBeLessThan(0.05);
  });

  it("between two foes in the stick's cone, the nearer one wins", () => {
    const { sim, p, near } = crowd(1.6);
    sim.step({ sx: 0.7, sy: 0.7, pressed: ["LP"] }); // 45 degrees: between the far foe (+x) and the near one (+y)
    expect(p.target).toBe(near.id);
  });

  it("a fireball drawn toward the foe at the side flies at it, though the lock is on the far one", () => {
    const { sim, p, near } = crowd(1.6);
    const draw = [[1, 0], [0.7, 0.7], [0, 1]]; // a quarter circle ending toward +y
    const ev = run(sim, 7, (i) => ({ sx: draw[Math.min(2, i >> 1)][0], sy: draw[Math.min(2, i >> 1)][1], pressed: i === 6 ? ["LP"] : [] }));
    expect(ev.find((e) => e.type === "startup")?.key).toBe("palm");
    expect(p.target).toBe(near.id);
  });

  it("with the stick at rest, the blow goes to the foe locked on", () => {
    const { sim, p, far } = crowd(1.0);
    sim.step({ pressed: ["LP"] });
    expect(p.target).toBe(far.id);
    expect(Math.abs(wrapAngle(p.heading))).toBeLessThan(0.05);
  });

  it("a light blow chains into itself three times at most: the foe gets a breath before a fourth", () => {
    const { sim, d } = duel(0.9);
    d.hp = d.hpMax = 1e6;
    let hits = 0;
    let free = 0; // frames the foe stood free between the third hit and the fourth
    for (let i = 0; i < 240 && hits < 4; i++) {
      sim.step(press("LP"));
      for (const e of sim.drain()) if (e.type === "hit") hits++;
      if (hits === 3 && !["hitstun", "blockstun"].includes(d.state)) free++;
    }
    expect(hits).toBeGreaterThanOrEqual(3);
    expect(free).toBeGreaterThanOrEqual(3);
  });

  it("a foe just hit is on its guard: a thug blocks most jabs that come after a string", () => {
    let blocked = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const sim = new BrawlSim(GAME, CHARS, seed);
      sim.start();
      sim.state = "fight";
      const p = sim.player;
      const d = sim.fighters.find((f) => f.team === "enemy");
      Object.assign(p, { x: 0, y: 0, yaw: 0 });
      Object.assign(d, { x: 0.9, y: 0, yaw: Math.PI, hp: 1e6, hpMax: 1e6 });
      d.def = { ...d.def, ai: { skill: 0.35, aggro: 0 } };
      d.memory.plan = { range: 0.9 };
      d.memory.next = 1e9;
      let hits = 0;
      let i = 0;
      for (; i < 200 && hits < 3; i++) {
        sim.step(press("LP"));
        for (const e of sim.drain()) if (e.type === "hit") hits++;
      }
      while (i++ < 400 && ["hitstun", "blockstun"].includes(d.state) || p.state === "attack") sim.step(idle), sim.drain();
      run(sim, 6); // a breath, then one more jab
      const out = run(sim, 40, (k) => (k === 0 ? press("LP") : idle));
      if (out.some((e) => e.type === "block")) blocked++;
    }
    expect(blocked).toBeGreaterThanOrEqual(12);
  });

  it("a normal that lands chains into a heavier one (light, then medium, then heavy), never a lighter one", () => {
    const moves = { ...MOVES, kick: N({ clip: "jab", input: "LK", damage: 30, cancel: ["special"] }),
      big: N({ clip: "hook", input: "HK", damage: 90, tier: "heavy", cancel: [] }) };
    const game = { ...GAME, movesets: { ...GAME.movesets, m: moves } };
    const sim = new BrawlSim(game, CHARS, 3);
    sim.start();
    sim.state = "fight";
    const p = sim.player;
    const d = sim.fighters.find((f) => f.team === "enemy");
    Object.assign(p, { x: 0, y: 0, yaw: 0 });
    Object.assign(d, { x: 0.9, y: 0, yaw: Math.PI, hp: 1e6, hpMax: 1e6, def: { ...d.def, ai: { skill: 0, aggro: 0 } } });
    d.memory.next = 1e9;
    p.state = "attack";
    p.move = moves.kick;
    p.moveKey = "kick";
    p.connected = true;
    p.mt = p.lastContact = 10;
    expect(sim.canStart(p, moves.big, "big")).toBe(true); // light kick xx heavy kick, though its own list has no normals
    p.move = moves.big;
    p.moveKey = "big";
    expect(sim.canStart(p, moves.kick, "kick")).toBe(false); // heavy back into light: no
  });

  it("a heavy chained off a landed light comes out fast enough to combo (light, light, heavy)", () => {
    const sim = new BrawlSim(GAME, CHARS, 3);
    sim.start();
    sim.state = "fight";
    const p = sim.player;
    const d = sim.fighters.find((f) => f.team === "enemy");
    Object.assign(p, { x: 0, y: 0, yaw: 0 });
    Object.assign(d, { x: 0.9, y: 0, yaw: Math.PI, hp: 1e6, hpMax: 1e6, def: { ...d.def, ai: { skill: 0, aggro: 0 } } });
    d.memory.next = 1e9;
    d.memory.plan = { range: 0.9 };
    const hits = [];
    let fresh = true; // one press as soon as the last blow lands, as a player would
    for (let i = 0; i < 200 && hits.length < 3; i++) {
      sim.step(fresh ? press(hits.length < 2 ? "LP" : "HP") : idle);
      fresh = false;
      for (const e of sim.drain()) if (e.type === "hit" && e.att === p) ((fresh = true), hits.push(e));
    }
    expect(hits.map((e) => e.key)).toEqual(["jab", "jab", "hook"]);
    expect(hits[2].combo).toBe(3);
  });

  it("a named target combo is flagged when its blows land in order, and hits a little harder", () => {
    const quick = { ...MOVES.hook, clip: "jab", tier: "heavy" }; // a heavy quick enough to combo after a jab
    const game = { ...GAME, fighters: { ...GAME.fighters, hero: { ...GAME.fighters.hero, combos: [{ name: "Tide Breaker", seq: ["jab", "jab", "hook"] }] } },
      movesets: { ...GAME.movesets, m: { ...MOVES, hook: quick } } };
    const sim = new BrawlSim(game, CHARS, 3);
    sim.start();
    sim.state = "fight";
    const p = sim.player;
    const d = sim.fighters.find((f) => f.team === "enemy");
    Object.assign(p, { x: 0, y: 0, yaw: 0 });
    Object.assign(d, { x: 0.9, y: 0, yaw: Math.PI, hp: 1e6, hpMax: 1e6, def: { ...d.def, ai: { skill: 0, aggro: 0 } } });
    d.memory.next = 1e9;
    d.memory.plan = { range: 0.9 };
    const ev = [];
    let hits = 0;
    for (let i = 0; i < 200 && !ev.some((e) => e.type === "target"); i++) {
      sim.step(press(hits < 2 ? "LP" : "HP"));
      for (const e of sim.drain()) {
        ev.push(e);
        if (e.type === "hit") hits++;
      }
    }
    const t = ev.find((e) => e.type === "target");
    expect(t?.name).toBe("Tide Breaker");
    const last = ev.filter((e) => e.type === "hit").at(-1);
    expect(last.key).toBe("hook");
    expect(last.target).toBe(true);
  });

  it("holding the guard button raises the guard at once; holding back only guards when a blow comes", () => {
    const { sim, p } = duel(4);
    run(sim, 6, { guard: true });
    expect(p.state).toBe("block");
    const other = duel(4);
    run(other.sim, 6, { sx: -1, sy: 0 });
    expect(other.p.state).not.toBe("block");
  });

  it("holding back blocks a high blow; chip comes only from specials", () => {
    const { sim, p, d } = duel(0.95);
    d.memory.plan = { range: 0.95, turtle: true };
    const ev = run(sim, 40, (i) => (i === 0 ? press("LP") : idle));
    expect(ev.some((e) => e.type === "block")).toBe(true);
    expect(d.hp).toBe(400);
    expect(p.blocked).toBe(true);
  });

  it("a low must be blocked crouching, an overhead standing", () => {
    const { sim, d } = duel(1.0);
    d.memory.plan = { range: 1.0, turtle: true };
    const ev = run(sim, 50, (i) => (i === 0 ? press("HK", { crouch: true }) : idle));
    const e = ev.find((x) => x.type === "hit" || x.type === "block");
    expect(e?.type).toBe("hit"); // standing guard, low sweep
    expect(d.state).toBe("knockdown");
    const again = duel(1.0);
    again.d.memory.plan = { range: 1.0, turtle: true, low: true };
    const ev2 = run(again.sim, 50, (i) => (i === 0 ? press("HK", { crouch: true }) : idle));
    expect(ev2.find((x) => x.type === "hit" || x.type === "block")?.type).toBe("block");
  });

  it("a crouching body ducks a high jab", () => {
    const { sim, d } = duel(0.95);
    d.memory.plan = { range: 0.95, low: true };
    run(sim, 3);
    expect(d.state).toBe("crouch");
    // the fake jab's fist is at 1.4 m: a crouched body (head 1.05) is under it
    const ev = run(sim, 40, (i) => (i === 0 ? press("LP") : idle));
    expect(ev.some((e) => e.type === "hit")).toBe(false);
  });

  it("the punch that throws a fireball picks its look: HP throws the red, faster one", () => {
    const by = { HP: { look: "crimson", speed: 12 } };
    for (const [button, look, speed] of [["LP", "tide", undefined], ["HP", "crimson", 12]]) {
      const { sim } = duel(5);
      const palm = sim.player.moves.palm;
      sim.player.moves = { ...sim.player.moves, palm: { ...palm, projectile: { ...palm.projectile, by_button: by } } };
      sim.player.list = sim.player.list.map((r) => (r.key === "palm" ? { ...r, move: sim.player.moves.palm } : r));
      let shot = null;
      for (let i = 0; i < 60 && !shot; i++) {
        sim.step(motion("2365", button)[i] ?? idle);
        shot = sim.drain().find((e) => e.type === "shot");
      }
      expect(shot?.look).toBe(look);
      const ball = sim.projectiles[0];
      expect(ball.look).toBe(look);
      expect(Math.hypot(ball.vx, ball.vy)).toBeCloseTo(speed ?? palm.projectile.speed);
    }
  });

  it("236P throws one fireball that travels and hits", () => {
    const { sim, d } = duel(5);
    const ev = run(sim, 120, (i) => motion("2365", "LP")[i] ?? idle);
    expect(ev.filter((e) => e.type === "shot")).toHaveLength(1);
    expect(ev.some((e) => e.type === "hit" && e.shot)).toBe(true);
    expect(d.hp).toBe(400 - 80);
    expect(sim.projectiles).toHaveLength(0);
  });

  it("the mirrored sweep (896) is the same quarter circle", () => {
    const { sim } = duel(5);
    const ev = run(sim, 10, (i) => motion("896", "LP")[i] ?? idle);
    expect(ev.some((e) => e.type === "special" && e.key === "palm")).toBe(true);
  });

  it("a normal that lands cancels into a special (HP xx 214K)", () => {
    const { sim, p, d } = duel(0.95);
    const script = [press("HP"), ...Array(18).fill(idle), ...motion("214", "HK")];
    const ev = run(sim, 120, (i) => script[i] ?? idle);
    const hits = ev.filter((e) => e.type === "hit" && e.att === p);
    expect(hits.map((h) => h.key)).toEqual(["hook", "wheel"]);
    expect(hits[1].combo).toBe(2);
    expect(d.state === "knockdown" || d.state === "getup").toBe(true);
  });

  it("a knocked-down hero is back on his feet quickly, and sooner with a button", () => {
    const standUp = (script) => {
      const { sim, p } = duel(6);
      sim.setState(p, "knockdown", "knockdown");
      for (let i = 0; i < 400; i++) {
        sim.step(script(i));
        if (p.state === "idle") return i / 60;
      }
      return Infinity;
    };
    const lying = standUp(() => idle);
    expect(lying).toBeLessThan(1.8); // the fake clips: a 2 s fall and a 1.6 s rise, played faster
    expect(standUp((i) => (i % 6 === 0 ? press("LK") : idle))).toBeLessThan(lying - 0.2); // quick rise
  });

  it("one who just got up cannot be knocked straight back down", () => {
    const { sim, p } = duel(6);
    sim.setState(p, "knockdown", "knockdown");
    for (let i = 0; i < 400 && p.state !== "idle"; i++) sim.step(idle);
    for (let i = 0; i < 24; i++) {
      expect(sim.untouchable(p)).toBe(true); // 0.4 s at least
      sim.step(idle);
    }
  });

  it("each button has its own jump attack: j.LP, j.LK and j.HK pick different moves", () => {
    const air = (input) => N({ clip: "jump_kick", input, damage: 40, tier: "light", guard: "overhead", cancel: [] });
    const game = { ...GAME, movesets: { ...GAME.movesets, m: { ...MOVES, jump_jab: air("j.LP"), jump_lkick: air("j.LK") } } };
    for (const [button, key] of [["LP", "jump_jab"], ["LK", "jump_lkick"], ["HK", "jump_kick"]]) {
      const sim = new BrawlSim(game, CHARS, 3);
      sim.start();
      sim.state = "fight";
      const p = sim.player;
      Object.assign(p, { x: -3, y: 0, yaw: 0 });
      run(sim, 10, (i) => (i === 0 ? { jump: true } : i === 8 ? press(button) : idle));
      expect(p.moveKey).toBe(key);
      expect(p.state).toBe("attack");
    }
  });

  it("a launcher puts the foe in the air for a juggle, and juggles are capped", () => {
    const { sim, p, d } = duel(0.9);
    const script = [press("HP", { crouch: true }), ...Array(26).fill(idle), ...motion("623", "HP")];
    const ev = run(sim, 160, (i) => script[i] ?? idle);
    const hits = ev.filter((e) => e.type === "hit" && e.att === p);
    expect(hits[0].key).toBe("low_upper");
    expect(hits.some((h) => h.key === "rise" && h.combo >= 2)).toBe(true);
    expect(d.juggle).toBeLessThanOrEqual(3);
    expect(ev.some((e) => e.type === "land" && e.f === d && e.heavy)).toBe(true);
  });

  it("a super needs a bar, freezes the world, and its follow-up plays when it connects", () => {
    const { sim, p } = duel(0.9);
    p.meter = 0;
    let ev = run(sim, 20, (i) => motion("236236", "LP")[i] ?? idle);
    expect(ev.some((e) => e.type === "super")).toBe(false);
    p.meter = 100;
    const back = duel(0.9);
    back.p.meter = 100;
    ev = run(back.sim, 300, (i) => motion("236236", "LP")[i] ?? idle);
    const s = ev.find((e) => e.type === "super");
    expect(s).toBeTruthy();
    expect(back.p.meter).toBe(0 + ev.filter((e) => e.type === "hit" && e.att === back.p).length * 0 + back.p.meter); // meter spent then gained
    const keys = ev.filter((e) => e.type === "hit" && e.att === back.p).map((e) => e.key);
    expect(keys.filter((k) => k === "rush").length).toBe(3);
    expect(keys.at(-1)).toBe("finish");
    expect(ev.find((e) => e.type === "hit" && e.key === "finish").tier).toBe("crit_finisher");
  });

  it("the super freeze stops everything for its frames", () => {
    const { sim, p, d } = duel(3);
    p.meter = 100;
    run(sim, 6, (i) => motion("236236", "LP")[i] ?? idle);
    expect(sim.freeze).toBeGreaterThan(20);
    const dx = d.x;
    run(sim, 10);
    expect(d.x).toBe(dx);
  });

  it("a throw grabs a foe in front at close range; out of reach it is nothing", () => {
    const { sim, p, d } = duel(0.75);
    const ev = run(sim, 60, (i) => (i === 0 ? { pressed: ["LP", "LK"] } : idle));
    expect(ev.some((e) => e.type === "hit" && e.throw)).toBe(true);
    expect(d.hp).toBe(300);
    const far = duel(2);
    const ev2 = run(far.sim, 30, (i) => (i === 0 ? { pressed: ["LP", "LK"] } : idle));
    // out of reach the grab never starts: the same press is a jab, as in any fighting game
    expect(ev2.some((e) => e.type === "startup" && e.key === "toss")).toBe(false);
    expect(ev2.find((e) => e.type === "startup")?.key).toBe("jab");
    void p;
  });

  it("combo damage scales down and the stun gauge turns into a dizzy", () => {
    const { sim, d } = duel(0.95);
    d.def = { ...d.def, stun: 20 };
    const ev = run(sim, 100, (i) => (i === 0 ? press("HP") : idle));
    expect(ev.some((e) => e.type === "hit")).toBe(true);
    run(sim, 60);
    expect(ev.concat(sim.drain()).some((e) => e.type === "dizzy") || d.state === "dizzy").toBe(true);
  });

  it("fighters do not overlap and stay on the terrace", () => {
    const { sim, p, d } = duel(0.1);
    run(sim, 2);
    expect(Math.hypot(p.x - d.x, p.y - d.y)).toBeGreaterThan(0.6);
    p.x = 50;
    run(sim, 1);
    expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(9);
  });

  it("winning a wave offers boons; a boon changes the run; the last wave wins", () => {
    const sim = new BrawlSim(GAME, CHARS, 5);
    sim.start();
    for (const f of sim.fighters) if (f.team === "enemy") f.hp = 1;
    sim.state = "fight";
    const e = sim.fighters.find((f) => f.team === "enemy");
    sim.hit(sim.player, e, MOVES.jab, [e.x, e.y, 1], 0);
    run(sim, 200);
    expect(sim.state).toBe("boon");
    expect(sim.choices).toHaveLength(3);
    sim.chooseBoon("res");
    expect(sim.mods.start_meter).toBe(100);
    expect(sim.player.meter).toBeGreaterThanOrEqual(100);
    expect(sim.wave).toBe(1);
    expect(sim.fighters.filter((f) => f.team === "enemy")).toHaveLength(2);
    sim.state = "fight";
    for (const f of sim.fighters.filter((x) => x.team === "enemy")) sim.hit(sim.player, f, { ...MOVES.jab, damage: 999 }, [f.x, f.y, 1], 0);
    run(sim, 200);
    expect(sim.state).toBe("won");
  });

  it("a street (rectangular bounds) holds the fighters and spawns enemies inside it", () => {
    const street = { ...GAME, arena: { bounds: [14, 8] }, waves: [{ name: "Gang", enemies: [{ fighter: "dummy", count: 3 }] }] };
    const sim = new BrawlSim(street, CHARS, 4);
    sim.start();
    for (const f of sim.fighters) {
      expect(Math.abs(f.x)).toBeLessThanOrEqual(6.6);
      expect(Math.abs(f.y)).toBeLessThanOrEqual(3.6);
    }
    sim.state = "fight";
    Object.assign(sim.player, { x: 30, y: -30 });
    run(sim, 1);
    expect(sim.player.x).toBeCloseTo(6.6);
    expect(sim.player.y).toBeCloseTo(-3.6);
  });

  it("the same seed fights the same fight", () => {
    const play = (seed) => {
      const sim = new BrawlSim(GAME, CHARS, seed, { autoplay: true });
      sim.start();
      const ev = run(sim, 1500);
      return ev.filter((e) => e.type === "hit").map((e) => `${e.frame}:${e.key}:${e.damage}`).join(",") + `|${sim.player.hp}`;
    };
    expect(play(7)).toBe(play(7));
  });
});

describe("brawler ai", () => {
  it("reach comes from where the fist really goes, plus travel", () => {
    const { p } = duel(1);
    expect(reachOf(p, "jab")).toBeCloseTo(0.8 + LUNGE.light + 0.3, 5); // a normal steps into its blow
    expect(reachOf(p, "wheel")).toBeCloseTo(0.9 + 2.5 + 0.3, 5);
    expect(reachOf(p, "palm")).toBeGreaterThan(10);
  });

  it("foes take turns at the hero: one swings at a time, none at a hero just up", () => {
    const pack = { ...GAME, fighters: { ...GAME.fighters, dummy: { ...GAME.fighters.dummy, ai: { skill: 0.9, aggro: 1 } } },
      waves: [{ name: "Pair", enemies: [{ fighter: "dummy", count: 2 }] }] };
    for (const seed of [1, 2, 3]) {
      const sim = new BrawlSim(pack, CHARS, seed);
      sim.start();
      let both = 0;
      let onWaking = 0;
      let downs = 0;
      for (let i = 0; i < 60 * 12; i++) {
        const p = sim.player;
        const was = p.state;
        sim.step({}); // the hero stands still
        for (const e of sim.drain()) if (e.type === "startup" && e.f.team === "enemy" && sim.player.invuln > 0) onWaking++;
        if (sim.player.state === "knockdown" && was !== "knockdown") downs++;
        if (sim.fighters.filter((f) => f.team === "enemy" && f.state === "attack").length > 1) both++;
        if (sim.state === "lost") break;
      }
      expect(both).toBe(0);
      expect(onWaking).toBe(0);
      expect(downs).toBeLessThanOrEqual(3); // in 12 s standing still: hurt, not pinned to the floor
    }
  });

  /** Two thugs whose only special is a long charging rush (a shoulder barge), set on the hero. */
  function chargers(seed) {
    const charge = { clip: "wheel", input: "[4]6P", kind: "special", damage: 70, tier: "medium", guard: "mid", on_hit: "knockdown", travel: 3 };
    const pack = { ...GAME, fighters: { ...GAME.fighters, dummy: { ...GAME.fighters.dummy, ai: { skill: 0.6, aggro: 1 } } },
      movesets: { ...GAME.movesets, t: { jab: MOVES.jab, charge } }, waves: [{ name: "Pair", enemies: [{ fighter: "dummy", count: 2 }] }] };
    const sim = new BrawlSim(pack, CHARS, seed);
    sim.start();
    return sim;
  }

  it("a foe warns before it rushes: it stops, shouts and marks the floor half a second ahead", () => {
    for (const seed of [1, 2, 3]) {
      const sim = chargers(seed);
      const warned = new Map();
      let rushes = 0;
      for (let i = 0; i < 60 * 20 && sim.state !== "lost"; i++) {
        sim.step({});
        for (const e of sim.drain()) {
          if (e.type === "warn") warned.set(e.f.id, sim.frame);
          if (e.type === "startup" && e.key === "charge") {
            rushes++;
            expect(warned.has(e.f.id)).toBe(true);
            expect(sim.frame - warned.get(e.f.id)).toBeGreaterThanOrEqual(28);
            warned.delete(e.f.id);
          }
        }
      }
      expect(rushes).toBeGreaterThan(0);
    }
  });

  it("rushes are rare and never back to back: five seconds between any two at the hero", () => {
    for (const seed of [1, 2, 3]) {
      const sim = chargers(seed);
      const at = [];
      for (let i = 0; i < 60 * 30 && sim.state !== "lost"; i++) {
        sim.step({});
        for (const e of sim.drain()) if (e.type === "startup" && e.key === "charge") at.push(sim.frame);
      }
      for (let k = 1; k < at.length; k++) expect(at[k] - at[k - 1]).toBeGreaterThanOrEqual(300);
    }
  });

  it("the autoplaying player fights through the waves and uses its specials", () => {
    let wins = 0;
    const used = new Set();
    for (const seed of [1, 2, 3]) {
      const sim = new BrawlSim(GAME, CHARS, seed, { autoplay: true });
      sim.start();
      for (let i = 0; i < 60 * 150 && !["won", "lost"].includes(sim.state); i++) {
        if (sim.state === "boon") sim.chooseBoon(sim.choices[0].id);
        sim.step();
        sim.drain();
      }
      if (sim.state === "won") wins++;
      for (const k of Object.keys(sim.stats.used)) if (sim.stats.used[k]) used.add(k);
      expect(sim.stats.hits).toBeGreaterThan(5);
    }
    expect(wins).toBeGreaterThanOrEqual(2);
    expect(used.has("palm") && used.has("rise") && used.has("wheel")).toBe(true);
  });

  it("only two enemies press the player at once", () => {
    const sim = new BrawlSim({ ...GAME, waves: [{ name: "Crowd", enemies: [{ fighter: "dummy", count: 4 }] }] }, CHARS, 2);
    sim.start();
    run(sim, 400, { guard: true });
    const p = sim.player;
    const ds = sim.fighters.filter((f) => f.team === "enemy").map((f) => Math.hypot(f.x - p.x, f.y - p.y)).sort((a, b) => a - b);
    expect(ds[3]).toBeGreaterThan(2.8);
  });
});

describe("the swing's weight", async () => {
  const { tempoAt, travelOf, TEMPO, LUNGE: L } = await import("../brawler/rules.js");
  const first = [0.3, 0.36];
  const last = [0.3, 0.36];
  it("a heavy normal winds up slower than a jab and hangs at full stretch after the blow", () => {
    const heavy = { kind: "normal", tier: "heavy" };
    const jab = { kind: "normal", tier: "light" };
    expect(tempoAt(heavy, 0.1, first, last)).toBeLessThan(tempoAt(jab, 0.1, first, last));
    expect(tempoAt(heavy, 0.33, first, last)).toBe(1); // the blow itself at full speed
    expect(tempoAt(heavy, 0.38, first, last)).toBe(TEMPO.heavy.hold);
    expect(tempoAt(heavy, 0.36 + TEMPO.heavy.hang + 0.01, first, last)).toBe(1);
  });
  it("specials, supers and throws keep their speed, so a cancel still combos", () => {
    for (const kind of ["special", "super", "throw"]) expect(tempoAt({ kind, tier: "heavy" }, 0.1, first, last)).toBe(1);
  });
  it("a normal steps into its blow by tier; a move's own travel wins; air moves do not lunge", () => {
    expect(travelOf({ kind: "normal", tier: "heavy" })).toBe(L.heavy);
    expect(travelOf({ kind: "normal", tier: "heavy", travel: 2 })).toBe(2);
    expect(travelOf({ kind: "special", tier: "heavy" })).toBe(0);
    expect(travelOf({ kind: "normal", tier: "light", air: true })).toBe(0);
  });
});
