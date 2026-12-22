// A body knocked flying is a weapon: it jostles the foes of its own side it runs into, and a wall stops it hard
// (the juice spec's knockback into others and walls). Pure: the sim calls these each step (sim.js propsAndItems).

export const FAST = 4; // m/s: faster than this a knocked body is flying
const DOWN = new Set(["knockdown", "launched", "ko", "getup"]);
const WALL_STEP = 0.05; // metres the ground's edge must have pushed a body back to count as a wall
// what being run into does to a man: he is jostled, no more. (It floored him once, and one kick felled a whole crowd)
export const BUMP = { damage: 6, tier: "light", on_hit: "stun", kind: "normal", bump: true };
// what a wall does to a flier: a heavy jolt, more damage, a longer stop
export const WALL = { damage: 25, stop: 8, bounce: 0.3 };

/** How fast a body is being carried by a blow (m/s): its flight and its push. */
export function speedOf(f) {
  return Math.hypot((f.vx ?? 0) + (f.px ?? 0), (f.vy ?? 0) + (f.py ?? 0));
}

/** Is f a body knocked flying? */
export function flying(f) {
  return ["launched", "knockdown", "hitstun"].includes(f.state) && speedOf(f) >= FAST;
}

/** The fighters of f's own side that the flying body f runs into and has not bowled over yet this flight. */
export function struckBy(f, fighters, bodyR) {
  if (!flying(f)) return [];
  return fighters.filter((o) => o !== f && o.team === f.team && !DOWN.has(o.state) && !f.bowled?.has(o.id) &&
    Math.abs((o.z ?? 0) - (f.z ?? 0)) < 1.2 && Math.hypot(o.x - f.x, o.y - f.y) < bodyR * 2 + 0.1);
}

/** Did the ground's edge just stop the flying body f (it was at `was`, the edge put it back to `now`)? Once a flight. */
export function splat(f, was, now) {
  return flying(f) && !f.walled && Math.hypot(now[0] - was[0], now[1] - was[1]) > WALL_STEP;
}
