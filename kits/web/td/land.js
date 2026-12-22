// The shape of the land: hills outside the field and on it, a river with its banks, bridges where roads cross it.
// Only the picture: the rules (sim.js) know the river and the woods, but not how high anything is.
import * as THREE from "three";
import { seeded } from "../core/sim.js";
import { natural, rounded } from "./route.js";
import { RIVER_HALF } from "./sim.js";
import { weathered } from "./units.js";
import { buildSweethomeWater } from "./ocean.js";

// the battlefield is a slab of earth floating in the dark, cut off on every side (as in Cinderwatch):
// metres of land around the field on the sides, in front (towards the camera) and behind
const SIDE = 6;
const FRONT = 3;
const BACK = 9;
export const BOTTOM = -7; // the underside of the slab
const BED = 1.5; // how deep the river cuts in
const BANK = 1.8; // metres of slope on each side
export const WATER = -0.8;
const DECK = 0.35;

// smooth value noise, 0..1
export function noise(seed) {
  const rnd = seeded(seed);
  const N = 256;
  const t = Array.from({ length: N * N }, () => rnd());
  return (x, y) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const s = (v) => v * v * (3 - 2 * v);
    const [u, v] = [s(x - i), s(y - j)];
    const at = (a, b) => t[(((a % N) + N) % N) + (((b % N) + N) % N) * N];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}
export const fbm = (n, x, y) => n(x, y) * 0.55 + n(x * 2.1 + 7, y * 2.1) * 0.3 + n(x * 4.3, y * 4.3 + 3) * 0.15;
export const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// the slab: the field with land around it, and every road start on it
export function slabOf(map) {
  const [x0, y0, x1, y1] = map.size;
  const b = [x0 - SIDE, y0 - FRONT, x1 + SIDE, y1 + BACK];
  for (const pts of Object.values(map.roads)) {
    const [x, y] = pts[0];
    b[0] = Math.min(b[0], x - 1.5);
    b[1] = Math.min(b[1], y - 1.5);
    b[2] = Math.max(b[2], x + 1.5);
    b[3] = Math.max(b[3], y + 1.5);
  }
  return b;
}

// the part of a line that lies on the slab (each segment clipped to the box)
export function clipLine(pts, [x0, y0, x1, y1]) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [dx, dy] = [pts[i + 1][0] - ax, pts[i + 1][1] - ay];
    let [t0, t1] = [0, 1];
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) t1 = -1; continue; }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (t0 > t1) continue;
    for (const t of [t0, t1]) {
      const pt = [ax + dx * t, ay + dy * t];
      const last = out.at(-1);
      if (!last || Math.hypot(last[0] - pt[0], last[1] - pt[1]) > 1e-6) out.push(pt);
    }
  }
  return out;
}

// a line goes on to the edge of the slab
function extend(pts, slab, start = true, end = false) {
  const far = (a, b) => {
    const k = 200 / Math.hypot(a[0] - b[0], a[1] - b[1]);
    return [a[0] + (a[0] - b[0]) * k, a[1] + (a[1] - b[1]) * k];
  };
  return clipLine([...(start ? [far(pts[0], pts[1])] : []), ...pts, ...(end ? [far(pts.at(-1), pts.at(-2))] : [])], slab);
}
export const REACH = 95; // metres of country round the slab when the land goes on (beyond.js)
export const wideOf = ([x0, y0, x1, y1]) => [x0 - REACH, y0 - REACH, x1 + REACH, y1 + REACH];
const farRoads = (map, box) => Object.values(map.roads).map((pts, k) => extend(natural(pts, k + 1), box));
const farRiver = (map, box) => (map.river ? extend(rounded(map.river, 6), box, true, true) : null);
export const roadsOf = (map) => Object.values(map.roads).map((pts, k) => extend(natural(pts, k + 1), slabOf(map))); // the same road the enemies drive
export const riverOf = (map) => (map.river ? extend(rounded(map.river, 6), slabOf(map), true, true) : null);

// rock steps: the slope between two levels is steep, the levels are flat
export const terrace = (h, step) => {
  const k = h / step;
  const f = k - Math.floor(k);
  return (Math.floor(k) + smooth(0.55, 0.95, f)) * step;
};

