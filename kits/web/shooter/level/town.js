// A town from a level brief (level.json): a main street running west to east through zones, cross streets
// between the zones, back lanes along the top and bottom edges, and blocks cut into lots with buildings one can
// walk into. Everything is in metres, x east, y north, like game.json. The result is plain data: the walls are
// map.cover segments, the floors and streets are map.town, so the game and the checks read the same thing.
// Do not edit to make one level: change level.json. See docs/guides/20-level-layout.md.
import { seeded } from "../../core/sim.js";
import { segDistance } from "../map.js";

import { CROSS, LANE, ROAD, STREET } from "./sizes.js";
import { dressTown } from "./dress.js";
import { OPEN, PLACES } from "./places.js";

export { CROSS, LANE, ROAD, STOREY, STREET } from "./sizes.js";
const DOOR = 2; // a doorway as the game needs it: a soldier (0.9 m) plus the wall's thickness eating into both jambs
const WINDOW = [1.2, 2];
const PIER = 1; // wall left between openings and next to a corner
const PIECE = 12; // longest single wall segment (game.json allows 1-12 m)
const INSET = 0.35; // a building stands this far inside its lot, so neighbours' walls never overlap
const GATE = 2.2; // the gap in a garden wall, wider than a doorway

/** Zones laid end to end along x; their lengths are scaled to fill the map. */
export function zonesOf(brief) {
  const [x0, , x1] = brief.size;
  const total = brief.zones.reduce((s, z) => s + (z.length ?? 30), 0);
  let at = x0;
  return brief.zones.map((z, i) => {
    const len = ((z.length ?? 30) / total) * (x1 - x0);
    const zone = { ...z, index: i, x0: at, x1: at + len };
    at += len;
    return zone;
  });
}

/** Cut [a, b] into pieces of roughly `min`-`max` metres. */
export function cuts(a, b, min, max, rnd) {
  const out = [];
  let at = a;
  while (b - at > max) {
    const w = min + rnd() * (max - min);
    if (b - at - w < min) break;
    out.push([at, at + w]);
    at += w;
  }
  out.push([at, b]);
  return out;
}

/**
 * Openings along a wall of length `len`: doors and windows as [from, to, kind] in metres from its start,
 * kept PIER from the corners and from each other. `door` is how many doors, `windows` the share of wall glazed.
 */
export function openings(len, { door = 0, windows = 0, wide = DOOR }, rnd) {
  const out = [];
  const free = (a, b) => a >= PIER && b <= len - PIER && out.every(([c, d]) => b + PIER <= c || a >= d + PIER);
  for (let k = 0; k < door; k++)
    for (let t = 0; t < 12; t++) {
      const a = PIER + rnd() * (len - 2 * PIER - wide);
      if (free(a, a + wide)) {
        out.push([a, a + wide, "door"]);
        break;
      }
    }
  const want = Math.floor(((len - 2 * PIER) * windows) / 1.8);
  for (let k = 0, tries = 0; k < want && tries < 30; tries++) {
    const w = WINDOW[0] + rnd() * (WINDOW[1] - WINDOW[0]);
    const a = PIER + rnd() * (len - 2 * PIER - w);
    if (free(a, a + w)) {
      out.push([a, a + w, "window"]);
      k++;
    }
  }
  return out.sort((p, q) => p[0] - q[0]);
}

/** The wall segments of one side, from (ax, ay) to (bx, by), with its openings: windows leave a sill (low). */
export function sideWalls(ax, ay, bx, by, holes, kind = "wall") {
  const len = Math.hypot(bx - ax, by - ay);
  const at = (t) => [ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len];
  const out = [];
  const run = (a, b, k) => {
    const n = Math.ceil((b - a) / PIECE - 1e-9);
    for (let i = 0; i < n; i++) {
      const [p, q] = [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n];
      if (q - p >= 0.99) out.push([...at(p), ...at(q), k]);
    }
  };
  let from = 0;
  for (const [a, b, what] of holes) {
    run(from, a, kind);
    if (what === "window") run(a, b, "sill");
    from = b;
  }
  run(from, len, kind);
  return out.map((s) => s.map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)));
}

