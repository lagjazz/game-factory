// The solid things of a scene as circles, for the shared world of core/world.js: [x, y, radius, low]. Over low ones spells fly.
import { FlatWorld } from "../../../core/world.js";

export function solids(scene) {
  const out = [];
  for (const w of scene.walls) {
    const long = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), n = Math.max(1, Math.ceil(long / 0.45));
    for (let i = 0; i <= n; i++) { const t = i / n; out.push([w.a[0] + (w.b[0] - w.a[0]) * t, -(w.a[1] + (w.b[1] - w.a[1]) * t), 0.42, w.high[0] + (w.high[1] - w.high[0]) * t < 1.2]); }
  }
  for (const p of scene.posts) out.push([p.at[0], -p.at[1], p.wide * 0.68, false]);
  for (const c of scene.columns) {
    out.push([c.at[0], -c.at[1], c.r * 1.5, c.high < 1.2]);
    for (const [dx, dz, , long] of c.fallen ?? []) out.push([c.at[0] + dx, -(c.at[1] + dz), Math.max(c.r, long * 0.42), true]);
  }
  for (const t of scene.trees) out.push([t.at[0], -t.at[1], t.r * 1.5, false]);
  for (const f of scene.fires) out.push([f.at[0], -f.at[1], 0.42, true]);
  return out;
}
/** Wide open: from wall to wall and a good way beyond the picture. */
export const ARENA = [-17, -8.5, 17, 9.5];
export const worldOf = (scene) => new FlatWorld({ arena: ARENA, circles: solids(scene) });
