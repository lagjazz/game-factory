// Bridges and water in a chapter (game.json level.bridges, level.water). Pure.
//
// The fight is worked out on flat ground: a body's z is its height above the ground under it. A bridge is a hump the
// picture lifts everything by (ground.js), {at: [x, y] its middle, half (metres from the middle to where the slope
// ends, along x), width, rise}. Water is {rect: [x0, y0, x1, y1], z (its surface, below the street)}: a body knocked
// flying off the walk where water lies beyond the edge goes in. A foe is out of the fight; the hero and a boss catch
// the kerb, hurt and wet.
import { speedOf } from "./bump.js";
import { GRAVITY, STEP } from "./rules.js";

const THROWN = new Set(["launched", "knockdown", "hitstun", "ko"]);
const FAST = 2; // m/s: slower than what a wall takes (bump.js), a stagger over the kerb is enough
const REACH = 0.9; // metres past the last footing where the water must lie
const OVER = 0.03; // metres the edge must have held a body back
const TOSS = { out: 3.2, up: 3.4 }; // m/s of a body going over the edge
const DEEP = 1.7; // metres under the surface at which a body is gone
export const SPLASH = { damage: 45 };

/** Height of the ground at (x, y): 0 on the street, the hump of a bridge on it. */
export function heightOf(bridges, x, y) {
  for (const b of bridges ?? []) {
    const dx = x - b.at[0];
    if (Math.abs(dx) >= b.half || Math.abs(y - b.at[1]) > b.width / 2) continue;
    return b.rise * (0.5 + 0.5 * Math.cos((Math.PI * dx) / b.half));
  }
  return 0;
}

/** The water at (x, y), or null. */
export function waterAt(water, x, y) {
  return (water ?? []).find(({ rect: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1) ?? null;
}

/** The ground [x0, y0, x1, y1] with the water cut out of it: the rectangles left to pave. */
export function dryRects(ground, water) {
  let left = [ground];
  for (const { rect: [wx0, wy0, wx1, wy1] } of water ?? []) {
    left = left.flatMap(([x0, y0, x1, y1]) => {
      const [a, b, c, d] = [Math.max(x0, wx0), Math.max(y0, wy0), Math.min(x1, wx1), Math.min(y1, wy1)];
      if (a >= c || b >= d) return [[x0, y0, x1, y1]];
      return [[x0, y0, a, y1], [c, y0, x1, y1], [a, y0, c, b], [a, d, c, y1]].filter((r) => r[2] - r[0] > 1e-6 && r[3] - r[1] > 1e-6);
    });
  }
  return left;
}

/** Where a flying body that the walk's edge put back from `was` to `now` goes into the water: {z, dir} or null. */
export function plunge(water, f, was, now) {
  if (!water?.length || !THROWN.has(f.state) || speedOf(f) < FAST) return null;
  const dx = was[0] - now[0];
  const dy = was[1] - now[1];
  const d = Math.hypot(dx, dy);
  if (d < OVER) return null;
  const dir = [dx / d, dy / d];
  const w = waterAt(water, now[0] + dir[0] * REACH, now[1] + dir[1] * REACH);
  return w && { z: w.z, dir };
}

/** Sends body f over the edge toward the water: from here on only sink() moves it. */
export function goOver(f, { z, dir }, height) {
  f.sunk = { z, dir, wet: false };
  f.x += dir[0] * 0.45;
  f.y += dir[1] * 0.45;
  f.z += height; // the water's own ground is flat: what the bridge lifted him by is now his own height
  Object.assign(f, { px: 0, py: 0, vx: 0, vy: 0, vz: TOSS.up, onGround: false });
}

/** One step of a body going into the water; true on the step it breaks the surface. */
export function sink(f) {
  if (f.drowned || f.hitstop > 0) return false;
  const s = f.sunk;
  const slow = s.wet ? 0.12 : 1;
  f.x += s.dir[0] * TOSS.out * slow * STEP;
  f.y += s.dir[1] * TOSS.out * slow * STEP;
  f.vz = s.wet ? -1.8 : f.vz - GRAVITY * STEP;
  f.z += f.vz * STEP;
  if (f.z < s.z - DEEP) f.drowned = true;
  if (s.wet || f.z > s.z) return false;
  s.wet = true;
  return true;
}
