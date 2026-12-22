// The houses of a generated town in scanned materials (gf web-build -> assets/town, factory/workers/town_kit.py):
// walls of plaster that has fallen off the brick in places (most at breaches, ruins and the cut tops),
// knocked-down walls with ragged tops, and the Blender pieces set into the openings: windows with sills
// and broken glass, open shutters, door surrounds. Sizes stay those of the building contract (guide 20):
// what blocks bullets and feet is map.cover, this only draws it.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { furnish, furnitureParts } from "./interiors.js";
import { HIGH, THICK } from "./map.js";

const HEAD = 2.13; // top of a window or door opening (townkit_blender.py)
const SILL = 0.95;
const MAPS = ["diff", "nor", "arm"];
// faded house paints the plaster is tinted with, one per house: cool whites, greys, blue- and green-greys
const PAINTS = [0xe8ecef, 0xd2d9df, 0xc3cacf, 0xcbd5cf, 0xdfe4ea, 0xb7c1ca, 0xe2e3e0];

/** town.json, the surfaces and kit.glb from dir; null when this game has no town kit. */
export async function loadTownKit(dir) {
  const answer = await fetch(`${dir}town.json`).catch(() => null);
  if (!answer?.ok) return null;
  const info = await answer.json();
  const loader = new THREE.TextureLoader();
  const surfaces = {};
  await Promise.all(
    Object.entries(info.surfaces).map(async ([name, s]) => {
      const maps = await Promise.all(MAPS.map((m) => loader.loadAsync(`${dir}${name}_${m}.webp`)));
      for (const [i, t] of maps.entries()) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(1 / s.size_m, 1 / s.size_m);
        t.anisotropy = 8;
        if (MAPS[i] === "diff") t.colorSpace = THREE.SRGBColorSpace;
      }
      surfaces[name] = { size: s.size_m, diff: maps[0], nor: maps[1], arm: maps[2] };
    }),
  );
  const gltf = await new GLTFLoader().loadAsync(`${dir}${info.kit}`);
  gltf.scene.updateMatrixWorld(true);
  const pieces = {};
  gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.parent || o.parent === gltf.scene) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    (pieces[o.parent.name] ??= []).push({ slot: o.material.name, geometry: g.index ? g.toNonIndexed() : g });
  });
  return { surfaces, pieces };
}

// ---- materials ----
const NOISE = `
  float kh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float kn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(kh(i), kh(i + vec2(1, 0)), f.x), mix(kh(i + vec2(0, 1)), kh(i + vec2(1, 1)), f.x), f.y); }`;