/**
 * One building on footprint [x0, y0, x1, y1]; `front` is the side facing the street ("n" or "s").
 * Its state: whole, breached (one wall knocked through) or ruin (walls down to knee height, one corner standing).
 */
export function building(foot, front, state, rnd, closed = {}) {
  const [x0, y0, x1, y1] = foot;
  const [w, d] = [x1 - x0, y1 - y0];
  const back = front === "n" ? "s" : "n";
  const corner = { sw: [x0, y0], se: [x1, y0], nw: [x0, y1], ne: [x1, y1] };
  const sides = {
    s: [corner.sw, corner.se, w],
    n: [corner.nw, corner.ne, w],
    w: [corner.sw, corner.nw, d],
    e: [corner.se, corner.ne, d],
  };
  const want = { [front]: { door: 1, windows: 0.5 }, [back]: { door: 1, windows: 0.25 }, w: { windows: closed.w ? 0 : 0.3 }, e: { windows: closed.e ? 0 : 0.3 } };
  const holes = {};
  for (const s of ["s", "n", "w", "e"]) holes[s] = openings(sides[s][2], want[s], rnd);
  if (closed.open) holes[closed.open] = []; // a wing: that side is open to the house it is built onto
  // a breach goes into a wall with open ground outside: not into the gap by a neighbour, not where a wing joins
  const blastable = ["w", "e", back, ...(closed.open ? [front] : [])].filter((k) => !closed[k] && k !== closed.open);
  if (state === "breached" && blastable.length) {
    const s = blastable[Math.floor(rnd() * blastable.length)];
    const len = sides[s][2];
    const gap = Math.min(len - 2 * PIER, 2.2 + rnd());
    const a = PIER + rnd() * (len - 2 * PIER - gap);
    holes[s] = [...holes[s].filter(([c, e]) => e < a || c > a + gap), [a, a + gap, "breach"]].sort((p, q) => p[0] - q[0]);
  }
  let walls = [];
  for (const s of ["s", "n", "w", "e"]) if (s !== closed.open) walls.push(...sideWalls(...sides[s][0], ...sides[s][1], holes[s]));
  // a big house has two rooms: a wall across the middle, parallel to the street, with a doorway
  if (d >= 8 && w >= 6 && !closed.hall) {
    const my = (y0 + y1) / 2;
    walls.push(...sideWalls(x0, my, x1, my, openings(w, { door: 1 }, rnd)));
  }
  if (state === "ruin") {
    const keep = Object.values(corner)[Math.floor(rnd() * 4)];
    walls = walls.map((s) => (s[4] === "wall" && !touches(s, keep) ? [...s.slice(0, 4), "ruin"] : s));
  }
  const storeys = closed.open || state === "ruin" ? 1 : state === "whole" ? 1 + Math.floor(rnd() * 2) : rnd() < 0.4 ? 2 : 1;
  return { foot, front, state, storeys, walls, doors: doorsOf(sides, holes) };
}

const touches = (s, [x, y]) => Math.hypot(s[0] - x, s[1] - y) < 0.01 || Math.hypot(s[2] - x, s[3] - y) < 0.01;

function doorsOf(sides, holes) {
  const out = [];
  for (const s of Object.keys(sides)) {
    const [[ax, ay], [bx, by], len] = sides[s];
    for (const [a, b, what] of holes[s])
      if (what !== "window") {
        const t = (a + b) / 2 / len;
        out.push([Math.round((ax + (bx - ax) * t) * 100) / 100, Math.round((ay + (by - ay) * t) * 100) / 100, s, what, Math.round((b - a) * 100) / 100]);
      }
  }
  return out;
}

