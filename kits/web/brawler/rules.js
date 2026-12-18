// Fighting rules and numbers (kits/web/brawler). Frames are 1/60 s. Pure.
// Hit feel per tier: docs/VFX_AND_COMBAT_JUICE_SPEC.md (hitstop 35–45 / 65–80 / 100–120 / 130–160 ms ...).

export const STEP = 1 / 60;
export const TIERS = {
  //           hitstop  hitstun blockstun push(m) trauma fov   flash(s) sparks jitter(m)
  light:         { stop: 3, stun: 13, block: 9, push: 0.32, trauma: 0.15, fov: 0, flash: 0.055, sparks: 14, jitter: 0.015 },
  medium:        { stop: 5, stun: 17, block: 12, push: 0.5, trauma: 0.32, fov: -1.0, flash: 0.075, sparks: 22, jitter: 0.025 },
  heavy:         { stop: 7, stun: 21, block: 15, push: 0.8, trauma: 0.55, fov: -2.2, flash: 0.09, sparks: 34, jitter: 0.035 },
  crit_finisher: { stop: 9, stun: 26, block: 18, push: 1.25, trauma: 0.75, fov: -3.5, flash: 0.11, sparks: 52, jitter: 0.04 },
};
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
export const HURT_R = 0.3; // the body's capsule radius, for blows
export const STRIKE_R = { lfist: 0.17, rfist: 0.17, lelbow: 0.18, relbow: 0.18, lknee: 0.19, rknee: 0.19, lfoot: 0.21, rfoot: 0.21 };
export const LENIENCY = 0.1; // metres a blow may miss by and still land: top-down spacing is harder to read than side-on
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
  return [f.x + (c * p[0] - s * p[1]) * scale, f.y + (s * p[0] + c * p[1]) * scale, f.z + p[2] * scale];
}