/** Plaster over brick: `wear` (0-1 per vertex) says how much has fallen off; `tint` paints the plaster. */
function wallMaterial(s) {
  const { plaster: p, brick: b } = s;
  const m = new THREE.MeshStandardMaterial({ map: p.diff, normalMap: p.nor, roughnessMap: p.arm, roughness: 1 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { bMap: { value: b.diff }, bNor: { value: b.nor }, bArm: { value: b.arm }, pSize: { value: p.size }, bSize: { value: b.size } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float wear; attribute vec3 tint; varying float vWear; varying vec3 vTint; varying vec2 vMetre; varying float vUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWear = wear; vTint = tint; vMetre = uv; vUp = position.y;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D bMap, bNor, bArm; uniform float pSize, bSize;
        varying float vWear; varying vec3 vTint; varying vec2 vMetre; varying float vUp;
        float brickMix; ${NOISE}`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 uvP = vMetre / pSize, uvB = vMetre / bSize;
        float n = kn(vMetre * 1.5) * 0.45 + kn(vMetre * 4.1 + 3.0) * 0.33 + kn(vMetre * 11.0) * 0.14 + kn(vMetre * 27.0) * 0.08; // ragged patches
        float damp = smoothstep(0.55, 0.0, vUp) * 0.35; // rising damp eats the plaster near the ground
        float lost = clamp(vWear * 0.9 + 0.1 + damp, 0.0, 1.0);
        brickMix = smoothstep(n - 0.025, n + 0.025, lost);
        float edge = 1.0 - smoothstep(0.0, 0.07, n - lost); // 1 where the plaster breaks off: dirty, shadowed
        vec3 plaster = texture2D(map, uvP).rgb * 1.2 * vTint * mix(1.0, 0.55, edge);
        vec3 brick = texture2D(bMap, uvB).rgb;
        brick = mix(brick, vec3(dot(brick, vec3(0.3, 0.55, 0.15))), 0.5) * 0.85; // old brick, greyed by soot and dust
        vec3 col = mix(plaster, brick, brickMix);
        col *= mix(0.62, 1.0, smoothstep(0.0, 0.9, vUp)); // grime at the foot
        diffuseColor.rgb *= col;`,
      )
      .replace("vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );", "vec4 texelRoughness = mix(texture2D(roughnessMap, uvP), texture2D(bArm, uvB), brickMix);")
      .replace("vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;", "vec3 mapN = mix(texture2D(normalMap, uvP).xyz, texture2D(bNor, uvB).xyz, brickMix) * 2.0 - 1.0;");
  };
  m.customProgramCacheKey = () => "town-wall";
  return m;
}

function surfaceMaterial(s, color = 0xffffff, extra = {}) {
  return new THREE.MeshStandardMaterial({ map: s.diff, normalMap: s.nor, roughnessMap: s.arm, color, roughness: 1, ...extra });
}

/** The materials of the kit, by slot; `cut(m, hide)` is townview's cut-away. */
export function kitMaterials(kit, cut) {
  const s = kit.surfaces;
  const slots = {
    paint: () => surfaceMaterial(s.wood, 0xc4ccd0),
    wood: () => surfaceMaterial(s.wood, 0x7d9890),
    concrete: () => surfaceMaterial(s.concrete, 0xc8ccce),
    metal: () => new THREE.MeshStandardMaterial({ color: 0x34302c, roughness: 0.55, metalness: 0.7 }),
    glass: () => new THREE.MeshStandardMaterial({ color: 0x1d2a2e, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
  };
  const out = {
    wall: cut(wallMaterial(s), "squash"),
    head: cut(wallMaterial(s), "hide"), // above windows and doors: gone (not squashed) where the walls sink
    upper: cut(wallMaterial(s), "upper"), // the upper storey: gone in a wider band, it is tall
    fence: wallMaterial(s),
    coping: surfaceMaterial(s.concrete, 0xaeb3b6),
    plinth: surfaceMaterial(s.concrete, 0x8f9498),
    floor: surfaceMaterial(s.tiles, 0xc4cacf),
    rail: slots.metal(),
    room_wood: cut(surfaceMaterial(s.wood, 0xffffff, { vertexColors: true }), "squash"),
    room_cloth: cut(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), "squash"),
    room_metal: cut(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }), "squash"),
  };
  for (const [k, make] of Object.entries(slots)) {
    out[k] = cut(make(), "hide");
    out[`up_${k}`] = cut(make(), "upper");
  }
  return out;
}

// ---- geometry ----
const hash = (x) => {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

/** UVs in metres, box-projected from the scene position; floors and wall tops take the ground plane. */
export function metreUVs(g) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const [nx, ny, nz] = [Math.abs(nor.getX(i)), Math.abs(nor.getY(i)), Math.abs(nor.getZ(i))];
    const [u, v] = ny > 0.5 ? [x, z] : nx > nz ? [z, y] : [x, y];
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

const inside = ([x0, y0, x1, y1], x, y) => x > x0 && x < x1 && y > y0 && y < y1;

/** The house a wall segment belongs to, and the way out of it (map coordinates) when it is an outside wall. */
export function houseOf(seg, buildings) {
  const [ax, ay, bx, by] = seg;
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  for (const b of buildings) {
    const [x0, y0, x1, y1] = b.foot;
    if (mx < x0 - 0.05 || mx > x1 + 0.05 || my < y0 - 0.05 || my > y1 + 0.05) continue;
    const along = Math.abs(by - ay) < 0.01;
    let out = along ? (Math.abs(my - y0) < 0.05 ? [0, -1] : Math.abs(my - y1) < 0.05 ? [0, 1] : null) : Math.abs(mx - x0) < 0.05 ? [-1, 0] : Math.abs(mx - x1) < 0.05 ? [1, 0] : null;
    // a wall a wing is built onto is inside now
    if (out && buildings.some((o) => o !== b && inside(o.foot, mx + out[0] * 0.6, my + out[1] * 0.6))) out = null;
    return { house: b, out };
  }
  return { house: null, out: null };
}

/**
 * A wall segment as a box in scene coordinates with lengthwise cuts every `step` metres, its top shaped by
 * top(x, y, t) (map position, 0-1 along) and each vertex worn by wear(x, y, up). Corners close: the box runs
 * THICK/2 past both ends.
 */
export function wallBox([ax, ay, bx, by], height, lift, { top = () => height, wear = () => 0, tint = [1, 1, 1], step = 0.4, base = 0, thick = THICK } = {}) {
  const len = Math.hypot(bx - ax, by - ay);
  const full = len + thick;
  const g = new THREE.BoxGeometry(full, height, thick, Math.max(1, Math.ceil(full / step)), 1, 1);
  g.translate(0, height / 2, 0);
  const pos = g.attributes.position;
  const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  const ground = Math.min(lift(ax, ay), lift(bx, by));
  const wearAt = new Float32Array(pos.count);
  const tints = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const [lx, ly, lz] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    // local x along the wall, local z across it (scene z = -map y)
    const x = mx + ux * lx + uy * lz;
    const y = my + uy * lx - ux * lz;
    const t = (lx + full / 2) / full;
    const up = ly > height - 1e-3 ? Math.max(0.05, top(x, y, t)) : ly;
    pos.setXYZ(i, x, ground + base + up, -y);
    wearAt[i] = Math.min(1, wear(x, y, up));
    tints.set(tint, i * 3);
  }
  g.computeVertexNormals();
  metreUVs(g);
  // the cut top of a wall shows its brick
  const nor = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) if (nor.getY(i) > 0.5) wearAt[i] = 1;
  g.setAttribute("wear", new THREE.BufferAttribute(wearAt, 1));
  g.setAttribute("tint", new THREE.BufferAttribute(tints, 3));
  return g;
}

