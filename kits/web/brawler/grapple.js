// Throws up close (kits/web/brawler). Pure: the sim calls these.
//
// A guard takes a rush whole, and the man who rushed is left OPEN: staggered for a second, a punch away from being
// thrown. The throw is a pair of clips captured together (clip "throw" marked "pair", clip "thrown" on whoever is
// thrown): he is taken hold of, turned under, goes over the shoulder and is slammed down on the other side. While it
// runs the sim puts both bodies where the pair had them, on one clock, and nobody can cut in.
// A fighter without the pair is thrown the short way (sim.js thrown).

import { THROW_REACH, wrap } from "./rules.js";

export const LONG = 1.4; // metres: a special that carries its man this far is a rush
export const OPEN = { frames: 66, reach: 1.95, hero: 8 }; // how long he stands open, how far off he can be taken hold of, the guard's own stun
const HOLD_IN = 0.16; // seconds in which the two slide from where they stood onto the pair's places
const TALL = 1.05; // the pair was captured on somebody a little shorter

// The pair's places, every 4 frames of the capture (30 a second) from its first frame: [thrower ahead, left, thrown ahead, left] in metres, seen
// from where the thrower stood, ahead being toward the other man
const PLACES = [
  [0, 0, 1.16, 0.15], [0.27, -0.05, 1.24, 0.13], [0.56, -0.1, 1.36, 0.12], [0.75, -0.15, 1.46, 0.15], [0.84, -0.19, 1.47, 0.22], [0.87, -0.19, 1.42, 0.24], [0.83, -0.19, 1.3, 0.24],
  [0.78, -0.18, 1.11, 0.28], [0.78, -0.15, 0.85, 0.37], [0.82, -0.15, 0.56, 0.51], [0.88, -0.16, 0.34, 0.59], [0.97, -0.18, 0.16, 0.66], [1.07, -0.25, -0.02, 0.75],
  [1.12, -0.29, -0.17, 0.71], [1.12, -0.28, -0.2, 0.69], [1.11, -0.25, -0.18, 0.7], [1.09, -0.17, -0.17, 0.71], [0.98, 0, -0.16, 0.71], [0.89, 0.07, -0.16, 0.71],
];
const TURNED = { thrower: (139 * Math.PI) / 180, thrown: (-33 * Math.PI) / 180 }; // how far each clip leaves its man turned from where it began

export const isLunge = (m) => m?.kind === "special" && !m.projectile && (m.travel ?? 0) >= LONG;

/** Is f standing open after a rush that was blocked? */
export const isOpen = (f) => (f.open ?? 0) > 0 && f.state === "hitstun";

/** A guard has taken att's rush: he reels back a step and stands open. */
export function leaveOpen(sim, att, dir) {
  att.move = null;
  att.air = false;
  att.z = 0;
  att.onGround = true;
  att.open = att.stunFrames = OPEN.frames;
  att.comboHits = 0;
  att.px = -Math.cos(dir) * 2.4;
  att.py = -Math.sin(dir) * 2.4;
  sim.setState(att, "hitstun", "hurt_heavy");
  att.t = 0.1;
  sim.events.push({ type: "open", f: att, frame: sim.frame });
}

/** How far f may be from o to take hold of him now; 0 when he cannot be thrown. */
export function graspOf(f, o, move, free) {
  if (!o.onGround || o.stilts || o.invuln > 0) return 0;
  const reach = (move.reach ?? THROW_REACH) * f.scale + 0.25;
  if (isOpen(o)) return Math.max(reach, OPEN.reach);
  if (o.state === "attack") return o.mt < 6 || o.blocked ? reach : 0; // before his blow, or after it was guarded
  return free.has(o.state) || o.state === "dash" || o.state === "dizzy" ? reach : 0;
}

/** Whom a punch would throw now, for the hands (sim.js) and the picture (hud.js): {o, open} or null. */
export function throwable(sim, f) {
  const key = Object.keys(f.moves).find((k) => f.moves[k].kind === "throw");
  if (!key) return null;
  const o = sim.throwVictim(f, f.moves[key]);
  return o ? { o, key, open: isOpen(o) } : null;
}

/** Take hold of o for the throw f has just begun, if the two have the pair. */
export function takeHold(sim, f, o) {
  if (!f.row.pair || !o?.char.clips.thrown) return false;
  if (o.arm) sim.lose(o);
  const yaw = Math.atan2(o.y - f.y, o.x - f.x);
  const gap = Math.hypot(o.x - f.x, o.y - f.y);
  // the pair stands where the thrown man stands: the thrower steps up to him
  const k = f.scale * TALL;
  const back = Math.min(gap, PLACES[0][2] * k);
  f.yaw = yaw;
  f.holding = { id: o.id, yaw, x: o.x - Math.cos(yaw) * back, y: o.y - Math.sin(yaw) * back, k, from: [f.x, f.y, o.x, o.y], done: false };
  Object.assign(o, { px: 0, py: 0, vx: 0, vy: 0, z: 0, move: null, open: 0, guarding: false, crouch: false, yaw: wrap(yaw + Math.PI), heldBy: f.id });
  sim.setState(o, "held", "thrown");
  o.t = 0;
  return true;
}

const heldBy = (sim, f) => sim.fighters.find((o) => o.id === f.holding?.id);

/** One step of the throw: both bodies to their places at the thrower's clip time. */
export function carry(sim, f) {
  const h = f.holding;
  const o = heldBy(sim, f);
  if (!o) return void (f.holding = null);
  const row = f.row;
  const at = Math.min(1, f.t / row.duration) * (PLACES.length - 1);
  const i = Math.min(PLACES.length - 2, Math.floor(at));
  const p = PLACES[i].map((v, n) => (v + (PLACES[i + 1][n] - v) * (at - i)) * h.k);
  const [c, s] = [Math.cos(h.yaw), Math.sin(h.yaw)];
  const spot = [h.x + c * p[0] - s * p[1], h.y + s * p[0] + c * p[1], h.x + c * p[2] - s * p[3], h.y + s * p[2] + c * p[3]];
  const k = Math.min(1, f.t / HOLD_IN);
  const [fx, fy, ox, oy] = spot.map((v, n) => h.from[n] + (v - h.from[n]) * k * (2 - k));
  Object.assign(f, { x: fx, y: fy });
  if (o.state === "held" || !h.done) Object.assign(o, { x: ox, y: oy, t: f.t });
}

/** The slam, when it comes: with the step's other blows, after everyone has moved, so both freeze alike. */
export function strikeDown(sim, f) {
  const h = f.holding;
  const o = heldBy(sim, f);
  if (!o || h.done || f.t < f.row.hits[0].window[0]) return;
  h.done = true;
  sim.slam(f, o, f.move);
}

/** A body the clip has turned round is turned round for good; the drawing keeps it still through the change (fighters.js). */
function turn(f, by) {
  f.yaw = wrap(f.yaw + by);
  f.wasYaw = f.yaw;
  f.spun = { by, n: (f.spun?.n ?? 0) + 1 };
}

/** The throw is over: the thrower faces the man on the ground, who lies there a while (sim.js "knockdown"). */
export function letGo(sim, f) {
  const o = heldBy(sim, f);
  f.holding = null;
  turn(f, TURNED.thrower);
  f.invuln = 24; // a moment to look up before the next man
  if (o?.state !== "held") return;
  o.heldBy = null;
  o.lying = true;
  sim.setState(o, "knockdown"); // as he lies, in the clip that put him there
}

/** He gets up from where a throw laid him. */
export function riseFrom(o) {
  if (!o.lying) return;
  o.lying = false;
  turn(o, TURNED.thrown);
}
