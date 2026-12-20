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

const UP_STATES = new Set(["idle", "walk", "run", "crouch", "block", "blockstun"]);
export const FORGET = 120; // frames without a blow on the umbrella before the battering is forgotten
export const SCATTER = 1.0; // metres a sign may land from the hero: stand still and it hits, keep moving and it may not

/** What a landing sign does to whoever it falls on. */
export const SIGN = { kind: "normal", tier: "heavy", guard: "unblockable", on_hit: "knockdown", damage: 60, meter_gain: 0 };

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Is the umbrella open? */
export function up(f) {
  return !!f.def?.shield && f.onGround !== false && (f.shieldDown ?? 0) <= 0 && UP_STATES.has(f.state);
}

/** Does the open umbrella stand between him and what comes from `from` (anything with x, y)? */
export function covers(f, from) {
  if (!up(f)) return false;
  const off = Math.abs(wrap(Math.atan2(from.y - f.y, from.x - f.x) - f.yaw));
  return off <= ((f.def.shield.arc ?? 140) * Math.PI) / 360;
}

/** A blow taken on the umbrella. True when it is battered down by it. */
export function soak(f) {
  f.shieldHits = (f.shieldHits ?? 0) + 1;
  f.shieldIdle = 0;
  if (f.shieldHits < (f.def.shield.breaks ?? 6)) return false;
  f.shieldHits = 0;
  f.shieldDown = f.def.shield.rest ?? 120;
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
  const a = rand() * Math.PI * 2;
  const d = rand() * SCATTER;
  return { at: [hero.x + Math.cos(a) * d, hero.y + Math.sin(a) * d], r: hz.r, damage: hz.damage, fall: frame + hz.warn, by: f };
}

/** Who a landing sign hits: everyone standing within its reach. */
export function falls(h, fighters) {
  return fighters.filter((f) => f.state !== "ko" && Math.hypot(f.x - h.at[0], f.y - h.at[1]) <= h.r);
}