const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** A kit piece put into an opening from (ax, ay) to (bx, by), its outside towards `out`, stretched to fit. */
function place(piece, nominal, [ax, ay, bx, by], out, ground, prefix = "") {
  const len = Math.hypot(bx - ax, by - ay);
  let turn = Math.atan2(by - ay, bx - ax);
  // the piece's outside is glTF +z; after turning by `turn` that faces map (sin, -cos)
  if (out && Math.sin(turn) * out[0] - Math.cos(turn) * out[1] < 0) turn += Math.PI;
  const m = new THREE.Matrix4()
    .makeTranslation((ax + bx) / 2, ground, -(ay + by) / 2)
    .multiply(new THREE.Matrix4().makeRotationY(turn))
    .multiply(new THREE.Matrix4().makeScale(len / nominal, 1, 1));
  return piece.map(({ slot, geometry }) => ({ slot: prefix + slot, geometry: geometry.clone().applyMatrix4(m) }));
}

/**
 * Every house wall, sill, ruin and floor of the town, plus the kit pieces, as geometry lists by material
 * name (see kitMaterials). cover = map.cover, t = map.town.
 */
export function houseParts(cover, t, lift, kit, rnd) {
  const parts = { wall: [], head: [], upper: [], fence: [], coping: [], rail: [], plinth: [], floor: [] };
  for (const k of ["paint", "wood", "glass", "concrete", "metal"]) [parts[k], parts[`up_${k}`]] = [[], []];
  const buildings = t.buildings ?? [];
  const paint = new Map(buildings.map((b, i) => [b, rgb(PAINTS[Math.floor(hash(i + 0.37) * PAINTS.length)])]));
  const breaches = buildings.flatMap((b) => b.doors.filter((d) => d[3] === "breach"));
  const doors = buildings.flatMap((b) => b.doors.filter((d) => d[3] === "door").map((d) => ({ d, b })));
  // the plaster falls off and the wall comes down around a breach
  const nearBreach = (x, y) => Math.min(9, ...breaches.map(([bx, by, , , wide]) => Math.hypot(x - bx, y - by) - wide / 2));
  const ground = (x, y) => lift(x, y);
  for (const b of buildings) {
    const g = new THREE.BoxGeometry(b.foot[2] - b.foot[0], 0.2, b.foot[3] - b.foot[1]);
    g.translate((b.foot[0] + b.foot[2]) / 2, ground(...b.foot) + 0.02, -(b.foot[1] + b.foot[3]) / 2);
    parts.floor.push(metreUVs(g));
  }
  for (const [stuff, list] of Object.entries(furnitureParts(furnish(t, cover), ground))) parts[`room_${stuff}`] = list;
  const index = new Map(buildings.map((b, i) => [b, i]));
  // how much of a two-storey house's upper floor still stands above (x, y): whole stretches and gaps
  const upperTop = (house, x, y) => {
    const k = index.get(house) * 7.31;
    const along = x + y; // house walls run along x or y
    let n = vnoise(along * 0.21 + k) - (house.state === "breached" ? 0.14 : 0);
    let h = UPPER * smoothstep(0.3, 0.46, n) - vnoise(along * 1.3 + k * 2) * 0.55;
    const d = nearBreach(x, y);
    if (d < 3) h *= Math.max(0, d / 3);
    return h > 0.25 ? h : 0;
  };
  for (const seg of cover) {
    const kind = seg[4];
    if (kind === "fence") {
      gardenWall(seg, lift, parts, rnd);
      continue;
    }
    if (kind !== "wall" && kind !== "sill" && kind !== "ruin") continue;
    const { house, out } = houseOf(seg, buildings);
    const tint = house ? paint.get(house) : rgb(PAINTS[0]);
    const g0 = ground(seg[0], seg[1]);
    const seed = seg[0] * 3.1 + seg[1] * 7.7;
    if (kind === "wall") {
      const top = (x, y, t) => {
        const d = nearBreach(x, y);
        if (d > 1.6) return HIGH;
        const drop = (1 - Math.max(0, d) / 1.6) * (HIGH - 0.7);
        return HIGH - drop * (0.65 + 0.35 * hash(seed + t * 17));
      };
      const wear = (x, y, up) => Math.max(0, 1 - nearBreach(x, y) / 2.4) + (house?.state === "ruin" ? 0.4 : 0) + (up > HIGH - 0.4 ? 0.15 : 0);
      parts.wall.push(wallBox(seg, HIGH, lift, { top, wear, tint }));
    } else if (kind === "sill") {
      parts.wall.push(wallBox(seg, SILL, lift, { tint, wear: () => 0.05 }));
      // the wall over the window, then the window itself
      parts.head.push(wallBox(seg, HIGH - HEAD, lift, { tint, base: HEAD, wear: (x, y, up) => (up > HIGH - HEAD - 0.3 ? 0.2 : 0) }));
      const width = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
      const nominal = [1.2, 1.6, 2.0].reduce((a, w) => (Math.abs(w - width) < Math.abs(a - width) ? w : a));
      const name = `window_${Math.round(nominal * 100)}`;
      const shut = `shutters_${Math.round(nominal * 100)}`;
      for (const p of place(kit.pieces[name] ?? [], nominal, seg, out, g0)) parts[p.slot]?.push(p.geometry);
      if (out && house?.state === "whole" && rnd() < 0.55) for (const p of place(kit.pieces[shut] ?? [], nominal, seg, out, g0)) parts[p.slot]?.push(p.geometry);
    } else {
      // knee-high ruin: a ragged top, mostly bare brick
      const top = (x, y, t) => 0.85 + (hash(seed + Math.floor(t * 9)) - 0.5) * 0.4;
      parts.wall.push(wallBox(seg, 0.85, lift, { top, tint, wear: () => 0.55 }));
    }
    if (out && kind !== "ruin") parts.plinth.push(metreUVs(plinth(seg, out, g0)));
    if (house?.storeys > 1 && kind !== "ruin") upperFloor(seg, kind, house, out, { parts, lift, tint, g0, kit, rnd, top: (x, y) => upperTop(house, x, y) });
  }
  for (const { d, b } of doors) {
    const [x, y, side, , wide] = d;
    const along = side === "s" || side === "n";
    const seg = along ? [x - wide / 2, y, x + wide / 2, y] : [x, y - wide / 2, x, y + wide / 2];
    const out = { s: [0, -1], n: [0, 1], w: [-1, 0], e: [1, 0] }[side];
    parts.head.push(wallBox(seg, HIGH - HEAD, lift, { tint: paint.get(b), base: HEAD }));
    for (const p of place(kit.pieces.door_200 ?? [], 2.0, seg, out, ground(x, y))) parts[p.slot]?.push(p.geometry);
    if (b.storeys > 1) parts.upper.push(wallBox(seg, UPPER, lift, { tint: paint.get(b), base: HIGH, top: (px, py) => upperTop(b, px, py), wear: () => 0.15 }));
  }
  return parts;
}

