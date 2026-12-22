// The places of level/places.js drawn: hedges, gravestones, pews, market stalls, tents and lorries, the belfry, and a
// river cut into the ground with its quays, its water and its bridges. Tall things let one see the player behind them.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { seeded } from "../core/sim.js";
import { clock } from "../three/environment.js";
import { instanced, place, seeThrough } from "./portview.js";
import { metreUVs } from "./townkit.js";

/** Kinds of map.cover drawn here (or by a model over them), not by townview.js. */
export const LAID = new Set(["hedge", "grave", "pew", "stall", "bank", "solid"]);
const BED = 1.35; // metres from the quay down to the water
const AWNINGS = [[0x8e1f18, 0xb8aa8c], [0x184a5c, 0xb5ac96], [0xa2620f, 0xbcae90], [0x35561f, 0xb4ab92]];
const GOODS = [0xc7502e, 0xd9a13a, 0x6f8f3a, 0x8c5a3a, 0xc9b48a, 0x7a2f4a];

/** A hole in the ground (everything in the scene now) where the river runs. One river a map. */
export function openRiver(scene, renderer, water) {
  if (!water.length) return;
  if (water.length > 1) throw new Error("map.town.water: one river a map (one bridge zone in level.json)");
  const [x0, y0, x1, y1] = water[0];
  renderer.localClippingEnabled = true;
  // kept: whatever lies on the dry side of any one bank
  const banks = [[-1, 0, x0], [1, 0, -x1], [0, 1, y0], [0, -1, -y1]].map(([nx, nz, c]) => new THREE.Plane(new THREE.Vector3(nx, 0, nz), c));
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) if (m && !m.isShaderMaterial) Object.assign(m, { clippingPlanes: banks, clipIntersection: true, clipShadows: true });
  });
}

const surface = (s, color = 0xffffff, more = {}) => new THREE.MeshStandardMaterial({ map: s.diff, normalMap: s.nor, roughnessMap: s.arm, color, roughness: 1, ...more });
const tinted = (g, hex, k = 1) => {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  g.setAttribute("color", new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3] * k), 3));
  return g;
};
/** A box w x h x d with its foot at height z over (x, y), turned with a segment. */
const boxAt = (w, h, d, x, y, z, yaw = 0) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0).rotateY(yaw).translate(x, z, -y);

function add(scene, list, material, { cast = true, name = "place" } = {}) {
  if (!list.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))), material);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  mesh.name = name;
  scene.add(mesh);
  return mesh;
}

const mix = (p) => {
  const s = Math.sin(p) * 43758.5453;
  return s - Math.floor(s);
};

