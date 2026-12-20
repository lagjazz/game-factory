// The made-up fighters and helpers the brawler sim tests share.
import { BrawlSim } from "../brawler/sim.js";

// A made-up fighter: every attack clip reaches its fist straight out to `reach` over its blow window.
export const FPS = 30;
export function clip(duration, hits = [], { crouch = false } = {}) {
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
export const blow = (a, b, limb = "rfist", reach = 0.85, low = false) => ({ window: [a, b], limb, reach, low });
export function fakeChar(name) {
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
export const N = (o) => ({ kind: "normal", tier: "light", guard: "high", on_hit: "stun", cancel: ["normal", "special", "super"], ...o });
export const MOVES = {
  jab: N({ clip: "jab", input: "LP", damage: 30 }),
  hook: N({ clip: "hook", input: "HP", damage: 75, tier: "medium", cancel: ["special", "super"] }),
  low_jab: N({ clip: "low_jab", input: "2LP", damage: 25, guard: "mid" }),
  low_upper: N({ clip: "low_upper", input: "2HP", damage: 80, tier: "medium", guard: "mid", on_hit: "launch", cancel: ["special", "super"] }),
  sweep: N({ clip: "sweep", input: "2HK", damage: 90, tier: "heavy", guard: "low", on_hit: "knockdown", cancel: [] }),
  jump_kick: N({ clip: "jump_kick", input: "j.HK", damage: 70, tier: "medium", guard: "overhead", cancel: [] }),
  palm: { clip: "palm", input: "236P", kind: "special", assist: "5", damage: 80, tier: "medium", guard: "mid", on_hit: "stun", chip: 0.25,
    projectile: { speed: 9, range: 14, damage: 80, size: 0.38, look: "tide" }, ex: { damage: 100, projectile: { look: "ember", speed: 14, damage: 100 } } },
  rise: { clip: "rise", input: "623P", kind: "special", assist: "6", damage: 110, tier: "heavy", guard: "mid", on_hit: "launch", invuln: [0, 0.3], rise: 1.4, travel: 0.8,
    ex: { damage: 150, invuln: [0, 0.5] } },
  wheel: { clip: "wheel", input: "214K", kind: "special", assist: "4", damage: 100, tier: "heavy", guard: "high", on_hit: "knockdown", travel: 2.5 },
  rush: { clip: "rush", input: "236236P", kind: "super", assist: "2", damage: 45, tier: "heavy", guard: "mid", on_hit: "stun", meter: 100, then: "finish" },
  finish: { clip: "finish", kind: "follow", damage: 120, tier: "crit_finisher", guard: "mid", on_hit: "launch" },
  toss: { clip: "throw", input: "LP+LK", kind: "throw", damage: 100, tier: "heavy", guard: "unblockable", on_hit: "knockdown" },
};
export const GAME = {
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
export const CHARS = { a: fakeChar("a"), b: fakeChar("b") };

/** A sim with the player at the centre facing +x and one still dummy `gap` metres ahead. */
export function duel(gap = 1.0, opts = {}) {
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
export const idle = {};
export const press = (b, extra = {}) => ({ pressed: [b], ...extra });
export function run(sim, n, c = idle) {
  const out = [];
  for (let i = 0; i < n; i++) {
    sim.step(typeof c === "function" ? c(i) : c);
    out.push(...sim.drain());
  }
  return out;
}
/** Stick sweeps on the ground plane for a fighter facing +x: digit -> (sx, sy). */
export const STICK = { 5: [0, 0], 6: [1, 0], 4: [-1, 0], 2: [0, -1], 8: [0, 1], 3: [0.7, -0.7], 1: [-0.7, -0.7], 9: [0.7, 0.7], 7: [-0.7, 0.7] };
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const motion = (digits, button) => [...digits].map((d, i) => ({ sx: STICK[d][0], sy: STICK[d][1], pressed: i === digits.length - 1 ? [button] : [] }));
