// Enemy decisions, and a bot that plays the hero for tests.
import { angleTo } from "./sim.js";

const MAX_ATTACKERS = 2; // the rest circle, so a fight is readable

function reach(f, move) {
  return f.char.clips[move.clip].reach;
}

export function think(sim, f) {
  const p = sim.player;
  const b = f.brain;
  b.press = null;
  b.face = null;
  b.pace = 1;
  if (f.state === "dead" || p.hp <= 0) return {};
  const dx = p.x - f.x;
  const dy = p.y - f.y;
  const d = Math.hypot(dx, dy);
  if (!b.awake) {
    if (d > (f.def.aggro ?? 9) && f.hp === f.def.hp) return {};
    b.awake = true;
    sim.events.push({ type: "alert", f });
  }
  const ux = dx / (d || 1);
  const uy = dy / (d || 1);
  b.face = Math.atan2(dy, dx);
  if (f.state !== "idle" && f.state !== "run") return {};
  const level = !sim.world.side || Math.abs(p.z - f.z) < 1.2;
  b.move ??= f.def.attacks[Math.floor(sim.random() * f.def.attacks.length)];
  const near = reach(f, b.move) * 0.8;
  const others = sim.alive("enemy").filter((e) => e !== f && e.state === "attack").length;
  if (f.cooldown <= 0 && others < (sim.game.level.maxAttackers ?? MAX_ATTACKERS) && d < 5) {
    if (d <= near && level) {
      f.cooldown = (f.def.cooldown ?? 1.4) * (0.7 + sim.random() * 0.6);
      sim.attack(f, b.move);
      b.move = null;
      return {};
    }
    return go(sim, f, ux, uy);
  }
  if (d > 3.4) return go(sim, f, ux, uy);
  b.pace = 0.5;
  if (d < 2.2) return go(sim, f, -ux, -uy);
  if (sim.world.side) return {};
  b.turn ??= sim.random() < 0.5 ? 1 : -1;
  return { mx: -uy * b.turn, my: ux * b.turn };
}

function go(sim, f, mx, my) {
  if (sim.world.side && !sim.world.safeAhead(f, Math.sign(mx))) return {};
  return { mx, my };
}

// Plays like a careful beginner. Used by `gf web-check` to prove the level can be finished.
export function bot(sim) {
  const p = sim.player;
  const foes = sim.alive("enemy").map((e) => ({ e, d: Math.hypot(e.x - p.x, e.y - p.y) })).sort((a, b) => a.d - b.d);
  const near = foes[0];
  const side = sim.world.side;
  const threat = foes.find((o) => o.e.state === "attack" && o.d < 2.6 && o.e.t < o.e.char.clips[o.e.clip].window[1]);
  if (threat) {
    const left = threat.e.char.clips[threat.e.clip].window[0] - threat.e.t;
    if (left < 0.18 && sim.random() < 0.09) {
      const a = angleTo(threat.e, p) + (side ? 0 : 0.9);
      return { mx: Math.cos(a), my: Math.sin(a), dodge: true };
    }
  }
  const first = sim.game.fighters[p.type].attacks[0];
  if (near && near.d < reach(p, first) * 0.85 && (!side || Math.abs(near.e.z - p.z) < 1.2)) {
    return { attack: sim.random() < 0.2, heavy: near.e.state === "hurt" && sim.random() < 0.01 };
  }
  if (side) {
    const goal = near && near.d < 14 ? near.e.x : sim.game.level.goal + 0.5;
    const dir = Math.sign(goal - p.x) || 1;
    const jump = p.onGround && (!sim.world.safeAhead(p, dir, 0.25) || sim.world.wallAhead(p, dir));
    return { mx: dir, my: 0, jump };
  }
  if (!near) return {};
  return route(sim, p, near.e);
}

// Straight at the target; when a wall stops that, slide sideways for a moment.
function route(sim, p, e) {
  const b = p.brain;
  const a = angleTo(p, e);
  if (b.lastT === undefined || sim.time - b.lastT > 0.4) {
    const moved = b.lastT === undefined ? 9 : Math.hypot(p.x - b.lx, p.y - b.ly);
    if (moved < 0.4 && p.state === "run") {
      b.detour = sim.time + 0.9;
      b.side = -(b.side ?? 1);
    }
    Object.assign(b, { lastT: sim.time, lx: p.x, ly: p.y });
  }
  const turned = b.detour > sim.time ? a + (b.side * Math.PI) / 2 : a;
  return { mx: Math.cos(turned), my: Math.sin(turned) };
}