/** A clipped hedge along a segment: a box with its faces pushed in and out, light where a twig sticks out. */
function hedge([ax, ay, bx, by], lift) {
  const len = Math.hypot(bx - ax, by - ay) + 0.4;
  const [w, h] = [0.85, 1.08];
  const g = new THREE.BoxGeometry(len, h, w, Math.ceil(len / 0.13), 8, 6).translate(0, h / 2, 0).toNonIndexed();
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const n = mix(Math.round(x * 50) * 1.3 + Math.round(y * 50) * 7.7 + Math.round(z * 50) * 3.1 + ax); // the same corner, the same push
    const m = mix(Math.round(x * 4) * 2.3 + ay);
    const round = 1 - 0.16 * Math.max(0, y / h - 0.75) * 4;
    pos.setXYZ(i, x + (n - 0.5) * 0.09, Math.max(0, y + (n - 0.5) * 0.13 + (m - 0.5) * 0.06 * (y > 0.9 ? 1 : 0)), z * round + (mix(n * 91) - 0.5) * 0.13);
    const k = (0.35 + 0.65 * (y / h)) * (0.65 + 0.6 * n);
    col.set([0.1 * k, 0.2 * k, 0.045 * k], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g.rotateY(Math.atan2(by - ay, bx - ax)).translate((ax + bx) / 2, lift(ax, ay) + 0.04, -(ay + by) / 2);
}

function pew([ax, ay, bx, by], lift, wood) {
  const len = Math.hypot(bx - ax, by - ay);
  const yaw = Math.atan2(by - ay, bx - ax);
  const [x, y, z] = [(ax + bx) / 2, (ay + by) / 2, lift(ax, ay) + 0.12];
  const c = 0x9a6a42;
  // the back towards the west door, the seat towards the altar
  wood.push(tinted(metreUVs(boxAt(len, 0.95, 0.07, x - 0.16, y, z, yaw)), c), tinted(metreUVs(boxAt(len, 0.06, 0.44, x + 0.1, y, z + 0.42, yaw)), c, 1.15));
  for (const [ex, ey] of [[ax, ay], [bx, by]]) wood.push(tinted(metreUVs(boxAt(0.07, 0.78, 0.5, ex + 0.06, ey, z, yaw)), c, 0.8));
}

/** A market stall: a table with goods, four posts, a striped awning sagging between them. */
function stall([ax, ay, bx, by], lift, rnd, { wood, goods, cloth }) {
  const len = Math.hypot(bx - ax, by - ay);
  const yaw = Math.atan2(by - ay, bx - ax);
  const [x, y, z] = [(ax + bx) / 2, (ay + by) / 2, lift(ax, ay) + 0.05];
  wood.push(tinted(metreUVs(boxAt(len, 0.07, 1.0, x, y, z + 0.86, yaw)), 0xa88a62), tinted(metreUVs(boxAt(len - 0.1, 0.84, 0.74, x, y, z, yaw)), 0x7d6244));
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6 - 0.5;
    if (rnd() < 0.25) continue;
    const c = GOODS[Math.floor(rnd() * GOODS.length)];
    wood.push(tinted(metreUVs(boxAt(len / 7, 0.12, 0.62, x, y + t * len, z + 0.93, yaw)), 0x8a6f4c));
    for (let k = 0; k < 7; k++) goods.push(tinted(new THREE.IcosahedronGeometry(0.075, 0).translate(x + (rnd() - 0.5) * 0.5, z + 1.07 + rnd() * 0.05, -(y + t * len + (rnd() - 0.5) * (len / 9))), c, 0.75 + rnd() * 0.4));
  }
  for (const [px, py] of [[-0.75, -0.5], [0.75, -0.5], [-0.75, 0.5], [0.75, 0.5]]) wood.push(tinted(metreUVs(boxAt(0.06, px < 0 ? 2.05 : 2.35, 0.06, x + px, y + py * (len - 0.1), z)), 0x8d7350));
  const [dark, pale] = AWNINGS[Math.floor(rnd() * AWNINGS.length)];
  const n = Math.round(len / 0.33);
  const torn = rnd() < 0.4 ? Math.floor(rnd() * n) : -1;
  for (let i = 0; i < n; i++) {
    if (i === torn || i === torn + 1) continue;
    const g = new THREE.PlaneGeometry(1.75, len / n, 6, 1).rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const u = pos.getX(k) / 1.75;
      pos.setY(k, 2.22 + u * 0.32 - 0.13 * Math.cos(u * Math.PI) + 0.02 * mix(i * 7 + k));
    }
    g.computeVertexNormals();
    cloth.push(tinted(g.translate(x, z, -(y + ((i + 0.5) / n - 0.5) * len)), i % 2 ? pale : dark));
  }
}

function waterMaterial(sky) {
  const m = new THREE.MeshStandardMaterial({ color: 0x24382f, roughness: 0.34, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: clock, uSky: { value: new THREE.Color(sky) } });
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt; varying vec2 vBank;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz; vBank = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vAt; varying vec2 vBank; uniform float uTime; uniform vec3 uSky;
        float wh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }
        float swell(vec2 p) { return wn(p * vec2(1.6, 0.7) + vec2(0.0, uTime * 0.55)) * 0.55 + wn(p * vec2(3.7, 1.9) + vec2(uTime * 0.12, uTime * 0.9)) * 0.3 + wn(p * 8.3 + vec2(0.0, uTime * 1.6)) * 0.15; }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float wave = swell(vAt.xz);
        float edge = min(vBank.x, 1.0 - vBank.x) * 12.0; // metres to the nearer quay
        diffuseColor.rgb *= mix(0.55, 1.25, smoothstep(0.0, 4.0, edge)) * (0.8 + 0.4 * wave);
        float foam = smoothstep(0.62, 0.8, wn(vAt.xz * 2.4 + vec2(0.0, uTime * 0.7)) + 0.35 * smoothstep(1.1, 0.0, edge) - 0.12);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.57, 0.52), foam * 0.28 * smoothstep(0.8, 0.0, edge));`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        float e = 0.12; vec2 slope = vec2(swell(vAt.xz + vec2(e, 0.0)) - wave, swell(vAt.xz + vec2(0.0, e)) - wave) / e;
        normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x * 0.16, 1.0, -slope.y * 0.16)), 0.0)).xyz);`)
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += uSky * (0.3 + 0.85 * smoothstep(0.4, 0.78, wave));");
  };
  m.customProgramCacheKey = () => "river";
  return m;
}

