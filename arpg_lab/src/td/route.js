import { seeded } from "../core/sim.js";

// A road as a line of points in metres: where is something that has driven `d` metres?
export class Route {
  constructor(points) {
    this.points = points;
    this.legs = [];
    let d = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      this.legs.push({ ax, ay, d, len, ux: (bx - ax) / len, uy: (by - ay) / len });
      d += len;
    }
    this.length = d;
  }
  // side: metres to the left of the line
  at(d, side = 0) {
    const t = Math.max(0, Math.min(this.length, d));
    const leg = this.legs.findLast((l) => l.d <= t) ?? this.legs[0];
    const k = t - leg.d;
    return { x: leg.ax + leg.ux * k - leg.uy * side, y: leg.ay + leg.uy * k + leg.ux * side, yaw: Math.atan2(leg.uy, leg.ux) };
  }
  distance(x, y) {
    let best = Infinity;
    for (const l of this.legs) {
      const k = Math.max(0, Math.min(l.len, (x - l.ax) * l.ux + (y - l.ay) * l.uy));
      best = Math.min(best, Math.hypot(x - l.ax - l.ux * k, y - l.ay - l.uy * k));
    }
    return best;
  }
}

// Corners become curves of radius r (smaller where a leg is short); the ends stay where they were.
// r may be a function of the corner's number, for corners of different sizes.
export function rounded(points, r = 3, steps = 6) {
  const out = [points[0]];
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, p, b] = [points[i - 1], points[i], points[i + 1]];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const k = Math.min(typeof r === "function" ? r(i) : r, la / 2, lb / 2);
    const t1 = [p[0] + ((a[0] - p[0]) * k) / la, p[1] + ((a[1] - p[1]) * k) / la];
    const t2 = [p[0] + ((b[0] - p[0]) * k) / lb, p[1] + ((b[1] - p[1]) * k) / lb];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      out.push([u * t1[0] + v * p[0] + w * t2[0], u * t1[1] + v * p[1] + w * t2[1]]);
    }
  }
  out.push(points.at(-1));
  return out.filter((q, i) => i === 0 || q[0] !== out[i - 1][0] || q[1] !== out[i - 1][1]);
}

// a road as it was worn into the land: long legs wander a little, corners are wide or tight.
// The same seed gives the same road, so the rules and the picture agree.
export function natural(points, seed = 1) {
  const rnd = seeded(seed * 7919 + 13);
  const out = [points[0]];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.floor(len / 5);
    const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    const sway = (rnd() - 0.5) * Math.min(1.2, len * 0.06);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const calm = Math.min(1, i === 0 ? (t * len) / 6 : 1, i === points.length - 2 ? ((1 - t) * len) / 6 : 1); // straight at the gate and at the post
      const off = (Math.sin(t * Math.PI) * sway + (rnd() - 0.5) * 0.35) * calm;
      out.push([a[0] + (b[0] - a[0]) * t + nx * off, a[1] + (b[1] - a[1]) * t + ny * off]);
    }
    out.push(b);
  }
  const radius = out.map(() => 2.4 + rnd() * 1.8);
  return rounded(out, (i) => radius[i]);
}

// Every route of a game: curved roads for the ground, a straight line from the same gate for aircraft.
export function routesOf(map) {
  const out = {};
  for (const [k, [name, points]] of Object.entries(Object.entries(map.roads))) {
    out[name] = new Route(natural(points, Number(k) + 1));
    out[`${name}/air`] = new Route([points[0], points.at(-1)]);
  }
  return out;
}