function pickState(rnd, damage) {
  const r = rnd();
  return r < damage * 0.35 ? "ruin" : r < damage ? "breached" : "whole";
}

/** A row of lots along the street on one side of a block, each with a house (or a gap one can walk through). */
function terrace(block, front, rnd, damage, out) {
  const [x0, y0, x1, y1] = block;
  const lots = cuts(x0, x1, 6, 11, rnd);
  const depth = Math.min(y1 - y0 - LANE * 0.5, 6 + rnd() * 4);
  lots.forEach(([a, b], i) => {
    const [fy0, fy1] = front === "s" ? [y0, y0 + depth] : [y1 - depth, y1];
    if (b - a < 5 || (i > 0 && rnd() < 0.18)) {
      out.empty.push([a, fy0, b, fy1].map(round2)); // an empty lot: a house that came down, a way through to the back
      return;
    }
    // some houses stand back behind a front yard; what is left of the block behind may take a wing
    const back = y1 - y0 - depth - LANE * 0.5; // room behind the row, before the back lane
    const setback = rnd() < 0.35 && back > 2.5 ? round2(1.8 + rnd() * Math.min(1.2, back - 2.5)) : 0;
    const dir = front === "s" ? 1 : -1;
    const near = front === "s" ? fy0 + INSET + setback : fy1 - INSET - setback; // the house's front wall
    const far = near + dir * (depth - INSET);
    const foot = [a + INSET, Math.min(near, far), b - INSET, Math.max(near, far)].map(round2);
    const state = pickState(rnd, damage);
    const house = building(foot, front === "s" ? "s" : "n", state, rnd, { w: i > 0, e: i < lots.length - 1 });
    out.buildings.push(house);
    if (setback) frontYard(a, b, front === "s" ? fy0 : fy1, near, house, out);
    const room = back - setback;
    const width = b - a - 2 * INSET;
    if (state !== "ruin" && room > 4.5 && width >= 7 && rnd() < 0.5) {
      const ww = round2(4.2 + rnd() * Math.min(1.3, width - 6)); // room for a 2 m door between 1 m piers
      const wd = round2(3 + rnd() * Math.min(1.5, room - 4.5));
      const wx = rnd() < 0.5 ? foot[0] : foot[2] - ww;
      const wfoot = (dir > 0 ? [wx, foot[3], wx + ww, foot[3] + wd] : [wx, foot[1] - wd, wx + ww, foot[1]]).map(round2);
      out.buildings.push({ ...building(wfoot, dir > 0 ? "n" : "s", state, rnd, { open: dir > 0 ? "s" : "n", w: true, e: true }), kind: "wing" }); // blank sides: wings stand close
    }
  });
}

/** A low garden wall along the street edge of a lot, with a 2 m gate in front of the house's door, and its sides. */
function frontYard(a, b, edge, near, house, out) {
  const y = round2(edge + (near > edge ? 0.3 : -0.3));
  const door = house.doors.find((d) => d[2] === house.front && d[3] === "door");
  const gx = door ? door[0] : (a + b) / 2;
  const [g0, g1] = [gx - GATE / 2, gx + GATE / 2];
  const [l, r] = [a + 0.3, b - 0.3];
  if (g0 - l >= 1) out.cover.push([round2(l), y, round2(g0), y, "fence"]);
  if (r - g1 >= 1) out.cover.push([round2(g1), y, round2(r), y, "fence"]);
  for (const x of [l, r]) if (Math.abs(near - y) >= 1.2) out.cover.push([round2(x), y, round2(x), round2(near + (near > y ? -0.3 : 0.3)), "fence"]);
  out.gardens.push([round2(a + 0.3), Math.min(y, near), round2(b - 0.3), Math.max(y, near)]);
}

