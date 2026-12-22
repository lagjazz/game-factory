// What people left behind in a town at war: furniture in the rooms, rubbish along the kerbs. Picture only (map.cover is
// what stops feet and bullets), so nothing here may look like cover or stand in the way: tall pieces keep within DEEP of
// a wall, where no soldier can walk anyway, and all the rest lies flat. Worked out from the map with fixed dice, so
// every map ever made has it and the same map always looks the same.
import * as THREE from "three";
import { seeded } from "../core/sim.js";
import { THICK } from "./map.js";
import { metreUVs } from "./townkit.js";

export const DEEP = 0.55; // metres from the face of a wall a body never comes to
const CLEAR = 1.7; // metres kept from the middle of a doorway

// kind: [width along the wall, depth, height, how often]; low ones may stand under a window
const AGAINST = { cupboard: [1.3, 0.5, 0.92, 3], shelf: [1.1, 0.34, 1.9, 2], wardrobe: [1.25, 0.55, 1.95, 1.5], stove: [0.62, 0.55, 0.9, 1], sofa: [1.7, 0.55, 0.72, 1.2], radiator: [1.0, 0.14, 0.62, 2], crates: [0.95, 0.5, 0.85, 1.4] };
const LOW = new Set(["cupboard", "stove", "sofa", "radiator"]);
const FLAT = { rug: [2.6, 1.7, 0.012], mattress: [1.9, 0.95, 0.17], boards: [1.5, 0.9, 0.05], papers: [1.3, 1.0, 0.006], glass: [0.9, 0.5, 0.008] };

const inside = ([x0, y0, x1, y1], x, y, m = 0) => x > x0 + m && x < x1 - m && y > y0 + m && y < y1 - m;
const round = (v) => Math.round(v * 1000) / 1000;

/** The furniture of every house: [{kind, x, y, yaw (its back to the wall), w, d, h, toWall, tint}]. */
export function furnish(town, cover) {
  const out = [];
  (town.buildings ?? []).forEach((b, i) => {
    const rnd = seeded(i * 97 + Math.round(b.foot[0] * 13 + b.foot[1] * 7) + 5);
    const walls = cover.filter(([ax, ay, bx, by, kind]) => (kind === "wall" || kind === "sill") && inside(b.foot, (ax + bx) / 2, (ay + by) / 2, -0.05));
    const doors = town.buildings.flatMap((o) => o.doors).filter(([x, y]) => inside(b.foot, x, y, -1));
    const inner = innerDoors(b, walls);
    const free = (x, y, r) => [...doors, ...inner].every(([dx, dy]) => Math.hypot(dx - x, dy - y) > CLEAR + r) && mine.every((p) => Math.hypot(p.x - x, p.y - y) > r + p.w / 2 + 0.1);
    const mine = [];
    if (b.kind === "church") {
      // no furniture but the pews (map.cover): a red runner up the aisle
      const [x0, y0, x1, y1] = b.foot;
      const w = x1 - x0 - 3.2;
      out.push({ kind: "runner", x: round((x0 + x1) / 2 - 0.4), y: round((y0 + y1) / 2), yaw: round(Math.PI / 2), w: round(w), d: 1.25, h: 0.012, toWall: 9, tint: 0 });
      return;
    }
    const big = b.kind === "warehouse" ? ["crates", "shelf"] : Object.keys(AGAINST);
    for (const [ax, ay, bx, by, kind] of walls) {
      const len = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
      for (const side of [1, -1]) {
        const [nx, ny] = [-uy * side, ux * side];
        for (let at = 0.75; at < len - 0.5; at += 1.5 + rnd() * 1.6) {
          if (rnd() > (b.state === "ruin" ? 0.25 : 0.62)) continue;
          const [px, py] = [ax + ux * at, ay + uy * at];
          const list = big.filter((k) => (kind !== "sill" || LOW.has(k)) && AGAINST[k][0] / 2 < Math.min(at, len - at));
          if (!list.length) continue;
          const kindOf = weighted(list, (k) => AGAINST[k][3], rnd);
          const [w, d, h] = AGAINST[kindOf];
          const off = THICK / 2 + d / 2 + 0.01;
          const [x, y] = [px + nx * off, py + ny * off];
          if (!inside(b.foot, x, y, THICK / 2 + 0.05) || !free(x, y, w / 2 - 0.3)) continue;
          mine.push({ kind: kindOf, x: round(x), y: round(y), yaw: round(Math.atan2(ny, nx)), w, d, h, toWall: 0.01, tint: round(rnd()) });
        }
      }
    }
    const [x0, y0, x1, y1] = b.foot;
    const n = Math.min(5, 1 + Math.floor(((x1 - x0) * (y1 - y0)) / 16));
    for (let k = 0, tries = 0; k < n && tries < 20; tries++) {
      const kind = weighted(Object.keys(FLAT), (f) => ({ rug: 1.2, mattress: 1, boards: 1.3, papers: 2, glass: 1 })[f], rnd);
      if (b.kind === "warehouse" && (kind === "rug" || kind === "mattress")) continue;
      const [w, d, h] = FLAT[kind];
      const turn = kind === "rug" ? (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.3 : rnd() * Math.PI;
      const m = 0.45 + w / 2;
      if (x1 - x0 < 2 * m + 0.3 || y1 - y0 < 2 * m + 0.3) continue;
      const [x, y] = [x0 + m + rnd() * (x1 - x0 - 2 * m), y0 + m + rnd() * (y1 - y0 - 2 * m)];
      if (walls.some((s) => gap(s, x, y) < w / 2 + 0.2) || mine.some((p) => Math.hypot(p.x - x, p.y - y) < (p.w + w) / 2 - 0.1)) continue;
      mine.push({ kind, x: round(x), y: round(y), yaw: round(turn), w, d, h, toWall: 9, tint: round(rnd()) });
      k++;
    }
    out.push(...mine);
  });
  return out;
}

function weighted(list, weight, rnd) {
  let r = rnd() * list.reduce((s, k) => s + weight(k), 0);
  return list.find((k) => (r -= weight(k)) < 0) ?? list.at(-1);
}

function gap([ax, ay, bx, by], x, y) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * t - x, ay + dy * t - y);
}