function river(scene, town, lift, kit, sky) {
  const [x0, y0, x1, y1] = town.water[0];
  const z = lift(x0 - 1, (y0 + y1) / 2);
  const [w, d] = [x1 - x0, y1 - y0 + 60];
  const water = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, z - BED, -(y0 + y1) / 2), waterMaterial(sky));
  water.receiveShadow = true;
  water.name = "river";
  scene.add(water);
  const stone = [];
  const wood = [];
  const [cy, len] = [(y0 + y1) / 2, y1 - y0];
  for (const [x, s] of [[x0, -1], [x1, 1]]) {
    stone.push(boxAt(0.5, BED + 0.6, len, x + s * 0.24, cy, z - BED - 0.5)); // the quay wall
    for (let y = y0 + 0.75; y < y1; y += 1.5) if (!town.bridges.some(([, a, , b]) => y > a - 0.7 && y < b + 0.7)) stone.push(boxAt(0.62, 0.14, 1.46, x + s * 0.22, y, z + 0.1)); // coping stones
  }
  for (const [a, b, c, e, kind] of town.bridges) {
    const [mx, my, wide, deep] = [(a + c) / 2, (b + e) / 2, c - a, e - b];
    if (kind === "foot") {
      for (let x = a + 0.12; x < c; x += 0.25) wood.push(tinted(metreUVs(boxAt(0.21, 0.07, deep + 0.1 * mix(x * 9), x, my, z + 0.05 + 0.015 * mix(x * 3))), 0xa58a68, 0.8 + 0.4 * mix(x * 17)));
      for (const y of [b + 0.05, e - 0.05]) {
        wood.push(tinted(metreUVs(boxAt(wide, 0.18, 0.14, mx, y, z - 0.12)), 0x7a6248), tinted(metreUVs(boxAt(wide, 0.06, 0.07, mx, y, z + 0.95)), 0x8a7050));
        for (let x = a + 0.4; x < c; x += 1.6) wood.push(tinted(metreUVs(boxAt(0.08, 0.95, 0.08, x, y, z + 0.02)), 0x8a7050));
      }
      for (let x = a + 2; x < c - 1; x += 3) wood.push(tinted(metreUVs(boxAt(0.24, BED + 1, deep + 0.4, x, my, z - BED - 1)), 0x5f4c38));
      continue;
    }
    stone.push(boxAt(wide, 0.7, deep + 0.3, mx, my, z - 0.68)); // the deck under the street
    for (const x of [mx - 3.2, mx + 3.2]) stone.push(boxAt(1.5, BED + 0.5, deep + 1.2, x, my, z - BED - 0.6)); // piers with their cutwaters
  }
  add(scene, stone.map((g) => metreUVs(g)), surface(kit.surfaces.concrete, 0xb9b4a8), { name: "quay" });
  add(scene, wood, surface(kit.surfaces.wood, 0xffffff, { vertexColors: true }), { name: "footbridge" });
}

/** The belfry: four walls of plaster with a window each, a cornice, a slate roof with a cross on it. */
function belfry(scene, { at: [x, y], len }, lift, kit) {
  const z = lift(x, y);
  const H = 9;
  const plaster = [boxAt(len, H, len, x, y, z)];
  const stone = [boxAt(len + 0.3, 0.3, len + 0.3, x, y, z), boxAt(len + 0.35, 0.28, len + 0.35, x, y, z + 5.9), boxAt(len + 0.45, 0.35, len + 0.45, x, y, z + H - 0.1)];
  const dark = [];
  for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [0, 1]]) dark.push(boxAt(dx ? 0.06 : 1.0, 1.9, dx ? 1.0 : 0.06, x + (dx * len) / 2, y + (dy * len) / 2, z + 6.5));
  const roof = new THREE.ConeGeometry(len * 0.78, 3.4, 4).rotateY(Math.PI / 4).translate(x, z + H + 1.9, -y);
  const cross = [boxAt(0.09, 1.2, 0.09, x, y, z + H + 3.5), boxAt(0.6, 0.09, 0.09, x, y, z + H + 4.25)];
  const tall = { name: "belfry" };
  add(scene, plaster.map((g) => metreUVs(g)), seeThrough(surface(kit.surfaces.plaster, 0xe6e0d2)), tall);
  add(scene, stone.map((g) => metreUVs(g)), seeThrough(surface(kit.surfaces.concrete, 0xc9c2b2)), tall);
  add(scene, [...dark, ...cross], seeThrough(new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 0.8 })), tall);
  add(scene, [roof], seeThrough(new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.75, flatShading: true })), tall);
}

