// Places a town is made of besides its plain streets (town.js ZONES): a park, a market, a church and its graveyard, an
// army camp, a river with its bridge. Each has something one knows it by from across the map and its own kind of cover.
// Cover lies mostly north to south: the player comes from the west, so that is the side worth hiding from.
// ctx: {rnd, out, north, south, terrace, parked, building, sideWalls}; see docs/guides/20-level-layout.md.
import { THICK } from "../map.js";
import { LANE, ROAD, STREET } from "./sizes.js";

const r2 = (v) => Math.round(v * 100) / 100;
export const GAP = 2.4; // metres left between two pieces so that anybody can walk through
export const RIVER = 12; // metres of water
const FOOT = 3.2; // width of the footbridge upstream

/** The ways the main street needs none of its own paving. */
export const OPEN = new Set(["square", "park", "market"]);

const line = (x0, y0, x1, y1, kind) => [r2(x0), r2(y0), r2(x1), r2(y1), kind];

/** Closed box of tall cover drawn by a model laid over it (town.models): its outer faces are the footprint's edges. */
export function modelBox(out, kind, x, y, len, wide, across = false) {
  const [hx, hy] = (across ? [wide, len] : [len, wide]).map((v) => v / 2 - THICK / 2);
  const [x0, y0, x1, y1] = [x - hx, y - hy, x + hx, y + hy];
  out.cover.push(line(x0, y0, x1, y0, "solid"), line(x1, y0, x1, y1, "solid"), line(x0, y1, x1, y1, "solid"), line(x0, y0, x0, y1, "solid"));
  out.models.push({ kind, at: [r2(x), r2(y)], yaw: across ? r2(Math.PI / 2) : 0, len: r2(len), wide: r2(wide) });
}

/** Shallow rows of houses along the far sides of an open place; returns what is left: [bottom, top]. */
function framed(z, ctx, deep = 8) {
  const { north: n, south: s, rnd, out, terrace } = ctx;
  const top = Math.max(n[1] + 2, n[3] - deep);
  const bottom = Math.min(s[3] - 2, s[1] + deep);
  terrace([n[0], top, n[2], n[3]], "s", rnd, z.damage ?? 0.4, out);
  terrace([s[0], s[1], s[2], bottom], "n", rnd, z.damage ?? 0.4, out);
  return [bottom, top];
}

/** Nothing solid within `room` of a doorway. */
const clearOf = (out, room = 2.4) => {
  const doors = out.buildings.flatMap((b) => b.doors);
  return (x, y, len = 0) => doors.every(([dx, dy]) => Math.abs(dx - x) > room || Math.abs(dy - y) > room + len / 2);
};

