// The houses of a generated town in scanned materials (gf web-build -> assets/town, factory/workers/town_kit.py):
// walls of plaster that has fallen off the brick in places (most at breaches, ruins and the cut tops),
// knocked-down walls with ragged tops, and the Blender pieces set into the openings: windows with sills
// and broken glass, open shutters, door surrounds. Sizes stay those of the building contract (guide 20):
// what blocks bullets and feet is map.cover, this only draws it.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HIGH, THICK } from "./map.js";

const HEAD = 2.13; // top of a window or door opening (townkit_blender.py)
const SILL = 0.95;
const MAPS = ["diff", "nor", "arm"];
// faded house paints the plaster is tinted with, one per house
const PAINTS = [0xf1e6d0, 0xe8d6b0, 0xd9d4c8, 0xe9cfbf, 0xd5dcd0, 0xf4efe4, 0xdcc49a];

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
        float n = kn(vMetre * 0.8) * 0.6 + kn(vMetre * 2.7 + 3.0) * 0.3 + kn(vMetre * 9.0) * 0.1;
        float damp = smoothstep(0.55, 0.0, vUp) * 0.35; // rising damp eats the plaster near the ground
        float lost = clamp(vWear * 0.9 + 0.1 + damp, 0.0, 1.0);
        brickMix = smoothstep(n - 0.025, n + 0.025, lost);
        float edge = 1.0 - smoothstep(0.0, 0.07, n - lost); // 1 where the plaster breaks off: dirty, shadowed
        vec3 plaster = texture2D(map, uvP).rgb * 1.35 * vTint * mix(1.0, 0.55, edge);
        vec3 brick = texture2D(bMap, uvB).rgb;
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
  return {
    wall: cut(wallMaterial(s), false),
    head: cut(wallMaterial(s), true), // above windows and doors: gone (not squashed) where the walls sink
    paint: cut(surfaceMaterial(s.wood, 0xcfc8b8), true),
    wood: cut(surfaceMaterial(s.wood, 0x7d9890), true),
    concrete: cut(surfaceMaterial(s.concrete, 0xd8d2c6), true),
    plinth: surfaceMaterial(s.concrete, 0x9c958a),
    metal: cut(new THREE.MeshStandardMaterial({ color: 0x34302c, roughness: 0.55, metalness: 0.7 }), true),
    glass: cut(new THREE.MeshStandardMaterial({ color: 0x1d2a2e, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }), true),
    floor: surfaceMaterial(s.wood, 0xf0e2cc),
  };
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

/** The house a wall segment belongs to, and the way out of it (map coordinates) when it is an outside wall. */
export function houseOf(seg, buildings) {
  const [ax, ay, bx, by] = seg;
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  for (const b of buildings) {
    const [x0, y0, x1, y1] = b.foot;
    if (mx < x0 - 0.05 || mx > x1 + 0.05 || my < y0 - 0.05 || my > y1 + 0.05) continue;
    const along = Math.abs(by - ay) < 0.01;
    const out = along ? (Math.abs(my - y0) < 0.05 ? [0, -1] : Math.abs(my - y1) < 0.05 ? [0, 1] : null) : Math.abs(mx - x0) < 0.05 ? [-1, 0] : Math.abs(mx - x1) < 0.05 ? [1, 0] : null;
    return { house: b, out };
  }
  return { house: null, out: null };
}

/**
 * A wall segment as a box in scene coordinates with lengthwise cuts every `step` metres, its top shaped by
 * top(x, y, t) (map position, 0-1 along) and each vertex worn by wear(x, y, up). Corners close: the box runs
 * THICK/2 past both ends.
 */
export function wallBox([ax, ay, bx, by], height, lift, { top = () => height, wear = () => 0, tint = [1, 1, 1], step = 0.4, base = 0 } = {}) {
  const len = Math.hypot(bx - ax, by - ay);
  const full = len + THICK;
  const g = new THREE.BoxGeometry(full, height, THICK, Math.max(1, Math.ceil(full / step)), 1, 1);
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
function place(piece, nominal, [ax, ay, bx, by], out, ground) {
  const len = Math.hypot(bx - ax, by - ay);
  let turn = Math.atan2(by - ay, bx - ax);
  // the piece's outside is glTF +z; after turning by `turn` that faces map (sin, -cos)
  if (out && Math.sin(turn) * out[0] - Math.cos(turn) * out[1] < 0) turn += Math.PI;
  const m = new THREE.Matrix4()
    .makeTranslation((ax + bx) / 2, ground, -(ay + by) / 2)
    .multiply(new THREE.Matrix4().makeRotationY(turn))
    .multiply(new THREE.Matrix4().makeScale(len / nominal, 1, 1));
  return piece.map(({ slot, geometry }) => ({ slot, geometry: geometry.clone().applyMatrix4(m) }));
}

/**
 * Every house wall, sill, ruin and floor of the town, plus the kit pieces, as geometry lists by material
 * name (see kitMaterials). cover = map.cover, t = map.town.
 */
export function houseParts(cover, t, lift, kit, rnd) {
  const parts = { wall: [], head: [], plinth: [], floor: [], paint: [], wood: [], glass: [], concrete: [], metal: [] };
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
  for (const seg of cover) {
    const kind = seg[4];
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
  }
  for (const { d, b } of doors) {
    const [x, y, side, , wide] = d;
    const along = side === "s" || side === "n";
    const seg = along ? [x - wide / 2, y, x + wide / 2, y] : [x, y - wide / 2, x, y + wide / 2];
    const out = { s: [0, -1], n: [0, 1], w: [-1, 0], e: [1, 0] }[side];
    parts.head.push(wallBox(seg, HIGH - HEAD, lift, { tint: paint.get(b), base: HEAD }));
    for (const p of place(kit.pieces.door_200 ?? [], 2.0, seg, out, ground(x, y))) parts[p.slot]?.push(p.geometry);
  }
  return parts;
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