/** The doorway in a wall across the middle of a house: where the wall along it stops and goes on. */
function innerDoors(b, walls) {
  const [x0, y0, x1, y1] = b.foot;
  const my = (y0 + y1) / 2;
  const runs = walls.filter(([, ay, , by]) => Math.abs(ay - my) < 0.05 && Math.abs(by - my) < 0.05).map(([ax, , bx]) => [Math.min(ax, bx), Math.max(ax, bx)]).sort((p, q) => p[0] - q[0]);
  if (!runs.length) return [];
  const out = [];
  let at = x0;
  for (const [a, c] of [...runs, [x1, x1]]) {
    if (a - at > 1) out.push([(at + a) / 2, my]);
    at = Math.max(at, c);
  }
  return out;
}

const DROP = { scraps: 5, bricks: 4, planks: 1.4, bag: 2, bin: 0.7 };

/** Rubbish along the outside of the houses and the kerbs: [{kind, x, y, yaw, size, pick}]. */
export function litter(town, cover) {
  const rnd = seeded(41);
  const out = [];
  const doors = (town.buildings ?? []).flatMap((b) => b.doors);
  const indoors = (x, y) => (town.buildings ?? []).some((b) => inside(b.foot, x, y, -0.3));
  const solid = cover.filter((s) => s[4] !== "wall" && s[4] !== "sill");
  const put = (kind, x, y, size) => {
    if (indoors(x, y) || solid.some((s) => gap(s, x, y) < 1.1)) return;
    if ((kind === "bag" || kind === "bin" || kind === "planks") && doors.some(([dx, dy]) => Math.hypot(dx - x, dy - y) < 2)) return;
    out.push({ kind, x: round(x), y: round(y), yaw: round(rnd() * Math.PI * 2), size: round(size), pick: Math.floor(rnd() * 97) });
  };
  for (const b of town.buildings ?? []) {
    const [x0, y0, x1, y1] = b.foot;
    const hurt = b.state === "whole" ? 1 : 2.2;
    for (const [ax, ay, bx, by, nx, ny] of [[x0, y0, x1, y0, 0, -1], [x0, y1, x1, y1, 0, 1]]) {
      const n = Math.round(((bx - ax) / 2.4) * hurt);
      for (let i = 0; i < n; i++) {
        const t = rnd();
        const kind = weighted(Object.keys(DROP), (k) => DROP[k] * (k === "bricks" ? hurt : 1), rnd);
        const off = kind === "bag" || kind === "bin" ? THICK / 2 + 0.3 : THICK / 2 + 0.25 + rnd() * rnd() * 2.2;
        put(kind, ax + (bx - ax) * t, ay + ny * off + (by - ay) * t, 0.75 + rnd() * 0.5);
        if (kind === "bag" && rnd() < 0.7) put("bag", ax + (bx - ax) * t + 0.42 + nx, ay + ny * (off + 0.06) + (by - ay) * t, 0.8 + rnd() * 0.4);
      }
    }
  }
  for (const [x0, y0, x1, y1] of town.streets ?? []) {
    const across = x1 - x0 < y1 - y0;
    const len = across ? y1 - y0 : x1 - x0;
    for (let i = 0; i < len / 3; i++) {
      const [t, side] = [rnd(), rnd() < 0.5 ? 0 : 1];
      const edge = (side ? -1 : 1) * (1.7 + rnd() * rnd() * 2);
      put(rnd() < 0.65 ? "scraps" : "bricks", across ? (side ? x1 : x0) + edge : x0 + len * t, across ? y0 + len * t : (side ? y1 : y0) + edge, 0.7 + rnd() * 0.5);
    }
  }
  return out;
}

