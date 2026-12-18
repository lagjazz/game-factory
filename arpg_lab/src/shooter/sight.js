// What the player can see and shoot, from the one rule the bullets obey (map.js blockedAt): the sight fan for the
// view's shading (view.js, fog.js) and the eye it is cast from. Do not edit: change game.json instead.
import { THICK, circleAt, crossAt } from "./map.js";
import { MUZZLE } from "./sim.js";

/** The height the player's shots leave from: crouched in cover he fires over it (a peek), so that is his eye. */
export function eyeOf(sim, u) {
  const st = sim.stance(u);
  return st === "crouch" && u.cover ? MUZZLE.peek : MUZZLE[st];
}

/**
 * How far a level shot at height z from (x, y) runs before something stops it, every way round: out[i] for the
 * angle 2*pi*i/out.length (counter-clockwise from +x), at most `reach`. `skip`: a wall the shooter fires over.
 */
export function sightFan(solids, x, y, z, out, reach, skip = null) {
  const near = solids.walls.filter((w) => w !== skip && z < w.top && segNear(w, x, y, reach + THICK));
  const rounds = solids.rounds.filter((c) => Math.hypot(c.x - x, c.y - y) < reach + c.r);
  for (let i = 0; i < out.length; i++) {
    const a = (i / out.length) * Math.PI * 2;
    const [qx, qy] = [x + Math.cos(a) * reach, y + Math.sin(a) * reach];
    let t = 1;
    for (const w of near) {
      const h = crossAt(x, y, qx, qy, w.ax, w.ay, w.bx, w.by, THICK / 2);
      if (h !== null && h < t) t = h;
    }
    for (const c of rounds) {
      const h = circleAt(x, y, qx, qy, c.x, c.y, c.r);
      if (h !== null && h < t) t = h;
    }
    out[i] = t * reach;
  }
  return out;
}

function segNear(w, x, y, r) {
  const [dx, dy] = [w.bx - w.ax, w.by - w.ay];
  const t = Math.max(0, Math.min(1, ((x - w.ax) * dx + (y - w.ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(w.ax + dx * t - x, w.ay + dy * t - y) < r;
}