const UPPER = 3.1; // the upper storey's walls, above the ground floor's 2.8 m
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Smooth 1-D value noise, 0-1. */
function vnoise(p) {
  const i = Math.floor(p);
  const f = p - i;
  return hash(i) + (hash(i + 1) - hash(i)) * f * f * (3 - 2 * f);
}

/**
 * What stands of the upper storey over one ground-floor wall: the wall (with a window over a window),
 * a balcony now and then on the street side, and the broken edge of the floor slab inside.
 */
function upperFloor(seg, kind, house, out, { parts, lift, tint, g0, kit, rnd, top }) {
  const [mx, my] = [(seg[0] + seg[2]) / 2, (seg[1] + seg[3]) / 2];
  const wear = (x, y, up) => 0.08 + (up > top(x, y) - 0.5 ? 0.3 : 0);
  if (kind === "wall") {
    parts.upper.push(wallBox(seg, UPPER, lift, { tint, base: HIGH, top, wear }));
  } else {
    parts.upper.push(wallBox(seg, SILL, lift, { tint, base: HIGH, top: (x, y) => Math.min(SILL, top(x, y)), wear }));
    if (top(mx, my) > HEAD + 0.2) {
      parts.upper.push(wallBox(seg, UPPER - HEAD, lift, { tint, base: HIGH + HEAD, top: (x, y) => Math.max(0.05, top(x, y) - HEAD), wear }));
      const width = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
      const nominal = [1.2, 1.6, 2.0].reduce((a, w) => (Math.abs(w - width) < Math.abs(a - width) ? w : a));
      const n = Math.round(nominal * 100);
      for (const p of place(kit.pieces[`window_${n}`] ?? [], nominal, seg, out, g0 + HIGH, "up_")) parts[p.slot]?.push(p.geometry);
      const street = out && ((house.front === "s" && out[1] < 0) || (house.front === "n" && out[1] > 0));
      if (street && rnd() < 0.45) for (const p of place(kit.pieces[`balcony_${n}`] ?? [], nominal, seg, out, g0 + HIGH, "up_")) parts[p.slot]?.push(p.geometry);
    }
  }
  if (out) parts.up_concrete.push(metreUVs(slabEdge(seg, out, g0, (x, y) => (top(x, y) > 0.3 ? 1 : 0.35))));
}

