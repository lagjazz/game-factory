// A works map drawn (map.works, built by level/works.js): floors, the rock or bulkheads they are cut from, pits and what
// lies in them, machines, cover, railings, lamps, drifting air. Looks are data (looks.js), surfaces formulas (worksglsl.js), lamplight
// is painted once (worksmap.js). What moves or is touched is worksthings.js. Do not edit: change game.json instead.
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { seeded } from "../core/sim.js";
import { edgesOf } from "./level/works.js";
import { LOOKS } from "./looks.js";
import { LOW, THICK, solidsOf } from "./map.js";
import { seeThrough } from "./portview.js";
import { alongSegment } from "./props.js";
import { distancePicture, lampsOf, lightPicture } from "./worksmap.js";
import { paintSurface, PIT_VERT, pitFragment, skyFragment } from "./worksglsl.js";

const RAILED = new Set(["panel", "ice", "tile"]);
const OUT = 90; // metres the rock or the void goes on past the map
export const lookOf = (map) => LOOKS[map.works.look];

/** Stands in for td/scenery.js: flat ground, this look's sky and light. */
export async function worksGround(scene, renderer, map, env) {
  const look = lookOf(map);
  const hdr = await new HDRLoader().loadAsync(`${env.dir}${env.sky}`);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(hdr).texture;
  hdr.dispose();
  const a = look.air;
  return {
    look: { sun: a.sun, power: a.power, sky: a.env, haze: a.haze, near: a.near, far: a.far, exposure: a.exposure, from: a.from, up: a.up, clouds: 0 },
    roads: [], slab: map.size, groundAt: () => 0, scorch() {}, update() {}, reset() {}, clear() {}, puff: map.works.look === "canyon" ? [0.62, 0.47, 0.32] : undefined,
  };
}

const col = (hex) => new THREE.Color(hex);
const v3 = (c) => (Array.isArray(c) ? new THREE.Vector3(...c) : new THREE.Vector3().setFromColor(col(c)));

function picture({ w, h, data }) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  Object.assign(t, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
  return t;
}