export const PLACES = {
  // lawns, clipped hedges in broken rows, a fountain where the two paths cross, big trees
  park(z, ctx) {
    const { out, rnd, north: n } = ctx;
    const [bottom, top] = framed(z, ctx, 7);
    const [x0, x1] = [n[0], n[2]];
    const [cx, cy] = [r2((x0 + x1) / 2), z.sy];
    out.lawns.push([x0, bottom, x1, top].map(r2));
    out.paths.push([x0, cy - 1.8, x1, cy + 1.8].map(r2), [cx - 1.5, bottom, cx + 1.5, top].map(r2));
    out.rounds.push([cx, cy, 1.9, "fountain"]);
    const clear = clearOf(out);
    for (let x = x0 + 4, k = 0; x < x1 - 2.5; x += 5 + rnd() * 1.5, k++) {
      if (Math.abs(x - cx) < 3) continue;
      for (const side of [1, -1]) {
        const far = side > 0 ? top : bottom;
        let y = cy + side * (k % 2 ? 2.6 : 3.6);
        while ((far - side * 2.2 - y) * side > 2) {
          const len = Math.min(3.4, (far - side * 2.2 - y) * side);
          const mid = y + (side * len) / 2;
          if (clear(x, mid, len)) {
            out.cover.push(line(x, Math.min(y, y + side * len), x, Math.max(y, y + side * len), "hedge"));
            if (rnd() < 0.4) out.props.push({ kind: "tree", at: [r2(x), r2(mid)], why: "an old tree in the hedge", size: r2(0.9 + rnd() * 0.4) });
          }
          y += side * (len + GAP + rnd());
        }
      }
    }
  },

  // rows of stalls with torn awnings on a paved place, goods in crates beside them
  market(z, ctx) {
    const { out, rnd, north: n } = ctx;
    const [bottom, top] = framed(z, ctx);
    const [x0, x1] = [n[0], n[2]];
    out.plazas.push([x0, bottom, x1, top].map(r2));
    const clear = clearOf(out);
    for (let x = x0 + 4.5, k = 0; x < x1 - 3; x += 5.2, k++) {
      for (let y = bottom + 2.6 + (k % 2) * 2.3; y < top - 3.4; y += 2.6 + GAP) {
        if (rnd() < 0.14 || !clear(x, y + 1.3, 2.6)) continue; // one was cleared away, or never came
        out.cover.push(line(x, y, x, y + 2.6, "stall"));
        if (rnd() < 0.45) out.cover.push(line(x + THICK + 0.35, y + 0.4, x + THICK + 0.35, y + 1.6, "crate")); // touching the stall's back
      }
    }
  },

  // a church along the street, its door on the street, pews inside; across the road the graveyard
  church(z, ctx) {
    const { out, rnd, north: n, south: s, building, terrace } = ctx;
    const long = Math.min(20, n[2] - n[0] - 8);
    const deep = Math.min(10, n[3] - n[1] - 1.5);
    const x = n[0] + 4;
    const foot = [x, n[1] + 1, x + long, n[1] + 1 + deep].map(r2);
    const nave = { ...building(foot, "s", rnd() < 0.5 ? "breached" : "whole", rnd, { hall: true, w: true }), kind: "church", storeys: 1 };
    out.buildings.push(nave);
    const inner = [foot[0] + 3.4, foot[2] - 3.6];
    const mid = (foot[1] + foot[3]) / 2;
    const clear = clearOf(out, 1.9);
    for (let px = inner[0]; px < inner[1] - 1; px += 2.6)
      for (const side of [1, -1]) {
        const [a, b] = [mid + side * 0.95, side > 0 ? foot[3] - 1.75 : foot[1] + 1.75];
        const len = Math.abs(b - a);
        if (len >= 1 && rnd() > 0.12 && clear(px, (a + b) / 2, len)) out.cover.push(line(px, Math.min(a, b), px, Math.max(a, b), "pew"));
      }
    out.cover.push(line(foot[2] - 1.5, mid - 1.1, foot[2] - 1.5, mid + 1.1, "pew")); // the altar
    out.models.push({ kind: "altar", at: [r2(foot[2] - 1.5), r2(mid)], yaw: r2(Math.PI / 2), len: 2.2, wide: 0.9 });
    modelBox(out, "belfry", foot[0] - 1.55, foot[1] + 1.6, 3.2, 3.2); // against the west wall
    if (n[2] - foot[2] > 5.5) terrace([foot[2] + 1, n[1], n[2], n[3]], "s", rnd, z.damage ?? 0.4, out);
    // the graveyard: a low wall on the street with a gate in the middle, stones in uneven rows, yews
    const [gx0, gy0, gx1, gy1] = s;
    out.lawns.push(s.map(r2));
    const gate = (gx0 + gx1) / 2;
    const wall = gy1 - 0.4;
    for (const [a, b] of [[gx0 + 0.4, gate - 1.6], [gate + 1.6, gx1 - 0.4]])
      for (let u = a; u < b - 1; u += 9) out.cover.push(line(u, wall, Math.min(b, u + 9), wall, "fence"));
    out.paths.push([gate - 1, gy0, gate + 1, gy1].map(r2));
    for (let gx = gx0 + 2.6, k = 0; gx < gx1 - 1.5; gx += 3.1, k++) {
      if (Math.abs(gx - gate) < 1.6) continue;
      for (let gy = gy0 + 1.4 + (k % 2) * 1.3; gy < gy1 - 3; gy += 1.1 + GAP) {
        if (rnd() < 0.12) continue;
        out.cover.push(line(gx, gy, gx, gy + 1.1, "grave"));
      }
      if (k % 3 === 1) out.props.push({ kind: "tree", at: [r2(gx), r2(gy0 + 1.9 + (k % 2) * 1.3)], why: "a yew over the graves", size: r2(0.8 + rnd() * 0.3) });
    }
  },

  // tents in lines, a watchtower, lorries, sandbag nests, stores under nets
  camp(z, ctx) {
    const { out, rnd, north: n, south: s } = ctx;
    out.yards.push(n.map(r2), s.map(r2));
    const TENT = [7.6, 5.7];
    const free = [];
    const put = (kind, x, y, len, wide, across) => {
      const [hx, hy] = across ? [wide / 2, len / 2] : [len / 2, wide / 2];
      if (free.some(([a, b, c, d]) => x + hx + GAP > a && x - hx - GAP < c && y + hy + GAP > b && y - hy - GAP < d)) return false;
      free.push([x - hx, y - hy, x + hx, y + hy]);
      modelBox(out, kind, x, y, len, wide, across);
      return true;
    };
    for (const [bx0, by0, bx1, by1, side] of [[...n, 1], [...s, -1]]) {
      const street = side > 0 ? by0 : by1;
      const back = side > 0 ? by1 : by0;
      const room = Math.abs(back - street);
      const ty = street + side * Math.min(room - TENT[1] / 2 - 0.4, 2.6 + TENT[1] / 2);
      for (let x = bx0 + 3 + TENT[0] / 2; x < bx1 - TENT[0] / 2 - 1; x += TENT[0] + GAP + 0.6) {
        const lorry = rnd() < 0.34;
        if (lorry) put(rnd() < 0.5 ? "truck" : "humvee", x, ty, rnd() < 0.5 ? 6.6 : 6.2, 2.5, rnd() < 0.5);
        else put("tent", x, ty, ...TENT, false);
      }
      const tx = side > 0 ? bx1 - 1.8 : bx0 + 1.8;
      const wy = back - side * 1.8;
      if (room > 11 && !free.some(([a, b, c, d]) => tx > a - 3.5 && tx < c + 3.5 && wy > b - 3.5 && wy < d + 3.5)) out.rounds.push([r2(tx), r2(wy), 1.35, "tower"]);
      // sandbags by the road, wall towards the west
      for (let x = bx0 + 6; x < bx1 - 4; x += 9 + rnd() * 3) {
        const y = street + side * 0.9;
        out.cover.push(line(x, y - 1.2, x, y + 1.2, "sandbag"), line(x, y + side * 1.2, x + 1.6, y + side * 1.2, "sandbag"));
        if (rnd() < 0.6) out.cover.push(line(x + 3.4, y - 0.6, x + 3.4, y + 0.6, "crate"));
      }
    }
    // a chicane on the road in the middle of it
    const mid = (z.x0 + z.x1) / 2;
    out.cover.push(line(mid - 3, z.sy - ROAD, mid - 3, z.sy + ROAD - 2.6, "low"), line(mid + 3, z.sy - ROAD + 2.6, mid + 3, z.sy + ROAD, "low"));
  },

  // a river across the map; the street goes over it on a bridge, a footbridge crosses by the top lane
  bridge(z, ctx) {
    const { out, rnd, north: n, south: s, terrace, parked, size: [, Y0, , Y1] } = ctx;
    const mid = (z.x0 + z.x1) / 2;
    const [w0, w1] = [r2(mid - RIVER / 2), r2(mid + RIVER / 2)];
    for (const [a, b] of [[n[0], w0 - 2.6], [w1 + 2.6, n[2]]]) {
      if (b - a < 5.5) continue;
      terrace([a, n[1], b, n[3]], "s", rnd, z.damage ?? 0.4, out);
      terrace([a, s[1], b, s[3]], "n", rnd, z.damage ?? 0.4, out);
    }
    out.water.push([w0, Y0, w1, Y1]);
    const [by0, by1] = [z.sy - STREET, z.sy + STREET]; // the bridge carries the whole street
    const [fy0, fy1] = [Y1 - LANE / 2 - FOOT / 2 - 0.1, Y1 - 0.6];
    out.bridges.push([w0 - 0.6, by0, w1 + 0.6, by1].map(r2), [w0 - 0.6, fy0, w1 + 0.6, fy1, "foot"].map((v) => (typeof v === "number" ? r2(v) : v)));
    const bank = (x, y0, y1) => {
      const k = Math.ceil((y1 - y0) / 11);
      for (let i = 0; i < k; i++) out.cover.push(line(x, y0 + ((y1 - y0) * i) / k, x, y0 + ((y1 - y0) * (i + 1)) / k, "bank"));
    };
    for (const x of [w0, w1]) {
      bank(x, Y0 + 0.4, by0);
      bank(x, by1, fy0);
      // the quay's parapet, with steps down broken into it: something to lie behind on the way to the bridge
      for (const [a, b] of [[by0 - 6.5, by0 - 1.6], [by1 + 1.6, Math.min(by1 + 6.5, fy0 - 2.6)]]) if (b - a > 1.2) out.cover.push(line(x + (x === w0 ? -0.9 : 0.9), a, x + (x === w0 ? -0.9 : 0.9), b, "fence"));
    }
    // both bridges' sides stop feet; the street bridge's are stone and stop bullets too
    out.cover.push(line(w0, by0 + THICK / 2, w1, by0 + THICK / 2, "fence"), line(w0, by1 - THICK / 2, w1, by1 - THICK / 2, "fence"));
    out.cover.push(line(w0, fy0, w1, fy0, "bank"));
    // held in the middle: blocks across half the roadway each, a wreck, sandbags on the far side
    out.cover.push(line(mid - 2.5, z.sy - ROAD - 0.6, mid - 2.5, z.sy - 0.4, "low"), line(mid + 2.2, z.sy + 0.4, mid + 2.2, z.sy + ROAD + 0.6, "low"));
    for (const y of [z.sy - 2.4, z.sy + 2.6]) out.cover.push(line(w1 + 4.4, y - 1.2, w1 + 4.4, y + 1.2, "sandbag"));
    out.pits.push([r2(w1 + 4.4), r2(z.sy + 2.6)]);
    parked(z.x0, w0 - 4, z.sy, z.cars ?? 1, rnd, out);
  },
};