export function lineDistance(lines, x, y) {
  let best = Infinity;
  for (const pts of lines)
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [dx, dy] = [pts[i + 1][0] - ax, pts[i + 1][1] - ay];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
  return best;
}

// height of the ground, and of what drives on it (a bridge deck over the river). open: the land goes on past the slab,
// roads and river too, to low hills in the haze; a coast's back is the mainland and its other sides the sea
export function shapeLand(map, n, open = false) {
  const [x0, y0, x1, y1] = map.size;
  const roads = roadsOf(map);
  const river = riverOf(map);
  const wide = open ? wideOf(slabOf(map)) : null;
  const [ways, stream] = open ? [farRoads(map, wide), farRiver(map, wide)] : [roads, river];
  const level = map.flat || (open && map.theme === "city"); // a town stands on level ground, not between cliffs
  const hills = map.hills ?? [];
  const outside = (x, y) => Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(y0 - y, y - y1, 0));
  const water = (x, y) => (stream ? lineDistance([stream], x, y) : Infinity);
  const knolls = (x, y) => hills.reduce((s, [hx, hy, r, h]) => s + terrace(h * smooth(r, r * 0.25, Math.hypot(x - hx, y - hy)), Math.max(0.6, h / 2)), 0); // stepped mounds
  const slab = slabOf(map);
  const height = (x, y) => {
    const w = water(x, y);
    const gap = smooth(2.5, 6, lineDistance(ways, x, y)) * smooth(RIVER_HALF + 1, RIVER_HALF + 5, w); // roads and the river run through gorges
    const front = y < y0 ? 0.3 : 1; // the edge towards the camera stays low, so the field is seen
    const out = outside(x, y) + (fbm(n, x * 0.2 + 11, y * 0.2) - 0.5) * 2.4;
    const off = open ? Math.hypot(Math.max(slab[0] - x, x - slab[2], 0), Math.max(slab[1] - y, y - slab[3], 0)) : 0;
    const cliff = (level ? 0 : 1) * smooth(0.8, 3.2, out) * gap * front * (1 - 0.55 * smooth(4, 26, off)) * terrace(2.4 + fbm(n, x * 0.09 + 5, y * 0.09) * 5.5 + smooth(3, 9, out) * 2, 1.7);
    const rolling = ((fbm(n, x * 0.07 + 30, y * 0.07) - 0.5) * 1.8 + (fbm(n, x * 0.16 + 3, y * 0.16) - 0.5) * 0.5) * smooth(3, 8, w) * (level ? smooth(0, 6, outside(x, y)) : 1); // swells and dips, even in the field (a town is flat)
    const ragged = w + (fbm(n, x * 0.18 + 7, y * 0.18) - 0.5) * 2.2; // banks are not ruler-straight
    const cut = BED * smooth(RIVER_HALF + BANK, RIVER_HALF - 0.5, ragged);
    // the far country: long swells that grow with the distance, lower on the side the camera looks in from
    const hillsOff = off ? smooth(10, 60, off) * smooth(3, 16, lineDistance(ways, x, y)) * smooth(RIVER_HALF + 2, RIVER_HALF + 16, w) * (y < y0 ? 0.45 : 1) * (fbm(n, x * 0.028 + 60, y * 0.028) * 15 - 3.5) : 0;
    let h = cliff + knolls(x, y) + rolling + hillsOff - cut;
    // Coastal peninsula: taper outer sea edges smoothly below WATER (-0.8) into a natural sandy/rocky seabed
    if (map.theme === "coast") {
      const roadKeep = smooth(3.6, 1.4, lineDistance(ways, x, y)); // keep coastal approach roads above tide
      const coastOut = Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(y0 - y, 0)) + (fbm(n, x * 0.15 + 19, y * 0.15) - 0.5) * 2.4;
      const seaDrop = 3.2 * smooth(1.6, 5.8, coastOut) * (1 - roadKeep * 0.92);
      h -= seaDrop * (open ? smooth(y1 + 16, y1 + 4, y) : 1);
      if (open) {
        // the shore falls away under the sea on three sides, ragged; behind lies the mainland
        const sea = Math.max(x0 - x, x - x1, 0) + Math.max(y0 - y, 0) + (fbm(n, x * 0.07 + 80, y * 0.07) - 0.5) * 9;
        const keep = roadKeep * smooth(26, 10, off);
        h -= 17 * smooth(3, 17, sea) * smooth(y1 + 26, y1 + 6, y + (fbm(n, x * 0.05, 12) - 0.5) * 16) * (1 - keep);
      }
    }
    return h;
  };
  const bridges = river ? findBridges(ways, stream, height) : [];
  const groundAt = (x, y) => {
    for (const b of bridges) {
      const along = (x - b.a[0]) * b.ux + (y - b.a[1]) * b.uy;
      const across = Math.abs(-(x - b.a[0]) * b.uy + (y - b.a[1]) * b.ux);
      if (along > -0.5 && along < b.len + 0.5 && across < 2.6) return b.deck;
    }
    return height(x, y);
  };
  return { height, groundAt, roads, river, water, outside, bridges, slab, wide, ways, stream };
}