/** Flat rectangles as one geometry at height z: [[x0, y0, x1, y1]]; "local" is metres from each one's corner. */
function flats(rects, z = 0, cells = 0) {
  const pos = [], nor = [], loc = [], index = [];
  for (const [x0, y0, x1, y1] of rects) {
    const n = cells ? Math.max(1, Math.round((x1 - x0) / cells)) : 1;
    for (let i = 0; i < n; i++) {
      const [a, b] = [x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n];
      const k = pos.length / 3;
      pos.push(a, z, -y0, b, z, -y0, b, z, -y1, a, z, -y1);
      nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      const long = x1 - x0 >= y1 - y0;
      for (const [x, y] of [[a, y0], [b, y0], [b, y1], [a, y1]]) loc.push(...(long ? [x - x0, y - y0] : [y - y0, x - x0]));
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("local", new THREE.Float32BufferAttribute(loc, 2));
  g.setIndex(index);
  return g;
}

/** A grid (as rasterOf gives) read back from the finished map. */
function gridOf(map) {
  const [X0, Y0, X1, Y1] = map.size;
  const w = X1 - X0;
  const cells = new Uint8Array(w * (Y1 - Y0));
  const fill = ([x0, y0, x1, y1], v) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cells[(y - Y0) * w + x - X0] = v;
  };
  map.works.floors.forEach((r) => fill(r, 1));
  map.works.pits.forEach((p) => fill(p.at, p.drain ? 1 : 2));
  return { X0, Y0, X1, Y1, w, h: Y1 - Y0, at: (x, y) => (x < X0 || y < Y0 || x >= X1 || y >= Y1 ? "rock" : ["rock", "floor", "pit"][cells[(y - Y0) * w + x - X0]]) };
}

const inside = ([x0, y0, x1, y1], x, y) => x > x0 && x < x1 && y > y0 && y < y1;

/** The faces of the rock (and of the floor's edge over a pit), its top and a lighter rim along it. */
function massOf(map, g, look, blocks) {
  const { high, pit } = look;
  const pos = [], nor = [], along = [], index = [];
  const quad = (pts, n, uv, part) => {
    const k = pos.length / 3;
    pts.forEach((p, i) => (pos.push(...p), nor.push(...n), along.push(uv[i][0], uv[i][1], part)));
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const face = ([ax, ay, bx, by], [nx, ny], lo, hi) => {
    const flip = (bx - ax) * ny - (by - ay) * nx > 0; // wound so that it looks along its normal
    const [p, q] = flip ? [[bx, by], [ax, ay]] : [[ax, ay], [bx, by]];
    const s = (o) => (ax === bx ? o[1] : o[0]);
    quad([[p[0], lo, -p[1]], [q[0], lo, -q[1]], [q[0], hi, -q[1]], [p[0], hi, -p[1]]], [nx, 0, -ny], [[s(p), lo], [s(q), lo], [s(q), hi], [s(p), hi]], 0);
  };
  for (const [ax, ay, bx, by, a, b] of edgesOf(g)) {
    const up = ax === bx;
    const probe = (side) => (up ? [ax + side * 0.5, (ay + by) / 2] : [(ax + bx) / 2, ay + side * 0.5]);
    const n = (side) => (up ? [side, 0] : [0, side]);
    if (a !== "rock" && b !== "rock") {
      face([ax, ay, bx, by], n(a === "pit" ? -1 : 1), -pit.deep, 0); // the floor's edge
      continue;
    }
    const side = a === "rock" ? 1 : -1; // towards the open
    if (blocks.some((r) => inside(r, ...probe(-side)))) { // a machine or a boulder stands here (blocksUp)
      if ([a, b].includes("pit")) face([ax, ay, bx, by], n(side), -pit.deep, 0);
      continue;
    }
    face([ax, ay, bx, by], n(side), [a, b].includes("pit") ? -pit.deep : 0, high);
    const r = 0.22; // the rim
    const [x0, y0, x1, y1] = up ? [Math.min(ax, ax - side * r), ay, Math.max(ax, ax - side * r), by] : [ax, Math.min(ay, ay - side * r), bx, Math.max(ay, ay - side * r)];
    quad([[x0, high + 0.012, -y0], [x1, high + 0.012, -y0], [x1, high + 0.012, -y1], [x0, high + 0.012, -y1]], [0, 1, 0], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], 2);
  }
  const roofs = map.works.rock.filter((r) => !blocks.some((b) => inside(b, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2)));
  const [X0, Y0, X1, Y1] = map.size;
  if (!open(look)) roofs.push([X0 - OUT, Y0 - OUT, X0, Y1 + OUT], [X1, Y0 - OUT, X1 + OUT, Y1 + OUT], [X0, Y0 - OUT, X1, Y0], [X0, Y1, X1, Y1 + OUT]);
  if (look.floor.pattern !== "earth") for (const [x0, y0, x1, y1] of roofs) quad([[x0, high, -y0], [x1, high, -y0], [x1, high, -y1], [x0, high, -y1]], [0, 1, 0], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("along", new THREE.Float32BufferAttribute(along, 3));
  geo.setIndex(index);
  return geo;
}

/** Is there open air past the edge of the map (a deck in a storm, a crown among the stars)? */
const open = (look) => ["storm", "stars"].includes(look.pit.kind);

/** Hills on top of a canyon's rock: higher the further from the edge. */
function hillsOf(map, g, high, blocks) {
  const [X0, Y0, X1, Y1] = map.size;
  const m = 30;
  const [w, h] = [X1 - X0 + 2 * m, Y1 - Y0 + 2 * m];
  const solid = (x, y) => g.at(x, y) === "rock" && !blocks.some((b) => inside(b, x + 0.5, y + 0.5));
  const d = new Float32Array((w + 1) * (h + 1));
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
    const [x, y] = [X0 - m + i, Y0 - m + j];
    d[j * (w + 1) + i] = [[0, 0], [-1, 0], [0, -1], [-1, -1]].every(([a, b]) => solid(x + a, y + b)) ? 99 : 0;
  }
  for (let pass = 0; pass < 2; pass++) for (let q = 0; q < d.length; q++) {
    const k = pass ? d.length - 1 - q : q;
    const s = pass ? 1 : -1;
    for (const o of [k + s, k + s * (w + 1)]) if (o >= 0 && o < d.length) d[k] = Math.min(d[k], d[o] + 1);
  }
  const rnd = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  const soft = (x, y) => { const [i, j] = [Math.floor(x), Math.floor(y)]; const [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t)); return (rnd(i, j) * (1 - u) + rnd(i + 1, j) * u) * (1 - v) + (rnd(i, j + 1) * (1 - u) + rnd(i + 1, j + 1) * u) * v; };
  const pos = [], along = [], index = [];
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
    const [x, y] = [X0 - m + i, Y0 - m + j];
    const t = Math.min(d[j * (w + 1) + i], 9);
    pos.push(x, high + (t > 0 ? (1 - Math.exp(-t * 0.35)) * (1.2 + 4.5 * soft(x * 0.13, y * 0.13)) + soft(x * 0.5, y * 0.5) * 0.7 * Math.min(1, t) : 0), -y);
    along.push(x, y, 1);
    if (i < w && j < h && solid(x, y)) {
      const k = j * (w + 1) + i;
      index.push(k, k + 1, k + w + 2, k, k + w + 2, k + w + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("along", new THREE.Float32BufferAttribute(along, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function buildWorksView(scene, map, sim, { models, lift }) {
  const look = lookOf(map);
  const w = map.works;
  const g = gridOf(map);
  const [X0, Y0, X1, Y1] = map.size;
  const rnd = seeded(map.works.rooms.length * 7 + X1);
  const time = { value: 0 };
  const flash = { value: 0 };
  const lamps = lampsOf(map, look);
  const plan = picture(distancePicture(map));
  const light = picture(lightPicture(map, solidsOf(map, { open: true }), lamps));
  const blocks = w.blocks ?? [];
  const shared = { uPlan: { value: plan }, uLight: { value: light }, uBox: { value: new THREE.Vector4(X0, Y0, X1 - X0, Y1 - Y0) }, uTime: time, uPower: { value: look.lamp.power }, uGlow: { value: new THREE.Vector3(...look.glow) },
    uHigh: { value: look.high }, uFade: { value: 2.2 / Math.max(0.6, look.pit.deep) }, uDeep: { value: v3(look.pit.a) } };
  const surface = (spec, part, see) => {
    const m = new THREE.MeshStandardMaterial({ side: THREE.FrontSide });
    const own = { ...shared, uA: { value: v3(spec.a) }, uB: { value: v3(spec.b) }, uSeam: { value: v3(spec.seam ?? spec.b) }, uTop: { value: v3(spec.top ?? spec.b) }, uWet: { value: spec.wet ?? 0 }, uGrate: { value: spec.grate ?? 0 }, uBig: { value: spec.big ?? 0 }, uRough: { value: spec.rough ?? 0.7 }, uMetal: { value: spec.metal ?? 0 } };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, own);
      paintSurface(s, spec.pattern, part, part === "floor" && RAILED.has(spec.pattern));
    };
    if (see) seeThrough(m);
    m.customProgramCacheKey = () => `works-${part}-${spec.pattern}-${see}`;
    return m;
  };
  const add = (mesh, cast = false) => {
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    scene.add(mesh);
    return mesh;
  };
  add(new THREE.Mesh(flats([...w.floors, ...blocks, ...w.pits.filter((p) => p.drain).map((p) => p.at)]), surface(look.floor, "floor", false)));
  // under the rock: where a hole is cut to see the player behind a wall, one sees dark ground, not nothing
  if (!open(look)) add(new THREE.Mesh(flats([...w.rock, [X0 - OUT, Y0 - OUT, X0, Y1 + OUT], [X1, Y0 - OUT, X1 + OUT, Y1 + OUT], [X0, Y0 - OUT, X1, Y0], [X0, Y1, X1, Y1 + OUT]], 0.004), new THREE.MeshStandardMaterial({ color: col(look.wall.top).multiplyScalar(1.3), roughness: 0.95 })));
  const rock = surface({ ...look.wall, metal: look.floor.metal, rough: 0.7 }, "wall", true);
  add(new THREE.Mesh(massOf(map, g, look, blocks), rock), true);
  if (look.floor.pattern === "earth") add(new THREE.Mesh(hillsOf(map, g, look.high, blocks), rock), true);

  // ---- the pits ----
  const pitMaterial = (gain = 1) => new THREE.ShaderMaterial({ vertexShader: PIT_VERT, fragmentShader: pitFragment(look.pit.kind), uniforms: { uTime: time, uFlash: flash, uGain: { value: gain }, uA2: { value: v3(look.pit.a) }, uB2: { value: v3(look.pit.b) }, uShine: { value: new THREE.Vector3(...(look.pit.shine ?? [0, 0, 0])) }, uHaze: { value: v3(look.air.haze) } }, toneMapped: false });
  const deep = w.pits.filter((p) => !p.drain).map((p) => p.at);
  if (deep.length) add(new THREE.Mesh(flats(open(look) ? [[X0 - OUT, Y0 - OUT, X1 + OUT, Y1 + OUT]] : deep, -look.pit.deep), pitMaterial()));
  const waters = w.pits.filter((p) => p.drain).map((p) => ({ drain: p.drain, level: 0.1, mesh: add(new THREE.Mesh(flats([p.at], 0), pitMaterial())) }));

  if (open(look)) openSky(scene, look, { ...pitMaterial().uniforms });
  if (look.cable) cableUp(scene, look, add, time);

  // ---- cover ----
  const low = map.cover.filter((c) => c[4] === "crate" || c[4] === "bulwark");
  coverUp(scene, low, look, models, rnd, lift);
  blocksUp(scene, blocks, look, models, rnd, add, rock);
  if (RAILED.has(look.floor.pattern) && look.pit.kind !== "water") railings(scene, map);
  roofThings(scene, map, g, look, models, rnd);
  lampsUp(scene, lamps, look);
  if (look.pit.kind === "gorge") pipeline(scene, w, add);
  if (look.floor.pattern === "moss") fernsUp(scene, g, map, rnd, time);
  models?.build(scene);
  const air = driftOf(scene, look, time);
  const shafts = shaftsOf(scene, map, look, time);

  let strike = 6;
  return {
    look, lamps, time, rnd,
    update(dt, at, sun) {
      time.value += dt;
      air.uniforms.uAt.value.set(at.x, 0, -at.y);
      for (const s of waters) if (sim().works?.have.has(s.drain) && s.level > -0.4) s.mesh.position.y = s.level = Math.max(-0.4, s.level - dt * 0.18);
        else s.mesh.position.y = s.level;
      for (const s of waters) s.mesh.visible = s.level > -0.3;
      if (look.lightning && sun) { // far off, soft: seen in the clouds below and as a paler moment on the deck
        strike -= dt;
        if (strike < 0) strike = 7 + Math.random() * 10;
        flash.value = strike < 0.35 ? Math.max(0, Math.sin((strike / 0.35) * Math.PI)) * 0.8 : 0;
        sun.intensity = look.air.power * (1 + flash.value * 0.9);
      }
      shafts?.(dt);
    },
    reset() {
      for (const s of waters) s.level = 0.1;
    },
  };
}

/** A dome round an open map: only scenes and a low camera see it. */
function openSky(scene, look, uniforms) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(230, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms, fragmentShader: skyFragment(look.pit.kind),
    vertexShader: "varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }" })); // always about the camera
  m.frustumCulled = false;
  m.renderOrder = -2;
  scene.add(m);
}

