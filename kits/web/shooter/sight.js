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
  const near = solids.walls.filter((w) => w !== skip && z < w.top && distance(w, x, y) < reach + THICK);
  const rounds = solids.rounds.filter((c) => Math.hypot(c.x - x, c.y - y) < reach + c.r);
  const n = out.length;
  out.fill(1);
  // each wall is tried only on the rays that can meet it: those between the angles of its ends, widened by its thickness
  const sweep = (from, to, hit) => {
    for (let k = Math.floor((from / TURN) * n); k <= Math.ceil((to / TURN) * n); k++) {
      const i = ((k % n) + n) % n;
      const a = (i / n) * TURN;
      const h = hit(x + Math.cos(a) * reach, y + Math.sin(a) * reach);
      if (h !== null && h < out[i]) out[i] = h;
    }
  };
  for (const w of near) {
    const a = Math.atan2(w.ay - y, w.ax - x);
    let turn = Math.atan2(w.by - y, w.bx - x) - a;
    turn -= TURN * Math.round(turn / TURN);
    const d = distance(w, x, y);
    const wide = d > THICK ? Math.asin(Math.min(1, (THICK * 0.75) / d)) : Math.PI; // standing at the wall: every ray
    const [from, to] = [Math.min(a, a + turn) - wide, Math.max(a, a + turn) + wide];
    sweep(from, Math.min(to, from + TURN * (1 - 1 / n)), (qx, qy) => crossAt(x, y, qx, qy, w.ax, w.ay, w.bx, w.by, THICK / 2));
  }
  for (const c of rounds) sweep(0, TURN * (1 - 1 / n), (qx, qy) => circleAt(x, y, qx, qy, c.x, c.y, c.r));
  for (let i = 0; i < n; i++) out[i] *= reach;
  return out;
}

const TURN = Math.PI * 2;

function distance(w, x, y) {
  const [dx, dy] = [w.bx - w.ax, w.by - w.ay];
  const t = Math.max(0, Math.min(1, ((x - w.ax) * dx + (y - w.ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(w.ax + dx * t - x, w.ay + dy * t - y);
}
