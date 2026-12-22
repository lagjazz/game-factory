// A generated town (map.town, gf level-make) drawn in grey boxes: paving, floors, walls cut at one storey so
// the camera sees into the rooms, sills under windows, knee-high ruins, cars, sandbags, planters, tanks.
// The boxes keep the sizes of the building contract (docs/guides/20-level-layout.md), so models can replace them.
// Walls of one look are merged into one mesh: a town is hundreds of pieces.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { seeded } from "../core/sim.js";
import { HIGH, LOW, THICK } from "./map.js";
import { houseParts, kitMaterials } from "./townkit.js";
import { alongSegment, overBox, standing } from "./props.js";
import { litter } from "./interiors.js";
import { LAID, buildPlaces } from "./placesview.js";
import { buildStreets } from "./streets.js";

const LOOK = {
  street: [0x45433f, 0.95],
  pavement: [0x9a948a, 0.9],
  lane: [0x6f6a60, 0.95],
  plaza: [0xa59c8c, 0.9],
  yard: [0x75705f, 0.95],
  garden: [0x5d5a40, 0.97],
  fence: [0xb8ad9a, 0.92],
  floor: [0x7a5f44, 0.8],
  wall: [0xb8ad9a, 0.92],
  top: [0x3a332d, 0.95],
  sill: [0xa89c88, 0.92],
  ruin: [0x8f8271, 0.95],
  car: [0x3c4650, 0.6],
  sandbag: [0x8f7d55, 1],
  planter: [0x6a6a5e, 0.9],
  round: [0x7d776c, 0.85],
  rubble: [0x8b8072, 0.97],
  crate: [0x55603e, 0.8],
  wire: [0x5a5550, 0.5],
  pole: [0x5b4a3a, 0.9],
  lamp: [0x3d4044, 0.5],
  cable: [0x1c1c1c, 0.8],
  barrel: [0x6e3b22, 0.7],
  crater: [0x2e2924, 1],
  leaves: [0x3f5a2e, 0.9],
  backdrop: [0xa49a88, 0.95],
  roof: [0x4b3f37, 0.9],
};
// how tall each kind of cover is drawn (what stops bullets is map.js: tall kinds HIGH, the rest LOW)
const TALL_AS = { wall: HIGH, high: HIGH, sill: 0.95, ruin: 0.85, fence: 1.0, car: 1.45, sandbag: 0.9, planter: 0.75, crate: 0.8 };
const CAR = [4.2, 1.8];

// ---- paving: patterns from the world position, so slabs of any size tile without seams ----
const PATTERN = {
  street: "asphalt",
  pavement: "tiles(0.6)",
  plaza: "tiles(0.9)",
  floor: "boards",
  lane: "gravel",
  yard: "gravel",
  garden: "gravel",
};
const PAVING_GLSL = `
  float ph(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float pn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ph(i), ph(i + vec2(1, 0)), f.x), mix(ph(i + vec2(0, 1)), ph(i + vec2(1, 1)), f.x), f.y); }
  float grain(vec2 p) { return pn(p * 3.0) * 0.5 + pn(p * 11.0) * 0.3 + pn(p * 37.0) * 0.2; }
  vec3 asphalt(vec2 p, vec3 c) { float g = grain(p); float crack = smoothstep(0.012, 0.0, abs(pn(p * 0.7) - 0.5)) * step(0.55, pn(p * 0.23 + 4.0));
    return c * (0.8 + 0.45 * g) * (1.0 - crack * 0.3); }
  vec3 tiles(vec2 p, vec3 c, float size) { vec2 q = p / size; q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5; vec2 f = fract(q), i = floor(q);
    float joint = 1.0 - smoothstep(0.0, 0.05, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
    return c * (0.82 + 0.3 * ph(i) + 0.15 * (grain(p * 2.0) - 0.5)) * (1.0 - joint * 0.45); }
  vec3 boards(vec2 p, vec3 c) { vec2 q = vec2(p.x / 2.4, p.y / 0.18); q.x += ph(vec2(floor(q.y), 3.0)); vec2 f = fract(q), i = floor(q);
    float joint = 1.0 - smoothstep(0.0, 0.08, min(f.y, 1.0 - f.y)) * smoothstep(0.0, 0.01, min(f.x, 1.0 - f.x));
    return c * (0.8 + 0.35 * ph(i) + 0.2 * (pn(vec2(p.x * 9.0, i.y)) - 0.5)) * (1.0 - joint * 0.5); }
  vec3 gravel(vec2 p, vec3 c) { return c * (0.65 + 0.6 * grain(p * 2.5)) * (0.9 + 0.2 * step(0.7, ph(floor(p * 9.0)))); }
`;