/** The elevator: a shaft of steel with lights running up it, out of sight above. look.cable = [x, y, radius]. */
function cableUp(scene, look, add, time) {
  const [x, y, r] = look.cable;
  const steel = new THREE.MeshStandardMaterial({ color: 0x596069, roughness: 0.45, metalness: 0.7 });
  const root = new THREE.Group();
  root.position.set(x, 0, -y);
  for (const k of [0, 1, 2]) {
    const a = (k * Math.PI * 2) / 3;
    root.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.16, 260, 10).translate(Math.cos(a) * r * 0.7, 100, Math.sin(a) * r * 0.7), steel));
  }
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(r, r * 0.09, 8, 36).rotateX(Math.PI / 2), steel, 26);
  for (let i = 0; i < 26; i++) rings.setMatrixAt(i, put(0, 0, -28 + i * 9));
  rings.frustumCulled = false;
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.42, 260, 20, 1, true).translate(0, 100, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, uniforms: { uTime: time, uC: { value: new THREE.Vector3(...look.glow) } },
    vertexShader: "varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uTime; uniform vec3 uC; varying float vY; void main() { float p = pow(0.5 + 0.5 * sin(vY * 0.35 - uTime * 3.0), 10.0); gl_FragColor = vec4(uC * (0.05 + 0.5 * p), 1.0); }" }));
  root.add(rings, glow);
  scene.add(root);
}

