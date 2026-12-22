// A chapter's ground (game.json "level"): where one may walk, and the way through it (kits/web/brawler). Pure.
//
// level.route is the main way, a polyline of [x, y] points (metres, +y north). level.walk is the walkable ground, a
// union of pieces: {route: true, width} a corridor along the route, {path: [[x, y]...], width} another corridor (a
// side lane), {circle: [x, y], r} a plaza, {rect: [x0, y0, x1, y1]} a room or yard. Encounters lie along the route:
// {at, r (how near the hero comes before the group comes for him), enemies / boss, boon, from: [[x, y]...] (the foes'
// posts)}. A group stands at its posts from before it is on screen; nothing holds a fight in (chapter.js).

const seg = (a, b, r) => ({ kind: "seg", ax: a[0], ay: a[1], bx: b[0], by: b[1], r });

/** The fights of a game in order: a chapter's encounters, or an arena's waves. */
export function fightsOf(game) {
  return game.level ? game.level.encounters : game.waves;
}

/** The paved ground under a chapter: {yard: [w, d], center: [x, y]} covering every walk piece, `margin` metres out
 *  (level.margin; wide enough to pave the far bank of a canal). */
export function groundOf(level, margin = level.margin ?? 6) {
  const xs = [];
  const ys = [];
  for (const p of walkOf(level).pieces) {
    if (p.kind === "rect") (xs.push(p.x0, p.x1), ys.push(p.y0, p.y1));
    else if (p.kind === "circle") (xs.push(p.x - p.r, p.x + p.r), ys.push(p.y - p.r, p.y + p.r));
    else (xs.push(Math.min(p.ax, p.bx) - p.r, Math.max(p.ax, p.bx) + p.r), ys.push(Math.min(p.ay, p.by) - p.r, Math.max(p.ay, p.by) + p.r));
  }
  const [x0, x1, y0, y1] = [Math.min(...xs) - margin, Math.max(...xs) + margin, Math.min(...ys) - margin, Math.max(...ys) + margin];
  return { yard: [x1 - x0, y1 - y0], center: [(x0 + x1) / 2, (y0 + y1) / 2] };
}

/** The walkable pieces of a level, ready for insideWalk / clampWalk. */
export function walkOf(level) {
  const pieces = [];
  const lane = (pts, width) => {
    for (let i = 0; i + 1 < pts.length; i++) pieces.push(seg(pts[i], pts[i + 1], width / 2));
  };
  for (const w of level.walk ?? [{ route: true, width: 8 }]) {
    if (w.route) lane(level.route, w.width);
    else if (w.path) lane(w.path, w.width);
    else if (w.circle) pieces.push({ kind: "circle", x: w.circle[0], y: w.circle[1], r: w.r });
    else if (w.rect) {
      const [x0, y0, x1, y1] = w.rect;
      pieces.push({ kind: "rect", x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
    }
  }
  return { kind: "walk", pieces };
}

/** The point of a piece nearest (x, y), `margin` in from its edge, and how far that is. */
function nearestIn(p, x, y, margin) {
  if (p.kind === "rect") {
    const cx = Math.max(p.x0 + margin, Math.min(p.x1 - margin, x));
    const cy = Math.max(p.y0 + margin, Math.min(p.y1 - margin, y));
    return [cx, cy, Math.hypot(x - cx, y - cy)];
  }
  let cx = p.x;
  let cy = p.y;
  if (p.kind === "seg") {
    const dx = p.bx - p.ax;
    const dy = p.by - p.ay;
    const t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (y - p.ay) * dy) / (dx * dx + dy * dy || 1)));
    cx = p.ax + dx * t;
    cy = p.ay + dy * t;
  }
  const r = Math.max(0, p.r - margin);
  const d = Math.hypot(x - cx, y - cy);
  if (d <= r) return [x, y, 0];
  return [cx + ((x - cx) / d) * r, cy + ((y - cy) / d) * r, d - r];
}

/** Is (x, y) on the walk, at least `margin` in from its edge? */
export function insideWalk(walk, x, y, margin = 0) {
  return walk.pieces.some((p) => nearestIn(p, x, y, margin)[2] === 0);
}

/** (x, y) pulled onto the walk, `margin` in from the nearest edge (unchanged when already on it). */
export function clampWalk(walk, x, y, margin = 0) {
  let best = null;
  for (const p of walk.pieces) {
    const n = nearestIn(p, x, y, margin);
    if (n[2] === 0) return [x, y];
    if (!best || n[2] < best[2]) best = n;
  }
  return best ? [best[0], best[1]] : [x, y];
}

/** How far (x, y) lies off the walk (0 when on it). */
export function offWalk(walk, x, y) {
  return Math.min(...walk.pieces.map((p) => nearestIn(p, x, y, 0)[2]));
}

const SPREAD = 5; // metres past a group's spot that its foes stand, when the encounter names no posts

/** Where an encounter's n foes stand: its own `from` points, else spread over the side away from the hero, a few
 *  metres past its spot, on the walk. */
export function postsOf(walk, enc, hero, n) {
  if (enc.from?.length) return Array.from({ length: n }, (_, i) => enc.from[i % enc.from.length].slice(0, 2));
  const [ax, ay] = enc.at;
  const away = Math.atan2(ay - hero[1], ax - hero[0]);
  const d = SPREAD;
  return Array.from({ length: n }, (_, i) => {
    const k = Math.max(-1.4, Math.min(1.4, (i - (n - 1) / 2) * 0.55));
    return clampWalk(walk, ax + Math.cos(away + k) * d, ay + Math.sin(away + k) * d, 0.6);
  });
}

/** Distance along the route of the point nearest (x, y), and the route's segment lengths. */
function along(route, x, y) {
  let best = { s: 0, d: Infinity };
  let s0 = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    const [ax, ay] = route[i];
    const [bx, by] = route[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (len * len || 1)));
    const d = Math.hypot(x - (ax + (bx - ax) * t), y - (ay + (by - ay) * t));
    if (d < best.d) best = { s: s0 + len * t, d };
    s0 += len;
  }
  return best.s;
}

/** The route point at distance s along it. */
export function pointAt(route, s) {
  let left = s;
  for (let i = 0; i + 1 < route.length; i++) {
    const [ax, ay] = route[i];
    const [bx, by] = route[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (left <= len || i + 2 === route.length) {
      const t = len ? Math.max(0, Math.min(1, left / len)) : 0;
      return [ax + (bx - ax) * t, ay + (by - ay) * t];
    }
    left -= len;
  }
  return route[0].slice(0, 2);
}

/** Where to head from `pos` to reach `goal` by the route: `ahead` metres on along it, never past the goal's point;
 *  at the goal's point, the goal itself (it may lie off the route, in a side room). */
export function routeTarget(level, pos, goal, ahead = 4) {
  const sp = along(level.route, pos[0], pos[1]);
  const sg = along(level.route, goal[0], goal[1]);
  if (sp >= sg - 0.5) return goal.slice(0, 2);
  return pointAt(level.route, Math.min(sp + ahead, sg));
}

/** The route's whole length, metres. */
export function routeLength(route) {
  let s = 0;
  for (let i = 0; i + 1 < route.length; i++) s += Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]);
  return s;
}