// where a road runs over the cut of the river: one straight span from bank to bank
function findBridges(roads, river, height) {
  const out = [];
  const wet = (x, y) => lineDistance([river], x, y) < RIVER_HALF + BANK;
  for (const pts of roads) {
    let start = null;
    let prev = null;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d <= len; d += 0.25) {
        const p = [ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len];
        if (wet(...p) && !start) start = prev ?? p;
        if (!wet(...p) && start) {
          const len2 = Math.hypot(p[0] - start[0], p[1] - start[1]);
          out.push({ a: start, len: len2, ux: (p[0] - start[0]) / len2, uy: (p[1] - start[1]) / len2, deck: Math.max(height(...start), height(...p), WATER + 0.6) + DECK });
          start = null;
        }
        prev = p;
      }
    }
  }
  return out;
}

// moving ripples: a tiling normal map made from noise
function rippleMap() {
  const S = 256;
  const n = noise(77);
  const h = (i, j) => fbm(n, ((i + S) % S) / 16, ((j + S) % S) / 16) + fbm(n, ((i + S) % S) / 5 + 50, ((j + S) % S) / 5) * 0.3;
  const data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const dx = (h(i + 1, j) - h(i - 1, j)) * 6;
      const dy = (h(i, j + 1) - h(i, j - 1)) * 6;
      const l = Math.hypot(dx, dy, 1);
      data.set([((-dx / l) * 0.5 + 0.5) * 255, ((-dy / l) * 0.5 + 0.5) * 255, (1 / l) * 255, 255], (j * S + i) * 4);
    }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// Sweethome-grade water: animated Gerstner waves, Beer-Lambert depth absorption, Fresnel sky reflection & Voronoi surf foam
export function buildWater(scene, river, opts = {}) {
  return buildSweethomeWater(scene, {
    river,
    slab: opts.slab,
    height: opts.height,
    waterY: WATER,
    isCoast: Boolean(opts.isCoast),
    open: Boolean(opts.open),
  });
}

// concrete spans with railings and two piers
export function buildBridges(scene, bridges) {
  const concrete = weathered(new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.9 }), { camo: false });
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a4d4f, roughness: 0.6, metalness: 0.5 });
  for (const b of bridges) {
    const g = new THREE.Group();
    const len = b.len + 1.2;
    const part = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    };
    part(new THREE.BoxGeometry(len, 0.4, 5.2), concrete, len / 2 - 0.6, -0.2, 0);
    for (const s of [-1, 1]) {
      part(new THREE.BoxGeometry(len, 0.35, 0.25), concrete, len / 2 - 0.6, 0.17, s * 2.5);
      part(new THREE.BoxGeometry(len, 0.07, 0.07), steel, len / 2 - 0.6, 0.85, s * 2.5);
      for (let x = 0; x <= len; x += 1.6) part(new THREE.BoxGeometry(0.08, 0.55, 0.08), steel, x - 0.6, 0.6, s * 2.5);
    }
    for (const k of [0.33, 0.67]) part(new THREE.BoxGeometry(0.7, 2.6, 4.2), concrete, b.len * k, -1.6, 0);
    g.position.set(b.a[0], b.deck, -b.a[1]);
    g.rotation.y = Math.atan2(b.uy, b.ux);
    scene.add(g);
  }
}