// ---- things ----

const glowing = (rgb, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...rgb.map((v) => v * k)), toneMapped: false });
const many = (scene, geo, mat, list, shadow = true) => {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((x, i) => m.setMatrixAt(i, x));
  m.castShadow = shadow;
  m.receiveShadow = true;
  m.computeBoundingSphere();
  scene.add(m);
  return m;
};
const put = (x, y, z, yaw = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, z, -y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));

/** A breastwork one metre long: a foot, a leaning plate, a cap; and the thin light in its cap. */
function bulwark() {
  const prism = (pts, x0, x1) => {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    return new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x0, 0, 0);
  };
  const body = prism([[-0.34, 0], [0.34, 0], [0.34, 0.16], [0.24, 0.3], [0.19, 0.88], [0.24, 0.96], [0.24, LOW], [-0.24, LOW], [-0.24, 0.96], [-0.19, 0.88], [-0.24, 0.3], [-0.34, 0.16]], -0.49, 0.49);
  const ribs = mergeGeometries([-0.44, 0.36].map((x) => prism([[-0.3, 0.1], [0.3, 0.1], [0.27, 1.0], [-0.27, 1.0]], x, x + 0.08)));
  return { body: mergeGeometries([body, ribs]), light: mergeGeometries([new THREE.BoxGeometry(0.8, 0.03, 0.02).translate(0, 0.62, 0.225), new THREE.BoxGeometry(0.8, 0.03, 0.02).translate(0, 0.62, -0.225)]) };
}