// ---- drawing the furniture: a few boxes a piece, all pieces of one stuff in one mesh ----
const CLOTH = [0x7a2f28, 0x35506b, 0x6d6a4a, 0x8a6a44, 0x4d5d52, 0x6b4a5e];
const PAINT = [0xffffff, 0xd8c8a8, 0xa8b8b0, 0xb9a590];
const rgb = (hex, k = 1) => {
  const c = new THREE.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
};

/** Geometry lists by stuff (wood, cloth, metal), each vertex with its colour. ground(x, y): the floor. */
export function furnitureParts(pieces, ground) {
  const parts = { wood: [], cloth: [], metal: [] };
  for (const p of pieces) {
    const m = new THREE.Matrix4().makeRotationY(p.yaw + Math.PI / 2).setPosition(p.x, ground(p.x, p.y) + 0.12, -p.y);
    // local: x along the wall, z into the room (0 at the piece's middle), y up; lean: turned about y by this much
    const box = (stuff, colour, [w, h, d], [x, y, z], lean = 0) => {
      const g = new THREE.BoxGeometry(w, h, d).rotateY(lean).translate(x, y + h / 2, z).applyMatrix4(m);
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(colour, i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(c, 3));
      parts[stuff].push(metreUVs(g));
    };
    BUILD[p.kind](box, p, rgb(PAINT[Math.floor(p.tint * PAINT.length) % PAINT.length], 0.85), rgb(CLOTH[Math.floor(p.tint * 31) % CLOTH.length]));
  }
  return parts;
}