/** Cars parked along the kerb of the street from x0 to x1, at most `n`; a few left as wrecks at an angle. */
function parked(x0, x1, sy, n, rnd, out, keepOut = [], wrecks = false) {
  for (let k = 0, tries = 0; k < n && tries < 20; tries++) {
    const x = x0 + 3 + rnd() * (x1 - x0 - 6);
    const side = rnd() < 0.5 ? -1 : 1;
    const y = sy + side * (ROAD - 1.1);
    if (out.cars.some(([cx, cy]) => Math.abs(cx - x) < 7 && Math.abs(cy - y) < 3) || keepOut.some(([a, b]) => x > a - 3 && x < b + 3)) continue;
    if (out.buildings.some((b) => b.doors.some(([dx, dy]) => Math.abs(dx - x) < 3.6 && Math.abs(dy - y) < 3.2))) continue; // never in front of a door
    const turn = wrecks ? (rnd() < 0.5 ? 1 : -1) * (0.4 + rnd() * 0.8) : rnd() < 0.35 ? (rnd() - 0.5) * 0.6 : 0;
    const [dx, dy] = [Math.cos(turn) * 2.1, Math.sin(turn) * 2.1];
    if (pinches(out, x - dx, y - dy, x + dx, y + dy)) continue;
    out.cars.push([x, y, turn]);
    out.cover.push([x - dx, y - dy, x + dx, y + dy, "car"].map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)));
    k++;
  }
}

/** A car (centre line a-b, 1.8 m wide) that would leave less than a body's width (1.5 m) to a house wall:
 * a soldier cannot get through, but the way-finding grid would think so. Touching a wall is no better. */
export function pinches(out, ax, ay, bx, by) {
  const CLEAR = 0.9 + 1.5;
  for (let t = 0; t <= 1; t += 0.25) {
    const [x, y] = [ax + (bx - ax) * t, ay + (by - ay) * t];
    for (const b of out.buildings) for (const [wx0, wy0, wx1, wy1] of b.walls) if (segDistance(wx0, wy0, wx1, wy1, x, y).d < CLEAR) return true;
  }
  return false;
}

/** Sandbags round a gun pit open to the east: three low walls. */
function sandbags(x, y, out) {
  out.cover.push([x, y - 1.2, x, y + 1.2, "sandbag"], [x, y + 1.2, x + 1.6, y + 1.2, "sandbag"], [x, y - 1.2, x + 1.6, y - 1.2, "sandbag"]);
}