function coverUp(scene, low, look, models, rnd, lift) {
  if (look.cover === "field") { // a gorge above the works: what soldiers bring with them
    for (const [ax, ay, bx, by, kind] of low) {
      const k = kind === "crate" && models?.has("crate") ? "crate" : rnd() < 0.5 && models?.has("sandbag") ? "sandbag" : "barrier";
      if (!models?.has(k)) continue;
      const t = models.pick(k, rnd() * 9);
      models.put(t, alongSegment(k, ax, ay, bx, by, t.size, k === "crate" ? 1.0 : LOW, k === "crate" ? 0.9 : THICK + 0.15), lift);
    }
    return;
  }
  const lights = [], bodies = [];
  for (const [ax, ay, bx, by, kind] of low) {
    const len = Math.hypot(bx - ax, by - ay);
    const [mx, my, yaw] = [(ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax)];
    if (kind === "crate" && models?.has("sfcrate")) {
      const t = models.pick("sfcrate", rnd() * 9);
      models.put(t, alongSegment("sfcrate", ax, ay, bx, by, t.size, LOW, 0.95), lift);
      continue;
    }
    const n = Math.max(1, Math.round(len));
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5) / n - 0.5) * len;
      const m = put(mx + Math.cos(yaw) * s, my + Math.sin(yaw) * s, 0, yaw, len / n);
      bodies.push(m);
      lights.push(m);
    }
  }
  const { body, light } = bulwark();
  many(scene, body, new THREE.MeshStandardMaterial({ color: col(look.wall.a).lerp(col(0x8b9096), 0.35), roughness: 0.55, metalness: 0.45 }), bodies);
  many(scene, light, glowing(look.glow, 0.8), lights, false);
}

