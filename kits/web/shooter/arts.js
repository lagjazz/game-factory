// What the machines' bosses can do beyond shooting. A unit lists its "arts"; each announces itself (a ring on the floor, a
// glow, a sound) long enough to get out of the way, because a boss is beaten by reading him:
//   {kind: "stomp", every, warn, r, damage, reach}      the floor under him, when one stands too near
//   {kind: "strike", every, warn, r, damage, n, wide}   n places round where one stands now, one after another
//   {kind: "beams", n, len, turn, damage, on, off}      beams that sweep round him: low cover shelters one who crouches
//   {kind: "blink", every}                              gone, and there again behind other cover
//   {kind: "dive", every, under, warn, r, damage}       into the ground, and up again under one's feet
//   {kind: "ward"}                                      nothing hurts him while a "node" of his fight stands
// "below": only once his health is under this share. Do not edit: change game.json instead.
import { blockedAt, pushOut, segDistance } from "./map.js";
import { near } from "./ai.js";

const BEAM_HIGH = 0.98; // metres: over one who crouches behind low cover
const BEAM_AGAIN = 0.55;
const DIVE_SPEED = 6.5;

/** What is left of a hurt once wards, domes and the ground a digger hides in have had their share. */
export function softened(sim, o, damage) {
  if (o.dived) return 0;
  if (o.side === "us" && sim.domes?.some((d) => near(d, o.x, o.y) < d.r)) return 0;
  if (warded(sim, o)) {
    if (sim.time - (o.wardAt ?? -9) > 0.25) sim.events.push({ type: "warded", u: o });
    o.wardAt = sim.time;
    return 0;
  }
  return damage;
}

export const warded = (sim, o) => Boolean(o.def.arts?.some((a) => a.kind === "ward")) && sim.units.some((n) => n.alive && n.def.node && n.fight === o.fight);

/** The rotating beams of u now: [{from, to, z}] ([] when off). `warn`: they are about to come. */
export function beamsOf(sim, u) {
  const a = u.def.arts?.find((x) => x.kind === "beams");
  if (!a || !u.alive || !u.alert || u.stun > 0 || (a.below && u.hp > u.def.hp * a.below)) return { beams: [], warn: false };
  const t = (sim.time - (u.alertAt ?? 0)) % (a.on + a.off);
  const live = t >= a.off;
  if (t < a.off - 1) return { beams: [], warn: false };
  const turn = (u.beamYaw ??= 0);
  const beams = Array.from({ length: a.n }, (_, i) => {
    const yaw = turn + (i / a.n) * Math.PI * 2;
    const from = [u.x + Math.cos(yaw) * u.r, u.y + Math.sin(yaw) * u.r];
    const far = [u.x + Math.cos(yaw) * a.len, u.y + Math.sin(yaw) * a.len];
    const hit = blockedAt(sim.solids, ...from, 1.6, ...far, 1.6); // walls stop it; over low cover it goes
    const k = hit ? hit.t : 1;
    return { from, to: [from[0] + (far[0] - from[0]) * k, from[1] + (far[1] - from[1]) * k], live, damage: a.damage };
  });
  return { beams, warn: !live };
}

export function artsStep(sim, dt) {
  sim.rings = sim.rings.filter((r) => !landed(sim, r));
  if (sim.domes?.length) sim.domes = sim.domes.filter((d) => d.until > sim.time);
  for (const u of sim.units) {
    if (u.stun > 0) u.stun -= dt;
    if (!u.alive || !u.def.arts || !u.alert || u.stun > 0) continue;
    for (const [i, a] of u.def.arts.entries()) {
      if (a.below && u.hp > u.def.hp * a.below) continue;
      ART[a.kind]?.(sim, u, a, (u.arts ??= {})[i] ??= { next: sim.time + (a.first ?? a.every ?? 0) * 0.6 }, dt);
    }
  }
}

/** A blow whose time has come. */
function landed(sim, r) {
  if (sim.time < r.at) return false;
  const by = r.by?.alive ? r.by : null;
  sim.explode([r.x, r.y, 0.5], r.r, r.damage, by ?? r.by, true, r.what);
  return true;
}

const ring = (sim, u, x, y, a, wait, what = "blow") => {
  sim.rings.push({ x, y, r: a.r, damage: a.damage, from: sim.time, at: sim.time + wait, by: u, what });
};
const angry = (u) => (u.angry ? 0.7 : 1); // seconds between blows shrink