const ZONES = {
  // houses both sides, cars along the kerb
  street(z, ctx) {
    const { rnd, out } = ctx;
    terrace(ctx.north, "s", rnd, z.damage ?? 0.4, out);
    terrace(ctx.south, "n", rnd, z.damage ?? 0.4, out);
    parked(z.x0, z.x1, z.sy, z.cars ?? 2, rnd, out);
  },
  // a street held by the enemy: a chicane of barriers across the road, gun pits on the pavement
  checkpoint(z, ctx) {
    const { out, rnd } = ctx;
    terrace(ctx.north, "s", rnd, z.damage ?? 0.3, out);
    terrace(ctx.south, "n", rnd, z.damage ?? 0.3, out);
    const mid = (z.x0 + z.x1) / 2;
    out.cover.push([mid - 3, z.sy - ROAD, mid - 3, z.sy + ROAD - 2.6, "low"], [mid + 2, z.sy - ROAD + 2.6, mid + 2, z.sy + ROAD, "low"]);
    // a gun pit on each pavement, east of the chicane, never in front of a door
    const doors = out.buildings.flatMap((b) => b.doors);
    for (const y of [z.sy + STREET - 1.4, z.sy - STREET + 1.4]) {
      const x = [6, 8, 4.5, 10, 12].map((d) => mid + d).find((px) => doors.every(([dx, dy]) => Math.hypot(dx - px - 0.8, dy - y) > 3.2));
      if (x === undefined) continue;
      sandbags(x, y, out);
      out.pits.push([round2(x), round2(y)]);
    }
    parked(z.x0, z.x1, z.sy, 1, rnd, out, [[mid - 4, mid + 8]]);
  },
  // an open square: shallow houses round it, a monument in the middle, planters and a few cars for cover
  square(z, ctx) {
    const { out, rnd } = ctx;
    const [n, s] = [ctx.north, ctx.south];
    const top = Math.max(n[1], n[3] - 8); // the houses round the square are shallow
    const bottom = Math.min(s[3], s[1] + 8);
    terrace([n[0], top, n[2], n[3]], "s", rnd, z.damage ?? 0.5, out);
    terrace([s[0], s[1], s[2], bottom], "n", rnd, z.damage ?? 0.5, out);
    // the road stops at the square: paving from house to house, a monument in the middle, trees in planters
    const [cx, cy] = [(z.x0 + z.x1) / 2, z.sy];
    out.rounds.push([round2(cx), round2(cy), 2, "monument"]);
    const doors = out.buildings.flatMap((b) => b.doors);
    for (const [px, py] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const y = cy + py * Math.min(5, (py > 0 ? top - cy : cy - bottom) - 2.5);
      // a planter never in front of a door: slide it along until it is clear
      const x = [0, 2.5, -2.5, 5, -5].map((d) => cx + px * (z.x1 - z.x0) * 0.28 + d).find((x) => doors.every(([dx, dy]) => Math.abs(dx - x) > 3 || Math.abs(dy - y) > 2.5));
      if (x === undefined) continue;
      out.cover.push([round2(x - 1.5), round2(y), round2(x + 1.5), round2(y), "planter"]);
      out.props.push({ kind: "tree", at: [round2(x), round2(y)], why: "a tree in the planter", size: round2(0.8 + rnd() * 0.5) });
    }
    parked(z.x0, z.x1, z.sy, z.cars ?? 2, rnd, out, [[cx - 4, cx + 4]], true); // no kerb here: only wrecks, left where they were hit
    out.plazas.push([n[0], bottom, n[2], top].map(round2));
  },
  // a walled depot on one side: a gate on the street, a warehouse, fuel tanks; houses on the other side
  yard(z, ctx) {
    const { out, rnd } = ctx;
    const [b, other, front] = rnd() < 0.5 ? [ctx.north, ctx.south, "s"] : [ctx.south, ctx.north, "n"];
    terrace(other, front === "s" ? "n" : "s", rnd, z.damage ?? 0.4, out);
    const [x0, y0, x1, y1] = b;
    const gate = { door: 1, wide: 5 };
    const sides = { s: [x0, y0, x1, y0], n: [x0, y1, x1, y1] };
    out.cover.push(...sideWalls(...sides[front], openings(x1 - x0, gate, rnd), "high"));
    out.cover.push(...sideWalls(...sides[front === "s" ? "n" : "s"], openings(x1 - x0, { door: 1, wide: 3 }, rnd), "high"));
    out.cover.push(...sideWalls(x0, y0, x0, y1, [], "high"), ...sideWalls(x1, y0, x1, y1, [], "high"));
    // the warehouse stands at the back with room to walk round it, its door towards the gate
    const deep = Math.min(8, y1 - y0 - 6);
    const wx = x0 + 2.5 + rnd() * Math.max(0, x1 - x0 - 17);
    const wy = front === "s" ? y1 - 2.5 - deep : y0 + 2.5;
    if (deep >= 4) out.buildings.push({ ...building([wx, wy, wx + 12, wy + deep].map(round2), front, "whole", rnd, {}), kind: "warehouse" });
    // two fuel tanks side by side, touching: a gap between them would be too narrow to pass but wide enough to get lost in
    const tx = wx + 12 < x1 - 7 ? x1 - 3.5 : x0 + 3.5;
    out.rounds.push([round2(tx), round2((y0 + y1) / 2 - 1.5), 1.5, "tank"], [round2(tx), round2((y0 + y1) / 2 + 1.5), 1.5, "tank"]);
    out.yards.push([x0, y0, x1, y1].map(round2));
  },
};