/** What stands where the plan leaves a block of rock in a room. */
function blocksUp(scene, blocks, look, models, rnd, add, rock) {
  const steel = new THREE.MeshStandardMaterial({ color: col(look.wall.b), roughness: 0.5, metalness: 0.6 });
  const caps = [], stems = [], glass = [], bases = [], hearts = [];
  for (const [x0, y0, x1, y1] of blocks) {
    const [cx, cy, lx, ly] = [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0];
    if (look.blocks === "boulder") {
      const ball = new THREE.IcosahedronGeometry(1, 5);
      ball.deleteAttribute("uv");
      ball.deleteAttribute("normal");
      const geo = mergeVertices(ball, 1e-3);
      const p = geo.attributes.position;
      const [a, b, c] = [rnd() * 9, rnd() * 9, rnd() * 9];
      for (let i = 0; i < p.count; i++) {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
        const boxy = 1 / Math.max(Math.abs(x) ** 0.6, Math.abs(y) ** 0.6, Math.abs(z) ** 0.6); // squarer than a ball: it fills its place
        const k = Math.min(boxy, 1.22) * (1 + 0.1 * Math.sin(x * 4 + a) * Math.cos(z * 5 + b) + 0.07 * Math.sin(y * 9 + c));
        p.setXYZ(i, x * k * lx * 0.47, Math.max(0, y * k + 0.55) * 2.0, z * k * ly * 0.47);
      }
      geo.computeVertexNormals();
      geo.setAttribute("along", new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i) + p.getZ(i) + a, p.getY(i), 0]).flat(), 3));
      const m = new THREE.Mesh(geo, rock);
      m.position.set(cx, 0, -cy);
      add(m, true);
      continue;
    }
    if (look.blocks === "machine" && models?.has("machine")) {
      const n = Math.max(1, Math.round(lx / 2.6)) * Math.max(1, Math.round(ly / 2.6));
      const cols = Math.max(1, Math.round(lx / 2.6));
      for (let i = 0; i < n; i++) {
        const t = models.pick("machine", rnd() * 40);
        const [w, h] = [lx / cols, ly / (n / cols)];
        const turn = rnd() < 0.5;
        models.put(t, [{ x: x0 + ((i % cols) + 0.5) * w, y: y0 + (Math.floor(i / cols) + 0.5) * h, yaw: turn ? Math.PI : 0, sx: w / t.size[0], sy: (1.9 + rnd() * 0.7) / t.size[1], sz: h / t.size[2] }], () => 0);
      }
      continue;
    }
    if (look.blocks === "pods") { // sleepers: glass on a steel foot, light inside, a shape in the light
      bases.push(put(cx, cy, 0, 0, lx, 0.3, ly));
      const [n, m] = [Math.max(1, Math.round(lx / 1.3)), Math.max(1, Math.round(ly / 1.6))];
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
        const [x, y] = [x0 + ((i + 0.5) / n) * lx, y0 + ((j + 0.5) / m) * ly];
        glass.push(put(x, y, 1.35));
        hearts.push(put(x, y, 1.25));
      }
      continue;
    }
    bases.push(put(cx, cy, 0, 0, lx, 0.55, ly)); // a bed of glowing caps
    const n = 5 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const [x, y, h, r] = [x0 + 0.6 + rnd() * (lx - 1.2), y0 + 0.6 + rnd() * (ly - 1.2), 1.1 + rnd() * 1.8, 0.5 + rnd() * 0.7];
      stems.push(put(x, y, 0.4, rnd() * 6, 1, h, 1));
      caps.push(put(x, y, 0.4 + h, rnd() * 6, r, r * 0.75, r));
    }
  }
  many(scene, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), steel, bases);
  if (glass.length) {
    many(scene, new THREE.CapsuleGeometry(0.46, 1.25, 6, 18), new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x2a9fe0, emissiveIntensity: 1.3, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.42, depthWrite: false }), glass, false);
    many(scene, new THREE.CapsuleGeometry(0.2, 0.95, 4, 10), new THREE.MeshStandardMaterial({ color: 0x10202c, emissive: 0x2a9ad6, emissiveIntensity: 0.5, roughness: 0.6 }), hearts, false);
  }
  if (caps.length) {
    const cap = new THREE.LatheGeometry([[0, 0.72], [0.35, 0.66], [0.7, 0.42], [0.95, 0.08], [1, -0.08], [0.8, -0.02], [0.3, 0.12], [0, 0.14]].map(([x, y]) => new THREE.Vector2(x, y)), 22);
    many(scene, new THREE.CylinderGeometry(0.07, 0.16, 1, 8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x8fd6b8, emissive: 0x1c6b50, emissiveIntensity: 0.6, roughness: 0.7 }), stems);
    const m = many(scene, cap, seeThrough(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.45, side: THREE.DoubleSide })), caps);
    const paints = [new THREE.Color(0.02, 0.55, 0.3), new THREE.Color(0.55, 0.05, 0.42), new THREE.Color(0.04, 0.2, 0.7)];
    caps.forEach((_, i) => m.setColorAt(i, paints[Math.floor(rnd() * 3)]));
    m.material.onBeforeCompile = ((before) => (s, r) => {
      before?.(s, r);
      s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = diffuseColor.rgb * 1.5;");
    })(m.material.onBeforeCompile);
    m.material.customProgramCacheKey = () => "works-caps";
  }
}

/** Posts and two bars wherever the floor ends over a pit: one sees at once where one cannot walk. */
function railings(scene, map) {
  const posts = [], bars = [];
  for (const [ax, ay, bx, by, kind] of map.cover) {
    if (kind !== "bank") continue;
    const len = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    const yaw = Math.atan2(uy, ux);
    for (let s = 0; s <= len + 0.01; s += len / Math.max(1, Math.round(len / 1.8))) posts.push(put(ax + ux * s, ay + uy * s, 0, yaw));
    for (const z of [0.5, 0.92]) bars.push(put((ax + bx) / 2, (ay + by) / 2, z, yaw, len, 1, 1));
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.4, metalness: 0.75 });
  many(scene, new THREE.BoxGeometry(0.06, 0.95, 0.06).translate(0, 0.47, 0), mat, posts, false);
  many(scene, new THREE.BoxGeometry(1, 0.045, 0.045), mat, bars, false);
}