/** A stone fountain: an eight-sided basin half full of green water, a pillar, a bowl run dry. */
function fountain(scene, [x, y, r], lift, kit, sky) {
  const z = lift(x, y);
  const turned = (pts, n) => metreUVs(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), n).toNonIndexed().rotateY(Math.PI / 8).translate(x, z, -y));
  const basin = turned([[r, 0], [r, 0.62], [r + 0.1, 0.66], [r + 0.1, 0.8], [r - 0.28, 0.8], [r - 0.28, 0.3], [0.5, 0.3]], 8);
  const pillar = turned([[0.52, 0.3], [0.5, 0.55], [0.26, 0.7], [0.2, 1.3], [0.3, 1.5], [0.95, 1.72], [1.02, 1.86], [0.92, 1.86], [0.3, 1.68], [0.16, 1.7], [0.14, 2.1], [0.22, 2.2], [0.1, 2.42], [0, 2.5]], 20);
  basin.computeVertexNormals();
  add(scene, [basin, pillar], surface(kit.surfaces.concrete, 0xd8d2c4, { side: THREE.DoubleSide }), { name: "fountain" });
  const water = new THREE.Mesh(new THREE.CircleGeometry(r - 0.27, 8).rotateX(-Math.PI / 2).rotateY(Math.PI / 8).translate(x, z + 0.55, -y), waterMaterial(sky));
  water.name = "fountain-water";
  scene.add(water);
}

const YARD = { tent: [2.5, 0], truck: [2.65, 0], humvee: [2.2, 0], altar: [0.95, 0.12] }; // metres tall, off the ground

/** Everything of the places that is not ground or houses. weather: skies.js (what the river mirrors). */
export function buildPlaces(scene, map, lift, kit, models, weather = {}) {
  const town = map.town ?? {};
  const rnd = seeded(23);
  const at = Object.fromEntries([...LAID].map((k) => [k, map.cover.filter((c) => c[4] === k)]));
  add(scene, at.hedge.map((s) => hedge(s, lift)), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), { name: "hedge" });
  const altars = (town.models ?? []).filter((o) => o.kind === "altar");
  const [wood, goods, cloth] = [[], [], []];
  for (const s of at.pew) if (!altars.some(({ at: [x] }) => Math.abs(x - s[0]) < 0.1)) pew(s, lift, wood);
  for (const s of at.stall) stall(s, lift, rnd, { wood, goods, cloth });
  add(scene, wood, surface(kit.surfaces.wood, 0xffffff, { vertexColors: true }), { name: "joinery" });
  add(scene, goods, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true }), { cast: false, name: "goods" });
  add(scene, cloth, seeThrough(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide })), { name: "awnings" });
  for (const o of town.rounds ?? []) if (o[3] === "fountain") fountain(scene, o, lift, kit, weather.sky ?? 0x3c4c5c);
  if (town.water?.length) river(scene, town, lift, kit, weather.sky ?? 0x3c4c5c);
  for (const o of town.models ?? []) if (o.kind === "belfry") belfry(scene, o, lift, kit);
  if (!models) return;
  if (models.has("grave"))
    for (const [ax, ay, bx, by] of at.grave) {
      const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
      const t = models.pick("grave", ax * 7 + ay * 3);
      const k = (1.05 + rnd() * 0.15) / t.size[1];
      models.put(t, [{ x, y, yaw: Math.PI / 2 + (rnd() - 0.5) * 0.16, sx: k * 1.25, sy: k, sz: k * 1.2 }], lift);
      if (models.has("slab") && rnd() < 0.75) {
        const slab = models.pick("slab", ay * 5);
        models.put(slab, [{ x: x + 1.15, y, yaw: (rnd() - 0.5) * 0.08, sx: 0.85, sy: 0.6, sz: 0.85 }], lift);
      }
    }
  // tall models, each kind in one go
  const wanted = [...(town.models ?? []), ...(town.rounds ?? []).filter((r) => r[3] === "tower").map(([x, y, r]) => ({ kind: "tower", at: [x, y], yaw: 0, len: r * 2, wide: r * 2 }))];
  for (const kind of new Set(wanted.map((o) => o.kind))) {
    if (!models.has(kind)) continue;
    const t = models.pick(kind, 0);
    const [tall, up] = YARD[kind] ?? [];
    const spots = wanted.filter((o) => o.kind === kind).map(({ at: [x, y], yaw, len, wide }) => {
      const k = len / t.size[0];
      return place(x, y, lift(x, y) + (up ?? 0) + 0.03, yaw + (Math.round(x) % 2 ? Math.PI : 0), k, tall ? tall / t.size[1] : k, wide / t.size[2]);
    });
    instanced(scene, t, spots);
  }
}