/** The floor of the upper storey broken off inside an outside wall: a concrete strip with a ragged edge. */
function slabEdge([ax, ay, bx, by], out, ground, keep) {
  const len = Math.hypot(bx - ax, by - ay);
  const g = new THREE.BoxGeometry(len + THICK, 0.22, 1, Math.max(1, Math.ceil(len / 0.35)), 1, 1);
  const pos = g.attributes.position;
  const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
  for (let i = 0; i < pos.count; i++) {
    const [lx, ly, lz] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const [x, y] = [(ax + bx) / 2 + ux * lx, (ay + by) / 2 + uy * lx];
    // lz -0.5 at the wall, +0.5 at the broken edge, which reaches 0.3-1.5 m into the room
    const reach = lz < 0 ? THICK / 2 : THICK / 2 + (0.3 + 1.2 * hash(Math.round(x * 3) * 1.7 + Math.round(y * 3) * 3.1)) * keep(x, y);
    pos.setXYZ(i, x - out[0] * reach, ground + HIGH - 0.11 + ly, -(y - out[1] * reach));
  }
  g.computeVertexNormals();
  return g;
}

/** A garden wall: plastered, a concrete coping, on some a steel railing (which stops nothing). */
function gardenWall(seg, lift, parts, rnd) {
  const tint = rgb(PAINTS[Math.floor(rnd() * PAINTS.length)]);
  parts.fence.push(wallBox(seg, 0.98, lift, { tint, thick: 0.38, wear: (x, y, up) => (up < 0.4 ? 0.3 : 0.08) }));
  const [ax, ay, bx, by] = seg;
  const len = Math.hypot(bx - ax, by - ay);
  const ground = Math.min(lift(ax, ay), lift(bx, by));
  const turn = Math.atan2(by - ay, bx - ax);
  const at = (g, y) => g.rotateY(turn).translate((ax + bx) / 2, ground + y, -(ay + by) / 2);
  parts.coping.push(metreUVs(at(new THREE.BoxGeometry(len + 0.5, 0.07, 0.48), 1.0)));
  if (rnd() < 0.5) return;
  parts.rail.push(at(new THREE.BoxGeometry(len + 0.3, 0.04, 0.04), 1.6));
  for (let s = -len / 2; s <= len / 2 + 1e-6; s += 0.15) parts.rail.push(at(new THREE.BoxGeometry(0.025, 0.56, 0.025).translate(s, 0, 0), 1.32));
}

/** A low concrete band along the outside foot of a wall, 3 cm proud. */
function plinth([ax, ay, bx, by], out, ground) {
  const len = Math.hypot(bx - ax, by - ay);
  const g = new THREE.BoxGeometry(len + THICK + 0.06, 0.38, 0.06);
  g.rotateY(Math.atan2(by - ay, bx - ax));
  const off = THICK / 2;
  g.translate((ax + bx) / 2 + out[0] * off, ground + 0.19, -((ay + by) / 2 + out[1] * off));
  return g;
}