/** Machines on the dead ground, well back from the edge and darker than anything one can hide behind. */
function roofThings(scene, map, g, look, models, rnd) {
  if (look.floor.pattern === "earth" || !models?.has("machine")) return;
  const [X0, Y0, X1, Y1] = map.size;
  const spots = [];
  for (let i = 0; i < 900 && spots.length < 46; i++) {
    const [x, y] = [Math.floor(X0 + 3 + rnd() * (X1 - X0 - 6)), Math.floor(Y0 + 3 + rnd() * (Y1 - Y0 - 6))];
    const clear = [-3, -1, 1, 3].every((a) => [-3, -1, 1, 3].every((b) => g.at(x + a, y + b) === "rock"));
    if (clear && spots.every(([a, b]) => Math.hypot(a - x, b - y) > 4.5)) spots.push([x, y]);
  }
  const byKind = new Map();
  for (const [x, y] of spots) {
    const t = models.pick("machine", rnd() * 40);
    const k = 0.8 + rnd() * 0.7;
    byKind.set(t, [...(byKind.get(t) ?? []), put(x, y, look.high - 0.3, Math.floor(rnd() * 4) * (Math.PI / 2), k, k, k)]);
  }
  for (const [t, list] of byKind) for (const part of t.parts) {
    const mat = part.material.clone();
    mat.color.multiplyScalar(0.5);
    many(scene, part.geometry, seeThrough(mat), list, false);
  }
}

/** The lamps themselves: small bright discs overhead would hide the fight, so each is a pair of lit bars in the floor. */
function lampsUp(scene, lamps, look) {
  if (!lamps.length) return;
  many(scene, mergeGeometries([new THREE.BoxGeometry(0.7, 0.02, 0.06).translate(0, 0.01, 0.12), new THREE.BoxGeometry(0.7, 0.02, 0.06).translate(0, 0.01, -0.12)]), glowing(look.lamp.colour, 2.4), lamps.map((l) => put(l.x, l.y, 0.01)), false);
}

/** Glowing blades along the walls, where nobody walks: they sway. */
function fernsUp(scene, g, map, rnd, time) {
  const [X0, Y0, X1, Y1] = map.size;
  const list = [];
  for (let i = 0; i < 26000 && list.length < 2600; i++) {
    const [x, y] = [X0 + rnd() * (X1 - X0), Y0 + rnd() * (Y1 - Y0)];
    if (g.at(Math.floor(x), Math.floor(y)) !== "floor") continue;
    const r = 0.25 + rnd() * 0.75;
    if (![[r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => g.at(Math.floor(x + a), Math.floor(y + b)) === "rock")) continue;
    list.push(put(x, y, 0, rnd() * 6.3, 0.7 + rnd() * 0.6, 0.45 + rnd() * 0.8, 0.7 + rnd() * 0.6));
  }
  const blade = (yaw, lean) => {
    const p = new THREE.PlaneGeometry(0.09, 1, 1, 4).translate(0, 0.5, 0);
    const a = p.attributes.position;
    for (let i = 0; i < a.count; i++) { const h = a.getY(i); a.setX(i, a.getX(i) * (1 - h * 0.85)); a.setZ(i, lean * h * h); a.setY(i, h * (1 - 0.25 * h)); }
    return p.rotateY(yaw);
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0x1f7d57, roughness: 0.7, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime; varying float vH;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvH = position.y; float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z; transformed.x += sin(uTime * 1.3 + ph) * 0.1 * vH * vH;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vH;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = mix(vec3(0.0, 0.05, 0.04), vec3(0.15, 1.3, 0.75), pow(vH, 3.0)) * 0.8;");
  };
  mat.customProgramCacheKey = () => "works-fern";
  many(scene, mergeGeometries([0, 1, 2, 3, 4].map((k) => blade(k * 1.257, 0.3 + (k % 3) * 0.14))), mat, list, false);
}

function pipeline(scene, w, add) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8c7a66, roughness: 0.6, metalness: 0.5 });
  for (const { at: [x0, y0, x1, y1] } of w.pits) {
    if (x1 - x0 < 30) continue;
    for (const k of [0.35, 0.62]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, x1 - x0, 18).rotateZ(Math.PI / 2), mat);
      pipe.position.set((x0 + x1) / 2, -2.4, -(y0 + (y1 - y0) * k));
      add(pipe, true);
      many(scene, new THREE.CylinderGeometry(0.66, 0.66, 0.3, 18).rotateZ(Math.PI / 2), mat, Array.from({ length: Math.floor((x1 - x0) / 6) }, (_, i) => put(x0 + 3 + i * 6, y0 + (y1 - y0) * k, -2.4)));
    }
  }
}