const DARK = [0.16, 0.12, 0.09];
const STEEL = [0.32, 0.33, 0.33];
const PAPER = [0.62, 0.59, 0.5];
const BUILD = {
  cupboard(box, { w, d, h, tint }, paint) {
    box("wood", paint, [w, h - 0.05, d], [0, 0, 0]);
    box("wood", paint.map((v) => v * 0.7), [w + 0.06, 0.05, d + 0.04], [0, h - 0.05, 0]);
    box("wood", DARK, [0.02, h - 0.2, 0.02], [0, 0.08, d / 2]);
    // one door hangs open; a pot or a radio on top
    if (tint < 0.5) box("wood", paint, [0.03, h - 0.15, w * 0.42], [w * 0.46, 0.05, d / 2 + w * 0.1], 0.5);
    box(tint > 0.6 ? "metal" : "cloth", tint > 0.6 ? STEEL : [0.5, 0.42, 0.3], [0.26, 0.2, 0.2], [(tint - 0.5) * w * 0.8, h, 0], tint * 3);
  },
  shelf(box, { w, d, h, tint }, paint) {
    for (const s of [-1, 1]) box("wood", paint, [0.05, h, d], [(s * w) / 2, 0, 0]);
    for (let i = 0; i < 4; i++) {
      box("wood", paint, [w, 0.04, d], [0, 0.25 + i * 0.5, 0], i === 2 && tint < 0.4 ? 0.06 : 0);
      for (let k = 0; k < 4; k++) if ((tint * (i * 7 + k * 3 + 1)) % 1 > 0.45) box("cloth", rgb(CLOTH[(i + k) % CLOTH.length]), [0.14, 0.24, d * 0.7], [(k - 1.5) * w * 0.23, 0.29 + i * 0.5, 0], (tint - 0.5) * 0.4);
    }
  },
  wardrobe(box, { w, d, h, tint }, paint) {
    const c = paint.map((v) => v * 0.62);
    box("wood", c, [w, h, d], [0, 0, 0]);
    box("wood", c.map((v) => v * 0.8), [w + 0.08, 0.07, d + 0.05], [0, h, 0]);
    box("wood", DARK, [0.02, h - 0.2, 0.02], [0, 0.1, d / 2]);
    if (tint > 0.5) box("cloth", rgb(CLOTH[Math.floor(tint * 17) % CLOTH.length]), [w * 0.5, 0.16, 0.3], [0.1, h + 0.07, 0], 0.1);
  },
  stove(box, { w, d, h }) {
    box("metal", [0.55, 0.54, 0.5], [w, h, d], [0, 0, 0]);
    for (const [x, z] of [[-0.15, -0.12], [0.15, -0.12], [-0.15, 0.12], [0.15, 0.12]]) box("metal", [0.05, 0.05, 0.05], [0.17, 0.03, 0.17], [x, h, z]);
    box("metal", [0.05, 0.05, 0.05], [w * 0.7, 0.3, 0.02], [0, 0.25, d / 2]);
    box("metal", STEEL, [0.24, 0.16, 0.24], [0.15, h + 0.03, 0.1], 0.4);
  },
  sofa(box, { w, d }, paint, cloth) {
    box("cloth", cloth, [w, 0.36, d], [0, 0.04, 0]);
    box("cloth", cloth.map((v) => v * 0.85), [w, 0.7, 0.16], [0, 0.04, -d / 2 + 0.08]);
    for (const s of [-1, 1]) box("cloth", cloth.map((v) => v * 0.92), [0.16, 0.52, d], [s * (w / 2 - 0.08), 0.04, 0]);
    for (const s of [-1, 1]) box("cloth", cloth.map((v) => v * 1.18), [w / 2 - 0.2, 0.1, d - 0.2], [s * (w / 4 - 0.06), 0.4, 0.07], s * 0.05);
  },
  radiator(box, { w, h }) {
    for (let i = 0; i < 11; i++) box("metal", [0.6, 0.59, 0.55], [0.06, h - 0.08, 0.11], [((i - 5) * w) / 11, 0.08, 0]);
  },
  crates(box, { tint }) {
    const c = [0.5, 0.44, 0.33];
    box("wood", c, [0.5, 0.42, 0.46], [-0.24, 0, 0], 0.05);
    box("wood", c.map((v) => v * 0.8), [0.42, 0.36, 0.42], [0.26, 0, 0], -0.1);
    if (tint > 0.4) box("wood", c.map((v) => v * 1.1), [0.4, 0.36, 0.4], [-0.2, 0.42, 0], 0.25);
  },
  rug(box, { w, d, h }, paint, cloth) {
    box("cloth", cloth.map((v) => v * 0.6), [w, h, d], [0, 0, 0]);
    box("cloth", cloth, [w - 0.24, h, d - 0.24], [0, 0.004, 0]);
    box("cloth", [0.42, 0.36, 0.24], [w - 0.6, h, d - 0.6], [0, 0.008, 0]);
    box("cloth", cloth.map((v) => v * 0.8), [w - 0.72, h, d - 0.72], [0, 0.012, 0]);
  },
  runner(box, { w, d, h }) {
    box("cloth", [0.36, 0.045, 0.04], [w, h, d], [0, 0, 0]);
    for (const s of [-1, 1]) box("cloth", [0.5, 0.36, 0.12], [w, h, 0.07], [0, 0.003, s * (d / 2 - 0.12)]);
  },
  mattress(box, { w, d, h, tint }, paint, cloth) {
    box("cloth", [0.5, 0.47, 0.4], [w, h, d], [0, 0, 0]);
    box("cloth", [0.62, 0.6, 0.54], [0.36, 0.1, d * 0.7], [-w / 2 + 0.24, h, 0.04], 0.12);
    box("cloth", cloth, [w * 0.55, 0.05, d * 0.95], [w * 0.17, h, (tint - 0.5) * 0.4], (tint - 0.5) * 0.5);
  },
  boards(box, { w, d, tint }) {
    for (let i = 0; i < 4; i++) box("wood", [0.45, 0.38, 0.3], [w * (0.6 + 0.4 * ((tint * (i + 3) * 7) % 1)), 0.03, 0.13], [(tint - 0.5) * 0.4, 0.012 * i, (i - 1.5) * d * 0.24], ((tint * (i + 1) * 5) % 1) - 0.5);
  },
  papers(box, { w, d, tint }) {
    for (let i = 0; i < 9; i++) box("cloth", PAPER.map((v) => v * (0.8 + 0.25 * ((tint * i * 11) % 1))), [0.21, 0.004, 0.3], [(((tint * (i + 1) * 7.3) % 1) - 0.5) * w, 0.002 * i, (((tint * (i + 1) * 3.7) % 1) - 0.5) * d], i * 1.3 + tint);
  },
  glass(box, { w, d, tint }) {
    for (let i = 0; i < 10; i++) box("metal", [0.4, 0.48, 0.5], [0.05 + ((tint * i * 3) % 0.1), 0.006, 0.07], [(((tint * (i + 1) * 7.3) % 1) - 0.5) * w, 0, (((tint * (i + 1) * 3.7) % 1) - 0.5) * d], i);
  },
};