/** A flat paving material: the pattern is drawn from world x and z. */
function paving(material, pattern) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPave;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPave = (modelMatrix * vec4(transformed, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vPave;\n${PAVING_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\ndiffuseColor.rgb = ${pattern.replace(/^(\w+)\((.*)\)$/, "$1(vPave, diffuseColor.rgb, $2)").replace(/^(\w+)$/, "$1(vPave, diffuseColor.rgb)")};`);
  };
  material.customProgramCacheKey = () => `paving-${pattern}`;
  return material;
}

function slab([x0, y0, x1, y1], top, thick, lift) {
  const g = new THREE.BoxGeometry(x1 - x0, thick, y1 - y0);
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  g.translate(cx, lift(cx, cy) + top - thick / 2, -cy);
  return g;
}

// ---- cut-away: a whole building at once (cutplan.js decides which): its walls sink to CUT and show a dark cut
// face, like a plan, so one sees into its rooms and which walls stand; above doors and windows and the upper
// storey go out of sight. Each vertex knows its building: attribute cut = (building + 1, its ground height).
const CUT = 1.0;
const POCHE = "vec3(0.045, 0.05, 0.06)"; // the cut face of a wall
export const CUTS = 256; // buildings a map may have
const cutPixels = new Uint8Array(CUTS * 4);
const cutTexture = new THREE.DataTexture(cutPixels, CUTS, 1, THREE.RGBAFormat);
cutTexture.needsUpdate = true;
export const cutMap = { value: cutTexture };

/** levels: [ground, upper] per building (cutplan.js), 0-1. */
export function setCuts(levels) {
  for (let i = 0; i * 2 < levels.length && i + 1 < CUTS; i++) {
    cutPixels[(i + 1) * 4] = Math.round(levels[i * 2] * 255);
    cutPixels[(i + 1) * 4 + 1] = Math.round(levels[i * 2 + 1] * 255);
  }
  cutTexture.needsUpdate = true;
}

const CUT_GLSL = {
  squash: `if (up > ${CUT.toFixed(2)}) { transformed.y -= lv.r * (min(up, ${HIGH.toFixed(2)}) - ${CUT.toFixed(2)}); vCap = lv.r * step(0.5, objectNormal.y); }`,
  hide: "if (up > 1.05) transformed.y -= lv.r * (up + 3.0); // sinks out of sight",
  upper: "transformed.y -= lv.g * (up + 3.0);",
};

function cutVertex(shader, mode) {
  shader.uniforms.cutMap = cutMap;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform sampler2D cutMap; attribute vec2 cut; varying float vCap;")
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        vec2 lv = texelFetch(cutMap, ivec2(int(cut.x + 0.5), 0), 0).rg; // how far this building is cut
        float up = (modelMatrix * vec4(transformed, 1.0)).y - cut.y;
        vCap = 0.0;
        ${CUT_GLSL[mode]}
      }`,
    );
}

/** Make a wall material cut away with its building (see setCuts). mode: squash (walls), hide (what is over the
 *  openings, window and door pieces), upper (the upper storey). Its geometry needs the cut attribute (tagCut). */
export function cutaway(material, mode = "squash") {
  const before = material.onBeforeCompile; // weathered() and the kit's walls have their own: keep them
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    cutVertex(shader, mode);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vCap;")
      .replace("#include <roughnessmap_fragment>", `diffuseColor.rgb = mix(diffuseColor.rgb, ${POCHE}, vCap);\n#include <roughnessmap_fragment>`);
  };
  material.customProgramCacheKey = () => `${key()}|cut-${mode}`;
  material.userData.cut = mode;
  return material;
}

/** The shadow a cut-away mesh casts: cut the same way, so a wall that is down casts no tall shadow. */
const depths = {};
export function cutDepth(mode) {
  if (depths[mode]) return depths[mode];
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    cutVertex(shader, mode);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvec3 objectNormal = vec3(0.0, 1.0, 0.0);");
  };
  m.customProgramCacheKey = () => `cut-depth-${mode}`;
  return (depths[mode] = m);
}

