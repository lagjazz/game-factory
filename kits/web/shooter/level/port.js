// A container port from a level brief (level.json with "theme": "port"): a haul road runs west to east through
// zones, the quay and the sea along the north edge, the container yard to the south. Containers stand in blocks of
// rows (end to end, back to back) with aisles between; each block is laid along the road or across it, so two seeds
// make two different mazes. Every container is a closed box of tall cover (map.cover, kind "container"); what the
// view draws (stacks, colours, cranes, the ship) is map.port. Same shape of result as town.js, so placeFights,
// the edges and the checks work unchanged. See docs/guides/20-level-layout.md ("码头").
import { seeded } from "../../core/sim.js";
import { THICK } from "../map.js";
import { zonesOf } from "./town.js";
import { CROSS, LANE, STREET } from "./sizes.js";

export const CONTAINER_W = 2.5;
const APRON = 12; // the quay apron between the road and the water
const WALK = 3; // kept clear along the quay edge: reinforcements come along it
const AISLE = [3.2, 4.2]; // between two blocks of rows
const GAP = [2.5, 4]; // a way through a row
const KERB = 1; // containers keep this far off the road
const TINTS = ["#b8432f", "#2f5f8a", "#3f7a4a", "#c9c4b4", "#d08a2a", "#6b6f74", "#8a3a52", "#2a7a80"];
const r2 = (v) => Math.round(v * 100) / 100;

/** A container's footprint [x0, y0, x1, y1]: yaw 0 lies along x, yaw 1 along y. */
export function footprintOf({ at: [x, y], len, yaw }) {
  const [hx, hy] = yaw ? [CONTAINER_W / 2, len / 2] : [len / 2, CONTAINER_W / 2];
  return [r2(x - hx), r2(y - hy), r2(x + hx), r2(y + hy)];
}

/** The four walls of a box, their outer faces on its edges (a wall is THICK thick about its line). */
function boxWalls([a, b, c, d], kind) {
  const t = THICK / 2;
  const [x0, y0, x1, y1] = [a + t, b + t, c - t, d - t].map(r2);
  return [[x0, y0, x1, y0, kind], [x1, y0, x1, y1, kind], [x1, y1, x0, y1, kind], [x0, y1, x0, y0, kind]];
}

const pickOf = (rnd) => (list) => list[Math.floor(rnd() * list.length) % list.length];
const between = (rnd, [lo, hi]) => lo + rnd() * (hi - lo);

/**
 * Fill a rectangle with lines of containers. `along` "x": rows along x, stacked in y; "y": columns. A line is
 * runs of 2-4 containers end to end with a way through between runs; lines go in back-to-back pairs with an aisle
 * between pairs. `thin` is the share of places left empty, `stack` the [lowest, highest] stacks.
 */
function fillBlock([x0, y0, x1, y1], along, { thin = 0.15, stack = [1, 3] }, rnd, out) {
  const pick = pickOf(rnd);
  const [u0, u1, v0, v1] = along === "x" ? [x0, x1, y1, y0] : [y0, y1, x0, x1]; // lines fill from v0 towards v1
  const dir = Math.sign(v1 - v0) || 1;
  const put = (u, v, len) => {
    const at = along === "x" ? [r2(u), r2(v)] : [r2(v), r2(u)];
    out.push({ at, len, yaw: along === "x" ? 0 : 1, stack: Math.min(stack[1], Math.floor(between(rnd, [stack[0], stack[1] + 1]))), tint: pick(TINTS) });
  };
  let v = v0;
  for (;;) {
    for (let side = 0; side < 2; side++) {
      const mid = v + dir * CONTAINER_W / 2;
      if (Math.abs(v1 - v0) < Math.abs(mid - v0) + CONTAINER_W / 2) return;
      let u = u0;
      let run = 2 + Math.floor(rnd() * 3);
      while (u < u1) {
        const len = rnd() < 0.6 ? 12 : 6;
        if (u + len > u1) break;
        if (rnd() >= thin) put(u + len / 2, mid, len);
        else if (len === 6 && u + 6 + 6 <= u1 && rnd() < 0.5) u += 6; // a wider hole
        u += len;
        if (--run === 0) {
          u += between(rnd, GAP);
          run = 2 + Math.floor(rnd() * 3);
        }
      }
      v += dir * CONTAINER_W;
    }
    v += dir * between(rnd, AISLE);
  }
}

/** Single containers standing across the way (yaw 1), apart, kept off the given spots: cover on open ground. */
function loose([x0, y0, x1, y1], n, rnd, out, avoid = []) {
  const pick = pickOf(rnd);
  for (let k = 0, tries = 0; k < n && tries < 60; tries++) {
    const len = rnd() < 0.5 ? 6 : 12;
    if (y1 - y0 < len) continue;
    const at = [r2(x0 + CONTAINER_W + rnd() * (x1 - x0 - 2 * CONTAINER_W)), r2(y0 + len / 2 + rnd() * (y1 - y0 - len))];
    const c = { at, len, yaw: 1, stack: 1 + Math.floor(rnd() * 2), tint: pick(TINTS) };
    const box = footprintOf(c);
    const far = (b) => Math.max(b[0] - box[2], box[0] - b[2], b[1] - box[3], box[1] - b[3]) >= 4;
    if (!out.map(footprintOf).every(far) || !avoid.every(([x, y]) => Math.max(box[0] - x, x - box[2], box[1] - y, y - box[3]) >= 3)) continue;
    out.push(c);
    k++;
  }
}

