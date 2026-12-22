// Props that break: a crate, a barrel, a stool in the street, marked in the arena's props with
// "break": {hp, r, h, drop}. A blow takes hp off; at none it bursts (the view hides it and throws its pieces). A body
// knocked flying through one smashes it whatever its hp. "drop": "bun" leaves a bun on the ground that heals the hero
// who walks over it, the street brawler's roast chicken. "boom": {r, damage}: a gas bottle, it goes up (sim.js blast).

const FAST = 4; // m/s: a body moving faster than this smashes what it runs into
const BUN = { heal: 0.25, reach: 0.7 }; // a share of full health; how near the hero must come
const PUSH = 0.02; // metres of room left between a body and a prop
const OVER = 0.4; // a punch at chest height still smashes the top of a waist-high crate

/** The props of arena that break, in order: {prop (its index in arena.props), x, y, r, h, hp, max, drop, broken}. */
export function breakablesOf(arena) {
  return (arena?.props ?? []).flatMap((p, prop) => {
    if (!p.break) return [];
    const { hp = 30, r = 0.5, h = 1, drop = null, boom = null } = p.break;
    return [{ prop, x: p.at[0], y: p.at[1], r, h, hp, max: hp, drop, boom, broken: false }];
  });
}

/** Unbroken props that a fist or foot at p (radius r) touches. */
export function struck(list, p, r) {
  return list.filter((b) => !b.broken && p[2] <= b.h + r + OVER && Math.hypot(p[0] - b.x, p[1] - b.y) <= b.r + r);
}

/** Moves a body standing in an unbroken prop out of it, the shortest way. */
export function pushOut(list, f, bodyR) {
  for (const b of list) {
    if (b.broken || f.z > b.h) continue;
    const dx = f.x - b.x;
    const dy = f.y - b.y;
    const d = Math.hypot(dx, dy);
    const need = b.r + bodyR + PUSH;
    if (d >= need) continue;
    const [ux, uy] = d > 1e-6 ? [dx / d, dy / d] : [1, 0];
    f.x = b.x + ux * need;
    f.y = b.y + uy * need;
  }
}

/** Unbroken props a body knocked flying (launched, falling, or pushed hard) runs into. */
export function bumpInto(list, f, bodyR) {
  const speed = Math.hypot((f.vx ?? 0) + (f.px ?? 0), (f.vy ?? 0) + (f.py ?? 0));
  if (speed < FAST || !["launched", "knockdown", "hitstun", "ko"].includes(f.state)) return [];
  return list.filter((b) => !b.broken && f.z <= b.h && Math.hypot(f.x - b.x, f.y - b.y) < b.r + bodyR);
}

/** Takes damage off b; true if that broke it. */
export function damage(b, amount) {
  if (b.broken) return false;
  b.hp = Math.max(0, b.hp - amount);
  b.broken = b.hp <= 0;
  return b.broken;
}

/** What a broken prop leaves: a bun to eat, or nothing. */
export function dropOf(b) {
  return b.drop === "bun" ? { x: b.x, y: b.y, heal: BUN.heal, kind: "bun" } : null;
}

/** The item the hero stands on, if any. */
export function underFoot(items, f) {
  return items.find((it) => Math.hypot(it.x - f.x, it.y - f.y) < BUN.reach) ?? null;
}

/** Heals f by the item's share of full health, never past full. */
export function eat(f, item) {
  f.hp = Math.min(f.hpMax, f.hp + Math.round(f.hpMax * item.heal));
}
