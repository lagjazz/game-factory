// Fighting rules and numbers (kits/web/brawler). Frames are 1/60 s. Pure.
// Hit feel per tier: docs/VFX_AND_COMBAT_JUICE_SPEC.md (hitstop 35–45 / 65–80 / 100–120 / 130–160 ms ...).

export const STEP = 1 / 60;
export const TIERS = {
  // hitstop after docs/VFX_AND_COMBAT_JUICE_SPEC.md's appendix (light 85 ms, heavy 155, finisher 190): long enough to
  // feel the blow land; push is the knockback the struck body slides, easing out
  //           hitstop  hitstun blockstun push(m) trauma fov   flash(s) sparks jitter(m)
  light:         { stop: 5, stun: 19, block: 12, push: 0.32, trauma: 0.2, fov: -0.4, flash: 0.07, sparks: 18, jitter: 0.02 },
  medium:        { stop: 7, stun: 24, block: 15, push: 0.5, trauma: 0.38, fov: -1.4, flash: 0.09, sparks: 28, jitter: 0.03 },
  heavy:         { stop: 9, stun: 29, block: 19, push: 0.8, trauma: 0.6, fov: -2.6, flash: 0.11, sparks: 42, jitter: 0.04 },
  crit_finisher: { stop: 12, stun: 34, block: 22, push: 1.25, trauma: 0.8, fov: -3.8, flash: 0.13, sparks: 60, jitter: 0.045 },
};
// a normal steps into its blow, so it has weight and reaches: metres by tier unless the move sets its own travel
export const LUNGE = { light: 0.15, medium: 0.3, heavy: 0.45, crit_finisher: 0.5 };
// A blow steps in as far as it has to for the fist or foot to end ON the foe, up to this much more than its own lunge
// (metres by tier): thrown from where the foe stood, blows landed with a foot of air before them. Foes step in less.
export const STEP_IN = { light: 0.6, medium: 0.85, heavy: 1.15, crit_finisher: 1.15 };
export const FOE_STEP = 0.35; // share of it a foe gets
const SKIN = 0.1; // metres before the middle of his body at which the knuckles should end up: in the cloth, not through it

/** How far a ground blow carries its fighter: its own lunge, made longer or shorter so that a limb reaching `reach`
 *  metres ends on a foe `gap` metres away. Out of reach even so: its own lunge, no more. */
export function stepIn(move, reach, gap, share = 1) {
  const own = travelOf(move);
  if (gap == null) return own;
  const want = gap - reach - SKIN;
  if (move.kind !== "normal") return own;
  const most = own + (STEP_IN[move.tier] ?? 0) * share;
  return want > most + 0.25 ? own : Math.max(0, Math.min(most, want));
}

// a super stays on whoever it has caught: each of its blows knocks him back a little, and it goes after him
export const CHASE = { speed: 7, far: 3.2 }; // m/s, and metres beyond which it lets him go

/** How far a move carries the body forward up to its last blow. */
export const travelOf = (move) => move.travel ?? (move.kind === "normal" && !move.air ? LUNGE[move.tier] ?? 0 : 0);
// the swing's own tempo (anticipation and follow-through): a heavier blow winds up slower, then hangs at full
// stretch after contact before it comes back, so a heavy never reads like a jab. wind: clip speed before the first
// blow; hold: clip speed for hang seconds of clip after the last blow; 1 elsewhere
export const TEMPO = {
  light: { wind: 1, hold: 0.6, hang: 0.04 },
  medium: { wind: 0.95, hold: 0.6, hang: 0.07 },
  heavy: { wind: 0.9, hold: 0.5, hang: 0.09 },
  crit_finisher: { wind: 0.88, hold: 0.45, hang: 0.1 },
};
// a normal chained out of a blow that landed (LP LP HP) skips its slow wind-up and snaps out, or the light's short
// hitstun would end before the heavy arrives and the chain would never combo
export const LINK_WIND = 1.25;
/** Clip speed at clip time t of a move whose blows run from first[0] to last[1]. Only normals: a special or super
 * cancelled out of a normal must come out at its own speed, or the combo drops. linked: chained from a landed blow. */