const round2 = (v) => Math.round(v * 100) / 100;

/** The whole town from a brief: {seed, size, zones: [{type, length, damage, cars, fight, pickup}]}. */
export function makeTown(brief) {
  const rnd = seeded(brief.seed ?? 1);
  const [X0, Y0, X1, Y1] = brief.size;
  const zones = zonesOf(brief);
  const room = Math.max(0, Math.min(5, (Y1 - Y0) / 2 - STREET - LANE - 9)); // keep 9 m of block each side
  const out = { cover: [], rounds: [], buildings: [], cars: [], plazas: [], yards: [], gardens: [], streets: [], lanes: [], empty: [], pits: [], props: [], lawns: [], paths: [], water: [], bridges: [], models: [] };
  for (const z of zones) {
    z.sy = round2(z.street ?? (Y0 + Y1) / 2 + (rnd() - 0.5) * 2 * room); // about the middle of the map (of a route's row)
    const west = z.index === 0 ? z.x0 + 1 : z.x0 + CROSS; // the end blocks keep off the edge of the map
    const east = z.index === zones.length - 1 ? z.x1 - 1 : z.x1 - CROSS;
    const north = [west, z.sy + STREET, east, Y1 - LANE].map(round2);
    const south = [west, Y0 + LANE, east, z.sy - STREET].map(round2);
    const make = ZONES[z.type] ?? PLACES[z.type];
    if (!make) throw new Error(`level.json: zone type ${JSON.stringify(z.type)} is not one of ${[...Object.keys(ZONES), ...Object.keys(PLACES)].join(", ")}`);
    make(z, { rnd, out, north, south, size: brief.size, terrace, parked, building, sideWalls });
    if (!OPEN.has(z.type)) out.streets.push([z.x0, z.sy - STREET, z.x1, z.sy + STREET].map(round2));
    if (z.index > 0) out.streets.push([z.x0 - CROSS, Y0, z.x0 + CROSS, Y1].map(round2));
  }
  out.lanes.push([X0, Y0, X1, Y0 + LANE], [X0, Y1 - LANE, X1, Y1]);
  out.backdrop = backdrop(brief.size, zones, rnd);
  for (const b of out.buildings) out.cover.push(...b.walls);
  dressTown(out, zones, brief, seeded((brief.seed ?? 1) * 17 + 3));
  return { zones, ...out };
}

/**
 * The town goes on past the edge of the map: closed houses (no way in, not solid, roofs on) behind the top lane
 * and at both ends, with gaps where the streets run on. Nothing in front (the camera's side). [x0, y0, x1, y1, height].
 */
export function backdrop([X0, Y0, X1, Y1], zones, rnd) {
  const out = [];
  const gaps = zones.slice(1).map((z) => [z.x0 - CROSS, z.x0 + CROSS]);
  const row = (a, b, y0, y1) => {
    for (const [p, q] of cuts(a, b, 6, 11, rnd)) {
      if (q - p < 3 || gaps.some(([g0, g1]) => q > g0 && p < g1)) continue;
      out.push([p + INSET, y0, q - INSET, y1, rnd() < 0.25 ? 3 : 6].map(round2));
    }
  };
  row(X0 - 6, X1 + 6, Y1 + 0.6, Y1 + 8);
  for (const [x0, x1, sy] of [[X0 - 6, X0 - 0.6, zones[0].sy], [X1 + 0.6, X1 + 6, zones.at(-1).sy]]) {
    for (const [y0, y1] of [[Y0 + LANE, sy - STREET], [sy + STREET, Y1 - LANE]]) if (y1 - y0 > 3) out.push([x0, y0 + INSET, x1, y1 - INSET, 6].map(round2));
  }
  return out;
}
