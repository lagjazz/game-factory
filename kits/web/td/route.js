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

// Every route of a game: roads for the ground, a straight line from the same gate for aircraft.
export function routesOf(map) {
  const out = {};
  for (const [name, points] of Object.entries(map.roads)) {
    out[name] = new Route(points);
    out[`${name}/air`] = new Route([points[0], points.at(-1)]);
  }
  return out;
}
