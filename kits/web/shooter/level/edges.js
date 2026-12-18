// Roads that run off the map must look closed. Wherever a street, lane, square or a hand-made map's road meets the edge of the map
// (the player cannot walk on past it), a barricade lies across it: wrecked cars, sandbags, rubble and wire, a
// little inside the edge. The road on past the exit stays open: that is where the player leaves.
// A road counts only where it runs into the edge, not where it runs along it (a turn street beside the map's
// side is open all along, only its end is closed). See docs/guides/20-level-layout.md ("走不通的路").
import { seeded } from "../../core/sim.js";

const TOUCH = 0.6; // a road this close to the edge meets it
const DEPTH = 0.8; // the barricade lies this far inside the edge
const MARGIN = 0.3; // and stops this short of the houses on either side
const GAP = 0.15; // between two pieces
const EXIT_CLEAR = 14; // no barricade this close to the exit
const PIECES = [
  ["car", 4.2],
  ["sandbag", 2.4],
  ["rubble", 1.6],
  ["wire", 2.2],
];
const ROAD_HALF = 3.5; // a hand-made map's road (map.roads polyline), half its width
const r2 = (v) => Math.round(v * 100) / 100;

/** Where a hand-made map's road polylines cross the map's edge: {side: [[a, b]]}. */
function roadCrossings(map, found) {
  const [X0, Y0, X1, Y1] = map.size;
  const sides = [["w", X0, "x"], ["e", X1, "x"], ["s", Y0, "y"], ["n", Y1, "y"]];
  for (const pts of Object.values(map.roads ?? {})) {
    for (let i = 1; i < pts.length; i++) {
      const [[ax, ay], [bx, by]] = [pts[i - 1], pts[i]];
      for (const [side, at, axis] of sides) {
        const [p, q] = axis === "x" ? [ax, bx] : [ay, by];
        if ((p - at) * (q - at) > 0 || p === q) continue; // this piece does not cross that edge
        const t = (at - p) / (q - p);
        const c = axis === "x" ? ay + (by - ay) * t : ax + (bx - ax) * t;
        const [lo, hi] = axis === "x" ? [Y0, Y1] : [X0, X1];
        if (c > lo && c < hi) found[side].push([Math.max(lo, c - ROAD_HALF), Math.min(hi, c + ROAD_HALF)]);
      }
    }
  }
}

/** Where walkable ground meets the map's edge: [[side, a, b]], side n/s/w/e, [a, b] along that edge, merged. */
export function edgeOpenings(map) {
  const [X0, Y0, X1, Y1] = map.size;
  const t = map.town ?? {};
  const ground = [...(t.streets ?? []), ...(t.lanes ?? []), ...(t.plazas ?? [])];
  const found = { n: [], s: [], w: [], e: [] };
  for (const [x0, y0, x1, y1] of ground) {
    const [w, h] = [x1 - x0, y1 - y0];
    if (h >= w) {
      if (Math.abs(y0 - Y0) < TOUCH) found.s.push([Math.max(x0, X0), Math.min(x1, X1)]);
      if (Math.abs(y1 - Y1) < TOUCH) found.n.push([Math.max(x0, X0), Math.min(x1, X1)]);
    }
    if (w >= h) {
      if (Math.abs(x0 - X0) < TOUCH) found.w.push([Math.max(y0, Y0), Math.min(y1, Y1)]);
      if (Math.abs(x1 - X1) < TOUCH) found.e.push([Math.max(y0, Y0), Math.min(y1, Y1)]);
    }
  }
  roadCrossings(map, found);
  const out = [];
  for (const side of ["s", "n", "w", "e"]) {
    const spans = found[side].filter(([a, b]) => b - a > 1).sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const [a, b] of spans) {
      const last = merged.at(-1);
      if (last && a <= last[1] + 0.5) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    out.push(...merged.map(([a, b]) => [side, r2(a), r2(b)]));
  }
  return out;
}

/** A point on the edge, `depth` inside it, at `along` metres along that side. */
function pointOf(size, side, along, depth) {
  const [X0, Y0, X1, Y1] = size;
  return { w: [X0 + depth, along], e: [X1 - depth, along], s: [along, Y0 + depth], n: [along, Y1 - depth] }[side];
}

/** Pieces laid end to end from a to b: [[kind, from, to]]. Wide roads get a wreck; a lane gets what fits. */
function lay(a, b, rnd) {
  const out = [];
  let at = a;
  let first = true;
  while (b - at > 0.8) {
    const room = b - at;
    const fits = PIECES.filter(([, len]) => len <= room);
    let kind;
    let len;
    if (!fits.length) [kind, len] = ["sandbag", room]; // the last bit: a short run of sandbags
    else if (first && fits.some(([k]) => k === "car")) [kind, len] = PIECES[0]; // a wreck across every wide road
    else [kind, len] = fits[Math.floor(rnd() * fits.length)];
    if (room - len < 0.8 + GAP) {
      // nothing fits after this one: a run of sandbags or wire stretches to the end instead of leaving a hole
      if (kind !== "sandbag" && kind !== "wire") kind = rnd() < 0.5 ? "sandbag" : "wire";
      len = room;
    }
    out.push([kind, at, at + len]);
    at += len + GAP;
    first = false;
  }
  return out;
}

/** The barricades for a map: {cover, props}, to add to map.cover and map.town.props. */
export function closeEdges(map, exit) {
  const [X0, Y0] = map.size;
  const cover = [];
  const props = [];
  for (const [side, a, b] of edgeOpenings(map)) {
    const mid = pointOf(map.size, side, (a + b) / 2, 0);
    if (exit && Math.hypot(mid[0] - exit[0], mid[1] - exit[1]) < EXIT_CLEAR) continue; // the way out
    const rnd = seeded(Math.round((a - X0 - Y0) * 7) + "nswe".indexOf(side) * 1009 + 17);
    for (const [kind, p, q] of lay(a + MARGIN, b - MARGIN, rnd)) {
      const [ax, ay] = pointOf(map.size, side, p, DEPTH);
      const [bx, by] = pointOf(map.size, side, q, DEPTH);
      const seg = [r2(ax), r2(ay), r2(bx), r2(by), kind];
      cover.push(seg);
      props.push({ kind, at: [r2((ax + bx) / 2), r2((ay + by) / 2)], yaw: r2(Math.atan2(by - ay, bx - ax)), why: "the road is closed here: the map ends", solid: true });
    }
  }
  return { cover, props };
}

/** What gf level-make writes, with the roads off the map closed (a new object; `made` is left as it was). */
export function withClosedEdges(made) {
  const { cover, props } = closeEdges(made.map, made.exit);
  const map = { ...made.map, cover: [...made.map.cover, ...cover], town: { ...made.map.town, props: [...(made.map.town.props ?? []), ...props] } };
  return { ...made, map };
}