/** What floats in the air round the player: sand, frost, spores, embers, rain. One draw call, moved by the card. */
function driftOf(scene, look, time) {
  const { tint, n, fall, size, wind, glow = false, streak = false } = look.drift;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, () => Math.random()), 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false,
    uniforms: { uTime: time, uAt: { value: new THREE.Vector3() }, uTint: { value: col(tint).multiplyScalar(glow ? 2.4 : 1) }, uFall: { value: fall }, uSize: { value: size }, uWind: { value: wind } },
    vertexShader: `uniform float uTime, uFall, uSize, uWind; uniform vec3 uAt; varying float vA; const vec3 BOX = vec3(46.0, 12.0, 42.0);
      void main() { float k = fract(position.x * 91.7 + position.y * 37.1); vec3 p = position * BOX;
        p += vec3(uWind * (0.7 + 0.6 * k), -uFall * (0.7 + 0.6 * k), -uWind * 0.3) * uTime ${streak ? "" : "+ 0.5 * vec3(sin(uTime * (0.6 + k) + k * 40.0), 0.3 * sin(uTime * 0.9 + k * 17.0), cos(uTime * (0.5 + k) + k * 23.0))"};
        p = mod(p - uAt, BOX) - BOX * vec3(0.5, 0.0, 0.5) + uAt; vec4 c = modelViewMatrix * vec4(p, 1.0);
        vA = ${glow ? "(0.45 + 0.55 * sin(uTime * (1.0 + 2.0 * k) + k * 50.0)) *" : ""} smoothstep(0.0, 1.2, p.y) * smoothstep(12.0, 8.0, p.y); gl_PointSize = uSize * (1.0 + k) * ${streak ? "3.0" : "1.6"} / max(1.0, -c.z * 0.1) * 0.35; gl_Position = projectionMatrix * c; }`,
    fragmentShader: streak
      ? "uniform vec3 uTint; varying float vA; void main() { vec2 q = gl_PointCoord - 0.5; float l = smoothstep(0.045, 0.0, abs(q.x + q.y * 0.12)) * smoothstep(0.5, 0.1, abs(q.y)); if (l < 0.02) discard; gl_FragColor = vec4(uTint, l * vA * 0.4); }"
      : "uniform vec3 uTint; varying float vA; void main() { float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; gl_FragColor = vec4(uTint, vA * 0.6 * smoothstep(0.5, 0.1, r)); }",
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  scene.add(pts);
  return mat;
}

/** Light standing in the wells inside rooms, where something down there burns. */
function shaftsOf(scene, map, look, time) {
  if (!["plasma", "void", "stars", "coolant", "slag"].includes(look.pit.kind)) return null;
  const wells = map.works.pits.filter((p) => !p.drain && (p.at[2] - p.at[0]) * (p.at[3] - p.at[1]) <= 48).map((p) => p.at);
  if (!wells.length) return null;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, uniforms: { uTime: time, uC: { value: new THREE.Vector3(...look.glow) } },
    vertexShader: "varying vec2 vP; void main() { vP = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uTime; uniform vec3 uC; varying vec2 vP; void main() { float s = pow(0.5 + 0.5 * sin(vP.x * 50.0 + sin(vP.y * 6.0 - uTime * 2.0) * 1.5), 2.0); float a = (1.0 - vP.y) * (1.0 - vP.y) * (0.05 + 0.1 * s); gl_FragColor = vec4(uC * a, 1.0); }",
  });
  const m = many(scene, new THREE.CylinderGeometry(0.5, 0.42, 1, 28, 1, true).translate(0, 0.5, 0), mat, wells.map(([x0, y0, x1, y1]) => put((x0 + x1) / 2, (y0 + y1) / 2, -look.pit.deep * 0.4, 0, (x1 - x0) * 0.8, look.pit.deep * 0.4 + 4.5, (y1 - y0) * 0.8)), false);
  m.receiveShadow = false;
  return () => {};
}
