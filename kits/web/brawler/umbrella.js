// The iron-umbrella boss (铁伞老汉, design doc 八): pure rules the sim calls; the view draws the umbrella and the signs.
//
// A fighter with "shield": {"arc": degrees, "breaks": blows, "rest": frames} holds an open umbrella whenever he is
// not attacking or reeling: every blow and fireball from within arc/2 of his front is stopped dead (no damage, no
// stun). Throws go through it, and so do blows from behind. Enough blows in a row (breaks, forgotten after FORGET
// frames without one) batter it down for rest frames.
//
// "phases": [{"below": share of health, "hazard": {"every", "warn", "r", "damage"}}]: below a share a phase starts;
// a phase with a hazard calls a sign down where the hero stands every `every` frames, warned `warn` frames before it
// lands, hurting anyone within r (his own men too).

import { ARMS } from "./arms.js";

const UP_STATES = new Set(["idle", "walk", "run", "crouch", "block", "blockstun"]);
export const FORGET = 120; // frames without a blow on the umbrella before the battering is forgotten
export const SCATTER = 1.0; // metres a sign may land from the hero: stand still and it hits, keep moving and it may not

/** What a landing sign does to whoever it falls on. */
export const SIGN = { kind: "normal", tier: "heavy", guard: "unblockable", on_hit: "knockdown", damage: 60, meter_gain: 0 };

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const GUARDS = new Set(["block", "blockstun", "crouch"]);

/** What f's umbrella does: a boss's is part of him; one carried as a weapon opens only behind a raised guard. */
export function shieldOf(f) {
  return f.def?.shield ?? (f.guarding && GUARDS.has(f.state) ? ARMS[f.arm?.kind]?.shield : null) ?? null;
}

/** Is the umbrella open? */
export function up(f) {
  return !!shieldOf(f) && f.onGround !== false && (f.shieldDown ?? 0) <= 0 && UP_STATES.has(f.state);
}

/** Does the open umbrella stand between him and what comes from `from` (anything with x, y)? */
export function covers(f, from) {
  if (!up(f)) return false;
  const off = Math.abs(wrap(Math.atan2(from.y - f.y, from.x - f.x) - f.yaw));
  return off <= ((shieldOf(f).arc ?? 140) * Math.PI) / 360;
}

/** A blow taken on the umbrella. True when it is battered down by it. */
export function soak(f) {
  const shield = shieldOf(f);
  f.shieldHits = (f.shieldHits ?? 0) + 1;
  f.shieldIdle = 0;
  if (f.shieldHits < (shield.breaks ?? 6)) return false;
  f.shieldHits = 0;
  f.shieldDown = shield.rest ?? 120;
  return true;
}

/** One frame: the umbrella comes back up, old blows are forgotten. */
export function tick(f) {
  if (f.shieldDown > 0) f.shieldDown--;
  f.shieldIdle = (f.shieldIdle ?? 0) + 1;
  if (f.shieldIdle > FORGET) f.shieldHits = 0;
}

/** The phase he is in: 0 until his health falls below the first phase's share. */
export function phaseOf(f) {
  let k = 0;
  (f.def?.phases ?? []).forEach((p, i) => {
    if (f.hp <= f.hpMax * p.below) k = i + 1;
  });
  return k;
}

/** A sign to call down on the hero now, or null: {at, r, damage, fall (the frame it lands), by}. */
export function hazardFor(f, hero, frame, rand) {
  const k = phaseOf(f);
  const hz = k > 0 ? f.def.phases[k - 1].hazard : null;
  if (!hz || !hero || frame - (f.lastHazard ?? -1e9) < hz.every) return null;
  if (hz.kind === "dragon") return pass(hz, hero, f, frame, rand);
  const a = rand() * Math.PI * 2;
  const d = rand() * SCATTER;
  return { at: [hero.x + Math.cos(a) * d, hero.y + Math.sin(a) * d], r: hz.r, damage: hz.damage, fall: frame + hz.warn, by: f };
}

const RUN_UP = 13; // metres from the hero at which the dragon comes into his lane
export const DRAGON = { kind: "normal", tier: "heavy", guard: "unblockable", on_hit: "knockdown", damage: 70, meter_gain: 0 };
const SPEED = 15; // m/s its head flies
const CLEAR = 1.0; // metres off the ground at which a jump clears it

/** The troupe's dragon lantern flown through the fight, down the lane the hero stands in: {dragon, y, dir, from, r, damage,
 *  start (the frame it enters), end, by, done: who it has struck}. A gong tells of it `warn` frames ahead. */
function pass(hz, hero, by, frame, rand) {
  const dir = rand() < 0.5 ? 1 : -1;
  const start = frame + hz.warn;
  return { dragon: true, at: [hero.x, hero.y], y: hero.y, dir, from: hero.x - dir * RUN_UP, r: hz.r, damage: hz.damage, start, fall: start + Math.round((RUN_UP * 2 * 60) / SPEED), by, done: new Set() };
}

/** Where the dragon's head is on `frame` of its pass, or null before and after. */
export function dragonAt(h, frame) {
  return frame < h.start || frame > h.fall ? null : h.from + (h.dir * SPEED * (frame - h.start)) / 60;
}

/** Whom its head strikes on this frame: once each, whoever stands in the lane; a jump clears it, a step aside too. */
export function gored(h, frame, fighters) {
  const x = dragonAt(h, frame);
  if (x == null) return [];
  return fighters.filter((f) => f !== h.by && f.state !== "ko" && !h.done.has(f.id) && Math.abs(f.y - h.y) <= h.r && Math.abs(f.x - x) < 0.9 && f.z < CLEAR);
}

/** Who a landing sign hits: everyone standing within its reach. */
export function falls(h, fighters) {
  return fighters.filter((f) => f.state !== "ko" && Math.hypot(f.x - h.at[0], f.y - h.at[1]) <= h.r);
}