const ART = {
  stomp(sim, u, a, s) {
    const p = foe(sim, u);
    if (!p || sim.time < s.next || near(u, p.x, p.y) > a.reach) return;
    s.next = sim.time + a.every * angry(u);
    u.stompAt = sim.time; // the picture: he lifts a foot
    u.rooted = sim.time + a.warn + 0.25;
    ring(sim, u, u.x, u.y, a, a.warn, "stomp");
    sim.events.push({ type: "wind", u, art: "stomp" });
  },
  strike(sim, u, a, s) {
    const p = foe(sim, u);
    if (!p || sim.time < s.next || warded(sim, u)) return;
    s.next = sim.time + a.every * angry(u);
    for (let i = 0; i < (a.n ?? 1); i++) {
      const turn = sim.fate() * Math.PI * 2;
      const wide = i ? a.wide ?? 3 : 0; // the first is meant for him, the rest cut off his way out
      const [x, y] = pushOut(sim.solids, p.x + p.vx * 0.35 + Math.cos(turn) * wide, p.y + p.vy * 0.35 + Math.sin(turn) * wide, 0.3);
      ring(sim, u, x, y, a, a.warn + i * (a.gap ?? 0.22), a.what ?? "blow");
    }
    sim.events.push({ type: "wind", u, art: "strike" });
  },
  beams(sim, u, a, s, dt) {
    u.beamYaw = (u.beamYaw ?? 0) + (a.turn * Math.PI * dt * (u.angry ? 1.3 : 1)) / 180;
    const { beams } = beamsOf(sim, u);
    const on = beams.some((b) => b.live);
    if (on && !u.beamsOn) sim.events.push({ type: "wind", u, art: "beams" });
    u.beamsOn = on;
    if (!on) return;
    for (const o of sim.foesOf(u)) {
      if (sim.time - (o.beamAt ?? -9) < BEAM_AGAIN || o.roll > 0) continue;
      const b = beams.find((x) => segDistance(...x.from, ...x.to, o.x, o.y).d < o.r + 0.15);
      if (!b) continue;
      const low = blockedAt(sim.solids, u.x, u.y, 1.6, o.x, o.y, BEAM_HIGH);
      if (low && sim.stance(o) === "crouch") continue; // it goes over him
      o.beamAt = sim.time;
      sim.hurt(o, a.damage, u, { name: "beam" });
      sim.events.push({ type: "zap", u: o, at: [o.x, o.y] });
    }
  },
  blink(sim, u, a, s) {
    const p = foe(sim, u);
    if (!p) return;
    const soon = u.hurtAt > (s.was ?? -9) + 1.6 && sim.time - u.hurtAt < 0.2; // hit: he does not wait for his turn
    if (sim.time < s.next && !soon) return;
    s.next = sim.time + a.every * angry(u);
    s.was = sim.time;
    const [x0, y0, x1, y1] = u.fight?.zone ?? sim.game.map.size;
    const spots = sim.spots.filter((q) => q.x > x0 && q.x < x1 && q.y > y0 && q.y < y1 && near(p, q.x, q.y) > 7 && near(p, q.x, q.y) < 17 && near(u, q.x, q.y) > 5);
    const to = spots[Math.floor(sim.fate() * spots.length)];
    if (!to) return;
    sim.events.push({ type: "blink", u, from: [u.x, u.y], to: [to.x, to.y] });
    [u.x, u.y] = [to.x, to.y];
    Object.assign(u.brain, { move: null, spot: null, phase: "shoot", until: sim.time + 1.8 });
    u.blinkAt = sim.time;
  },
  dive(sim, u, a, s) {
    const p = foe(sim, u);
    if (!u.dived) {
      if (!p || sim.time < s.next) return;
      u.dived = true;
      s.up = sim.time + a.under;
      s.marked = false;
      u.brain.move = null;
      return void sim.events.push({ type: "dive", u, at: [u.x, u.y], down: true });
    }
    // under the floor straight towards him; the last moment he keeps still, and the floor shows where
    if (!s.marked && p) {
      const d = near(u, p.x, p.y) || 1;
      const v = Math.min(DIVE_SPEED / 60, d);
      [u.x, u.y] = pushOut(sim.solids, u.x + ((p.x - u.x) / d) * v, u.y + ((p.y - u.y) / d) * v, u.r);
    }
    if (!s.marked && sim.time >= s.up - a.warn) {
      s.marked = true;
      ring(sim, u, u.x, u.y, a, a.warn, "burst");
    }
    if (sim.time < s.up) return;
    u.dived = false;
    s.next = sim.time + a.every * angry(u);
    sim.events.push({ type: "dive", u, at: [u.x, u.y], down: false });
  },
};

function foe(sim, u) {
  const p = sim.player;
  if (u.side === p.side || !p.alive) return null;
  return p;
}