/** Give a geometry its building (index into the occluders, or -1 for none) and ground height. */
export function tagCut(g, which, ground) {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) [a[i * 2], a[i * 2 + 1]] = [which + 1, ground];
  g.setAttribute("cut", new THREE.BufferAttribute(a, 2));
  return g;
}

/**
 * What can hide the player, for cutplan.js: every building (its footprint, wall height and upper storey top)
 * then every lone high wall, map coordinates. at(x, y): the one standing at a place, or -1.
 */
export function occludersOf(map) {
  const houses = (map.town?.buildings ?? []).map((b) => ({ box: b.foot, low: HIGH, high: b.storeys > 1 ? HIGH + 3.1 : null }));
  const walls = (map.cover ?? []).filter(([, , , , kind]) => kind === "high" || (!map.town && kind === "wall")).map(([ax, ay, bx, by]) => ({ box: [Math.min(ax, bx) - THICK, Math.min(ay, by) - THICK, Math.max(ax, bx) + THICK, Math.max(ay, by) + THICK], low: HIGH, high: null, seg: [ax, ay, bx, by] }));
  const list = [...houses, ...walls];
  const at = (x, y) => {
    const h = houses.findIndex(({ box: [x0, y0, x1, y1] }) => x > x0 - 0.35 && x < x1 + 0.35 && y > y0 - 0.35 && y < y1 + 0.35);
    if (h >= 0) return h;
    const w = walls.findIndex(({ box: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
    return w >= 0 ? houses.length + w : -1;
  };
  return { list, at };
}

/** Tag every geometry of a list by where its middle stands. */
function tagAll(list, map, lift, occ) {
  const box = new THREE.Box3();
  const mid = new THREE.Vector3();
  for (const g of list) {
    box.setFromBufferAttribute(g.attributes.position).getCenter(mid);
    const [x, y] = [mid.x, -mid.z];
    tagCut(g, occ.at(x, y), lift(x, y));
  }
}

function bar(ax, ay, bx, by, height, width, lift, base = 0) {
  const len = Math.hypot(bx - ax, by - ay);
  const g = new THREE.BoxGeometry(len + (width === THICK ? THICK : 0), height, width, height > 1.5 || base > 1.5 ? Math.max(1, Math.ceil(len / 0.75)) : 1);
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  g.rotateY(Math.atan2(by - ay, bx - ax));
  g.translate(mx, Math.min(lift(ax, ay), lift(bx, by)) + base + height / 2 - 0.02, -my);
  return g;
}

/** Add the town to the scene; returns the meshes (one per look). */
/** A hand-made map has no town, only its scenery (gf map-dress): tanks are drawn as rounds, the rest as props. */
function looseTown(map) {
  const props = map.props ?? [];
  return { props: props.filter((p) => p.kind !== "tank"), rounds: props.filter((p) => p.kind === "tank").map(({ at: [x, y], r }) => [x, y, r, "tank"]) };
}

export function buildTown(scene, map, lift, dress = (m) => m, kit = null, models = null, weather = {}) {
  const t = map.town ?? looseTown(map); // typed cover (cars, sandbags...) and scenery are drawn here on any map
  const occ = occludersOf(map);
  const parts = Object.fromEntries(Object.keys(LOOK).map((k) => [k, []]));
  const rnd = seeded(7);
  const paved = buildStreets(scene, t, lift, kit, weather);
  const flat = paved ? {} : t;
  for (const r of flat.lanes ?? []) parts.lane.push(slab(r, 0.03, 0.1, lift));
  for (const r of flat.yards ?? []) parts.yard.push(slab(r, 0.035, 0.1, lift));
  for (const r of flat.gardens ?? []) parts.garden.push(slab(r, 0.04, 0.1, lift));
  for (const r of flat.plazas ?? []) parts.plaza.push(slab(r, 0.06, 0.1, lift));
  // a street: the road, and a pavement each side standing a kerb (14 cm) above it
  for (const [x0, y0, x1, y1] of flat.streets ?? []) {
    const across = x1 - x0 < y1 - y0;
    const walk = across ? Math.min(1.5, (x1 - x0) / 4) : Math.min(1.5, (y1 - y0) / 4);
    const [road, sides] = across
      ? [[x0 + walk, y0, x1 - walk, y1], [[x0, y0, x0 + walk, y1], [x1 - walk, y0, x1, y1]]]
      : [[x0, y0 + walk, x1, y1 - walk], [[x0, y0, x1, y0 + walk], [x0, y1 - walk, x1, y1]]];
    parts.street.push(slab(road, 0.05, 0.1, lift));
    for (const s of sides) parts.pavement.push(slab(s, 0.14, 0.2, lift));
  }
  if (!kit) for (const b of t.buildings ?? []) parts.floor.push(slab(b.foot, 0.12, 0.2, lift));
  const HOUSE = new Set(kit ? ["wall", "sill", "ruin", "fence"] : []); // with the kit, townkit.js draws the houses
  // the town past the edge of the map: closed houses with their roofs on
  for (const [x0, y0, x1, y1, height] of t.backdrop ?? []) {
    parts.backdrop.push(slab([x0, y0, x1, y1], height, height + 0.5, lift));
    parts.roof.push(slab([x0 - 0.2, y0 - 0.2, x1 + 0.2, y1 + 0.2], height + 0.25, 0.25, lift));
  }
  for (const [ax, ay, bx, by, kind = "low"] of map.cover) {
    if (kind === "low" || kind === "high" || HOUSE.has(kind)) continue; // view.js draws barriers and yard walls
    if (LAID.has(kind)) continue; // placesview.js: hedges, graves, stalls, tents, a river's banks
    if (kind === "container") continue; // portview.js draws the containers
    if (models && fitted(models, kind, ax, ay, bx, by, lift, rnd)) continue; // a detailed model over it
    if (kind === "car") {
      const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
      const turn = Math.atan2(by - ay, bx - ax);
      const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
      parts.car.push(bar(mx - ux * CAR[0] * 0.5, my - uy * CAR[0] * 0.5, mx + ux * CAR[0] * 0.5, my + uy * CAR[0] * 0.5, 0.8, CAR[1], lift, 0.25));
      parts.car.push(bar(mx - ux * 1.2, my - uy * 1.2, mx + ux * 0.9, my + uy * 0.9, 0.5, CAR[1] - 0.2, lift, 1.0));
      continue;
    }
    if (kind === "rubble") {
      heap(parts.rubble, ax, ay, bx, by, lift, rnd);
      continue;
    }
    if (kind === "wire") {
      coils(parts.wire, ax, ay, bx, by, lift);
      continue;
    }
    const height = TALL_AS[kind] ?? LOW;
    parts[kind].push(bar(ax, ay, bx, by, height, kind === "sandbag" ? 0.7 : THICK, lift));
    if (kind === "wall") parts.top.push(bar(ax, ay, bx, by, 0.04, THICK + 0.01, lift, height)); // the cut: dark, so walls read from above
  }
  props(parts, t.props ?? [], lift, rnd, models);
  if (t.buildings && models) scatter(models, litter(t, map.cover), lift);
  for (const [x, y, r, kind] of t.rounds ?? []) {
    if (kind === "tower" || (kind === "fountain" && kit)) continue; // placesview.js
    if (kind === "leg") continue; // a crane's leg: portview.js draws the crane
    if (models?.has(kind)) {
      const m = models.pick(kind, x * 7 + y);
      const k = (r * 2) / Math.max(m.size[0], m.size[2]); // as wide as its round
      models.put(m, [{ x, y, yaw: rnd() * Math.PI * 2, sx: k, sy: k, sz: k }], lift);
      continue;
    }
    if (kind === "monument") {
      // a stepped plinth and a column
      for (const [rr, h, base] of [[r, 0.5, 0], [r * 0.8, 0.6, 0.5], [r * 0.55, 1.0, 1.1], [r * 0.22, 3.2, 2.1]]) parts.round.push(new THREE.CylinderGeometry(rr, rr, h, 24).translate(x, lift(x, y) + base + h / 2, -y));
      continue;
    }
    const g = new THREE.CylinderGeometry(r, r, 3, 24);
    g.translate(x, lift(x, y) + 1.5, -y);
    parts.round.push(g);
  }
  const out = [];
  if (kit) buildPlaces(scene, map, lift, kit, models, weather);
  if (kit) {
    const mats = kitMaterials(kit, cutaway);
    for (const [k, list] of Object.entries(houseParts(map.cover, t, lift, kit, rnd))) {
      if (!list.length) continue;
      const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
      tagAll(flat, map, lift, occ);
      const mesh = new THREE.Mesh(mergeGeometries(flat), mats[k]);
      if (mats[k].userData.cut) mesh.customDepthMaterial = cutDepth(mats[k].userData.cut);
      mesh.castShadow = k !== "floor" && k !== "glass";
      mesh.receiveShadow = true;
      mesh.name = `house-${k}`;
      scene.add(mesh);
      out.push(mesh);
    }
  }
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const [color, roughness] = LOOK[k];
    const plain = new THREE.MeshStandardMaterial({ color, roughness, metalness: k === "car" ? 0.3 : 0 });
    const material = PATTERN[k] ? paving(plain, PATTERN[k]) : dress(plain); // weathered() would paint flat ground mud-brown
    if (k === "wall" || k === "top") cutaway(material, "squash");
    const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
    if (material.userData.cut) tagAll(flat, map, lift, occ);
    const mesh = new THREE.Mesh(mergeGeometries(flat), material);
    if (material.userData.cut) mesh.customDepthMaterial = cutDepth("squash");
    mesh.castShadow = !["street", "pavement", "lane", "plaza", "yard", "garden", "floor", "crater"].includes(k);
    mesh.receiveShadow = true;
    mesh.name = `town-${k}`;
    scene.add(mesh);
    out.push(mesh);
  }
  return out;
}

// cover drawn as a model: kind -> [model kind, how it is fitted, height, depth]
const FIT = { car: ["car", "keep", 1.45, 1.9], rubble: ["rubble", "box", 1.0, 1.5], planter: ["planter", "box", 0.75, 1.0], crate: ["crate", "box", 0.8, 0.9], sandbag: ["sandbag", "run", 0.9, 0.7], wire: ["wire", "run", 0.9, 0.9] };

/** Puts a model over a piece of cover when there is one for its kind; false leaves it to the simple shapes. */
function fitted(models, kind, ax, ay, bx, by, lift, rnd) {
  const [model, how, height, depth] = FIT[kind] ?? [];
  if (!model || !models.has(model)) return false;
  const m = models.pick(model, rnd() * 97);
  const flip = rnd() < 0.5 ? [bx, by, ax, ay] : [ax, ay, bx, by]; // either way round: no two cars face alike
  const places = how === "run" ? alongSegment(model, ax, ay, bx, by, m.size, height, depth) : [overBox(...flip, m.size, height, depth, how === "keep")];
  models.put(m, places, lift);
  return true;
}

const LITTER = { bin: 1, bag: 1.15, scraps: 0.95, bricks: 0.95, planks: 0.62 }; // over the models' own size
/** Rubbish (interiors.js) as copies of its models, each at its own size. */
function scatter(models, list, lift) {
  for (const { kind, x, y, yaw, size, pick } of list) {
    if (!models.has(kind)) continue;
    const k = size * LITTER[kind];
    const up = (px, py) => lift(px, py) + 0.13; // on the pavement
    models.put(models.pick(kind, pick), [{ x, y, yaw, sx: k, sy: k, sz: k }], up);
  }
}

/** A heap of broken masonry along a segment: lumps, biggest in the middle. */
function heap(list, ax, ay, bx, by, lift, rnd) {
  for (let i = 0; i < 9; i++) {
    const t = rnd();
    const big = 0.35 + (1 - Math.abs(t - 0.5) * 2) * 0.5 * rnd() + 0.15;
    const g = new THREE.BoxGeometry(big * 1.4, big, big * (0.8 + rnd()));
    g.rotateY(rnd() * Math.PI).rotateX((rnd() - 0.5) * 0.6);
    const [x, y] = [ax + (bx - ax) * t + (rnd() - 0.5) * 0.7, ay + (by - ay) * t + (rnd() - 0.5) * 0.7];
    g.translate(x, lift(x, y) + big * 0.35, -y);
    list.push(g);
  }
}

/** Coils of barbed wire along a segment. */
function coils(list, ax, ay, bx, by, lift) {
  const len = Math.hypot(bx - ax, by - ay);
  const n = Math.max(2, Math.round(len / 0.35));
  for (let i = 0; i <= n; i++) {
    const [x, y] = [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n];
    const g = new THREE.TorusGeometry(0.42, 0.012, 4, 14);
    g.rotateY(Math.atan2(by - ay, bx - ax) + Math.PI / 2 + (i % 2 ? 0.2 : -0.2));
    g.translate(x, lift(x, y) + 0.42, -y);
    list.push(g);
  }
}

const upright = (list, geo, x, y, lift, base = 0) => {
  geo.translate(x, lift(x, y) + base, -y);
  list.push(geo);
};

/** What map.town.props asks for: poles with their cables, lamps, drums, craters, scorch and loose debris. */
function props(parts, list, lift, rnd, models) {
  const poles = [];
  for (const p of list) {
    const [x, y] = p.at;
    const tall = { tree: 6.2 * (p.size ?? 1), barrel: 0.9 }[p.kind];
    if (tall && models?.has(p.kind)) {
      const m = models.pick(p.kind, x * 13 + y * 7);
      models.put(m, [standing(x, y, rnd() * Math.PI * 2, m.size, tall)], lift);
      continue;
    }
    if (p.kind === "pole") {
      upright(parts.pole, new THREE.CylinderGeometry(0.1, 0.14, 7.5, 8).translate(0, 3.75, 0), x, y, lift);
      upright(parts.pole, new THREE.BoxGeometry(1.4, 0.1, 0.1), x, y, lift, 7.1);
      poles.push([x, y]);
    } else if (p.kind === "lamp") {
      const g = new THREE.CylinderGeometry(0.06, 0.08, 5, 6).translate(0, 2.5, 0);
      const arm = new THREE.BoxGeometry(1.2, 0.08, 0.08).translate(0.5, 4.9, 0);
      const lamp = mergeGeometries([g.toNonIndexed(), arm.toNonIndexed()]);
      if (p.fallen) lamp.rotateZ(-Math.PI / 2 + 0.08).rotateY(rnd() * Math.PI * 2);
      upright(parts.lamp, lamp, x, y, lift, p.fallen ? 0.1 : 0);
    } else if (p.kind === "tree") {
      const k = p.size ?? 1;
      upright(parts.pole, new THREE.CylinderGeometry(0.1 * k, 0.16 * k, 3.2 * k, 6).translate(0, 1.6 * k, 0), x, y, lift);
      upright(parts.leaves, new THREE.IcosahedronGeometry(1.4 * k, 1).scale(1, 0.75, 1), x, y, lift, 3.6 * k);
    } else if (p.kind === "barrel") {
      upright(parts.barrel, new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12).translate(0, 0.45, 0), x, y, lift);
    } else if (p.kind === "crater" || p.kind === "scorch") {
      const g = new THREE.CircleGeometry((p.size ?? 1.5) * (p.kind === "scorch" ? 0.5 : 0.6), 18).rotateX(-Math.PI / 2);
      upright(parts.crater, g, x, y, lift, p.kind === "scorch" ? 0.16 : 0.17);
    } else if (p.kind === "debris") {
      const s = 0.12 + rnd() * 0.3;
      upright(parts.rubble, new THREE.BoxGeometry(s * 1.5, s * 0.6, s).rotateY(p.yaw ?? 0), x, y, lift, s * 0.3 + 0.12);
    }
  }
  // cables from pole to pole along the street, sagging a little
  poles.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i + 1 < poles.length; i++) {
    const [[ax, ay], [bx, by]] = [poles[i], poles[i + 1]];
    if (bx - ax > 34 || Math.abs(by - ay) > 2) continue;
    for (const off of [-0.6, 0.6]) {
      const n = 6;
      for (let k = 0; k < n; k++) {
        const [t0, t1] = [k / n, (k + 1) / n];
        const sag = (t) => 7.1 - Math.sin(t * Math.PI) * 0.7;
        const [x0, x1] = [ax + (bx - ax) * t0 + off, ax + (bx - ax) * t1 + off];
        const [y0, y1] = [ay + (by - ay) * t0, ay + (by - ay) * t1];
        const len = Math.hypot(x1 - x0, y1 - y0, sag(t1) - sag(t0));
        const g = new THREE.CylinderGeometry(0.02, 0.02, len, 3).rotateZ(Math.PI / 2);
        g.rotateZ(Math.atan2(sag(t1) - sag(t0), x1 - x0));
        g.translate((x0 + x1) / 2, lift((x0 + x1) / 2, (y0 + y1) / 2) + (sag(t0) + sag(t1)) / 2, -(y0 + y1) / 2);
        parts.cable.push(g);
      }
    }
  }
}