/** Cover across half of the road (one side at a time): N-S pieces an enemy can hide behind from the west. */
function roadCover(z, n, rnd, cover, kinds) {
  const pick = pickOf(rnd);
  const at = [];
  for (let k = 0, tries = 0; k < n && tries < 40; tries++) {
    const x = z.x0 + (z.x1 - z.x0) * (0.35 + rnd() * 0.6);
    if (at.some((p) => Math.abs(p - x) < 3)) continue;
    const side = k % 2 ? 1 : -1;
    const kind = pick(kinds);
    const len = kind === "car" ? 4.5 : kind === "crate" ? 1.6 : 3;
    const y0 = z.sy + side * 0.6;
    cover.push([r2(x), r2(y0), r2(x), r2(y0 + side * len), kind]);
    at.push(x);
    k++;
  }
}

const ZONES = {
  // the way in: low rows to the south, a chicane of barriers across the road
  gate(z, ctx) {
    fillBlock(ctx.south, "x", { thin: 0.35, stack: [1, 2] }, ctx.rnd, ctx.boxes);
    const x = z.x0 + (z.x1 - z.x0) * 0.6;
    ctx.cover.push([r2(x), r2(z.sy + 0.6), r2(x), r2(z.sy + 3.6), "low"], [r2(x + 6), r2(z.sy - 0.6), r2(x + 6), r2(z.sy - 3.6), "low"]);
  },
  // the maze: blocks both sides, laid along or across the road
  stacks(z, ctx) {
    const { rnd } = ctx;
    fillBlock(ctx.south, rnd() < 0.5 ? "x" : "y", { thin: 0.12, stack: [1, 3] }, rnd, ctx.boxes);
    fillBlock(ctx.north, "x", { thin: 0.3, stack: [1, 2] }, rnd, ctx.boxes);
    if (z.fight) roadCover(z, 3, rnd, ctx.cover, ["crate", "low", "car"]);
  },
  // under the cranes: open quay with a few containers set down, the yard to the south
  apron(z, ctx) {
    const { rnd } = ctx;
    fillBlock(ctx.south, rnd() < 0.5 ? "y" : "x", { thin: 0.2, stack: [1, 3] }, rnd, ctx.boxes);
    const n = Math.max(1, Math.round((z.x1 - z.x0) / 40));
    for (let k = 0; k < n; k++) ctx.cranes.push({ x: r2(z.x0 + ((k + 0.5) / n) * (z.x1 - z.x0)), y: r2(ctx.quay - APRON / 2) });
    const legs = ctx.cranes.flatMap((c) => legsOf(c, ctx.quay));
    loose(ctx.north, Math.round((z.x1 - z.x0) / 14), rnd, ctx.boxes, legs);
    if (z.fight) roadCover(z, 2, rnd, ctx.cover, ["crate", "low"]);
  },
  // an open lot for trucks: a few containers set down, lorries parked across it
  yard(z, ctx) {
    const { rnd } = ctx;
    loose(ctx.south, Math.round((z.x1 - z.x0) / 9), rnd, ctx.boxes);
    loose(ctx.north, Math.round((z.x1 - z.x0) / 16), rnd, ctx.boxes);
    roadCover(z, 3, rnd, ctx.cover, ["car", "crate"]);
  },
};

/** Where a crane's four legs stand: two on the quay edge, two on the land side of the apron. */
export function legsOf({ x }, quay) {
  return [[x - 6, quay - 1.5], [x + 6, quay - 1.5], [x - 6, quay - APRON + 1.5], [x + 6, quay - APRON + 1.5]].map(([a, b]) => [r2(a), r2(b)]);
}

export function makePort(brief) {
  const rnd = seeded(brief.seed ?? 1);
  const [X0, Y0, X1, Y1] = brief.size;
  const sy = r2(Y1 - APRON - STREET);
  const zones = zonesOf(brief).map((z) => ({ ...z, sy }));
  const out = { cover: [], rounds: [], buildings: [], cars: [], plazas: [], yards: [], gardens: [], streets: [], lanes: [], empty: [], pits: [], props: [], backdrop: [] };
  const boxes = [];
  const cranes = [];
  for (const z of zones) {
    const make = ZONES[z.type];
    if (!make) throw new Error(`level.json: a port zone type ${JSON.stringify(z.type)} is not one of ${Object.keys(ZONES).join(", ")}`);
    const west = z.index === 0 ? z.x0 + 1 : z.x0 + CROSS;
    const east = z.index === zones.length - 1 ? z.x1 - 1 : z.x1 - CROSS;
    const south = [west, Y0 + LANE + 1, east, sy - STREET - KERB].map(r2);
    const north = [west, sy + STREET + KERB, east, Y1 - WALK].map(r2);
    make(z, { rnd, boxes, cover: out.cover, cranes, quay: Y1, north, south });
    out.streets.push([z.x0, sy - STREET, z.x1, sy + STREET].map(r2));
    if (z.index > 0) out.streets.push([z.x0 - CROSS, Y0, z.x0 + CROSS, sy - STREET].map(r2));
    out.yards.push(south);
  }
  out.plazas.push([X0, sy + STREET, X1, Y1].map(r2));
  out.lanes.push([X0, Y0, X1, Y0 + LANE].map(r2));
  for (const c of cranes) for (const [x, y] of legsOf(c, Y1)) out.rounds.push([x, y, 0.6, "leg"]);
  for (const b of boxes) out.cover.push(...boxWalls(footprintOf(b), "container"));
  const lights = [];
  for (let x = X0 + 15; x < X1; x += 30) lights.push([r2(x), r2(Y1 - 0.6)]);
  out.port = { containers: boxes, quay: Y1, cranes, lights, ship: { x0: r2(X0 + 25), x1: r2(X1 - 15), y: r2(Y1 + 14) } };
  return { zones, ...out };
}