export function tempoAt(move, t, first, last, linked = false) {
  const k = move.kind === "normal" ? TEMPO[move.tier] : null;
  if (!k) return 1;
  if (t < first[0]) return linked ? LINK_WIND : k.wind;
  if (t > last[1] && t < last[1] + k.hang) return k.hold;
  return 1;
}
// a blow into the recovery of a move that hit nothing (a whiff) is a punish: it hurts more and stops longer, so
// reading a foe's swing and answering it pays (the spec's 挥空惩罚)
export const PUNISH = { damage: 1.25, stop: 3 };
// a hero this low on health takes less from each blow, so one stray combo does not end the run (低血量减伤)
export const MERCY = { below: 0.25, take: 0.75 };
export const GRAVITY = 20; // m/s², a little floaty, like a fighting game
export const JUMP = { up: 6.8, forward: 3.2 };
export const LAUNCH = { up: 7.2, back: 1.6 };
export const JUGGLES = 3; // hits a launched fighter can still take before it only falls
export const KNOCKDOWN_LIE = 34; // frames on the ground before getting up (foes: a beat-'em-up lets them lie)
// The hero's knockdown. Mocap falls and rises run 2 s each, a fighting game's whole knockdown about one: the hero's
// clips play faster, a button while down skips the lying and rises faster still, and the hero who stands up is
// untouchable for a second (a beat-em-up blink: several foes would knock one straight down again). Foes keep the slow clips and the short wake (8 frames): the room to punish a knockdown.
export const DOWN = { fall: 2.0, rise: 2.2, quick: 2.8, lie: 12, wake: 60, foeWake: 8 };
export const DIZZY = 150; // frames dizzy
export const STUN_DECAY_AFTER = 70; // frames without being hit before the stun gauge drains
export const METER_MAX = 300; // three bars
export const SUPER_FREEZE = 34; // frames the world stops for a super's flash
export const BODY_R = 0.34; // fighters push each other apart at twice this
export const HURT_R = 0.24; // the body's capsule radius, for blows
export const STRIKE_R = { lfist: 0.17, rfist: 0.17, lelbow: 0.18, relbow: 0.18, lknee: 0.19, rknee: 0.19, lfoot: 0.21, rfoot: 0.21 };
export const CORE = 0.2; // a blow still on its way in lands only this near the middle of a body, or at its fullest reach
export const LENIENCY = 0.06; // metres a blow may miss by and still land: top-down spacing is harder to read than side-on
export const DASH = { frames: 14, speed: 7.5, back: 6.5, invuln: 0 };
export const THROW_REACH = 0.95;
export const CANCEL_AFTER = 8; // frames after a blow's window that a cancel is still allowed

/** Damage after combo scaling: full for the first two hits, then 10% less each, never under 30%. */
export const scaled = (damage, comboHits) => Math.round(damage * Math.max(0.3, 1 - 0.1 * Math.max(0, comboHits - 1)));

/** Seeded random numbers (mulberry32): the same seed plays the same fight. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Shortest distance from point p to the vertical segment at (x, y) from z0 to z1. */
export function toCapsule(p, x, y, z0, z1) {
  const z = Math.min(Math.max(p[2], z0), z1);
  return Math.hypot(p[0] - x, p[1] - y, p[2] - z);
}

/** A character-space point (x forward, y left, z up) of a fighter at (x, y, z) facing yaw, scaled. */
export function toWorld(f, p, scale = 1) {
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  return [f.x + (c * p[0] - s * p[1]) * scale, f.y + (s * p[0] + c * p[1]) * scale, f.z + (f.stilts ?? 0) + p[2] * scale];
}
