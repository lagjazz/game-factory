// How the fight looks (kits/web/brawler): a stone terrace on a karst pillar above a sea of cloud (or a street, street.js),
// seen from above at three-quarters; skinned fighters; the camera that follows the fight and punches with the blows.
// Everything in the arena comes from assets/arena/ (factory/pipelines/web_brawler.py pack_arena).
import * as THREE from "three";
import { BloomEffect, EffectComposer, EffectPass, HueSaturationEffect, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { gltf } from "../three/environment.js";
import { makeBody } from "../three/fighters.js";
import { makeVfx } from "./vfx.js";
import { makeHitFx } from "./hitfx.js";
import { TIERS } from "./rules.js";
import { buildStreet } from "./street.js";
import { clipTimeAt, drawnAt, yawAt } from "./tween.js";
import { LOOK, lightAt } from "./looks.js";
import { groundOf } from "./level.js";
import { chunkKey } from "./lamps.js";
import { makeBuns, makeDebris } from "./debris.js";
import { makeQuality } from "../core/quality.js";
import { warmUp } from "../core/warm.js";
import { makeArmory } from "./armory.js";
import { makeSky } from "./sky.js";
import { makeStilts } from "./stilts.js";
import { makeWear } from "./wear.js";
import { makeDragon } from "./dragon.js";
import { makeCanal } from "./canal.js";
import { blow, buildMasonry } from "./masonry.js";
import { layGround, lift, stand } from "./ground.js";
import { makeIronbrella } from "./ironbrella.js";
import { makeAlive } from "./alive.js";
import { makeCrowd } from "./crowd.js";
import { makeGhosts } from "./ghosts.js";
import { makeScars } from "./scars.js";
import { Grade } from "./grade.js";
import { anchorOf, frameOf } from "./cinema.js";

const CHUNK = 56; // metres a side of a chapter's prop squares, counted from the ground's south-west corner

const DIR = "./assets/arena/";
// metres the camera is knocked along a blow, by tier
export const KICK = { light: 0.03, medium: 0.055, heavy: 0.09, crit_finisher: 0.14 };
export const CAMERA = { fov: 36, pitch: 47, distance: 10.5, lift: 0.95 }; // a fighting game seen from above, not a map
const v3 = (x, y, z) => new THREE.Vector3(x, z, -y);

// ---------- the arena ----------

function hash(n) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}
/** Smooth noise around a circle (a for angle, k for which noise). */
function wobble(a, k) {
  let v = 0;
  for (let o = 1; o <= 4; o++) v += Math.sin(a * (o * 3 + k) + hash(o + k * 7) * 6.28) / o;
  return v;
}

function stoneMaterial(maps, renderer, size, repeat = 1) {
  const loader = new THREE.TextureLoader();
  const load = (file, color) => {
    const t = loader.load(DIR + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(repeat / size);
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = load(maps.arm);
  return new THREE.MeshStandardMaterial({
    map: load(maps.diff, true), normalMap: load(maps.nor), normalScale: new THREE.Vector2(1, -1),
    roughnessMap: arm, metalnessMap: arm, aoMap: arm, aoMapIntensity: 0.9, metalness: 0, roughness: 1,
  });
}

/**
 * The fighting floor: a disc of laid stone, raised a hand's breadth, with a dressed edge. The stone is broken up so it
 * does not read as wallpaper from above: slow patches of wear and dirt (the plateau's own ground), and two inlaid rings
 * of darker stone that mark the circle like an old training ground.
 */
function floorOf(arena, renderer) {
  const R = arena.radius;
  const mat = stoneMaterial(arena.floor, renderer, arena.floor.size_m * 1.25);
  const loader = new THREE.TextureLoader();
  const dirt = arena.ground ? loader.load(DIR + arena.ground.diff) : null;
  if (dirt) {
    dirt.wrapS = dirt.wrapT = THREE.RepeatWrapping;
    dirt.colorSpace = THREE.SRGBColorSpace;
  }
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDirt = { value: dirt };
    sh.uniforms.uR = { value: R };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vFloor;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvFloor = position.xz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec2 vFloor; uniform sampler2D uDirt; uniform float uR;
      float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
      {
        float r = length(vFloor);
        float big = fn(vFloor * 0.22) * 0.6 + fn(vFloor * 0.61) * 0.4;
        // wear: stone lighter where feet go (the middle), darker and dirtier toward the rim
        diffuseColor.rgb *= mix(0.82, 1.12, big) * mix(1.06, 0.86, smoothstep(uR * 0.4, uR, r));
        ${dirt ? "vec3 d = texture2D(uDirt, vFloor * 0.11).rgb; float m = smoothstep(0.55, 0.8, fn(vFloor * 0.35 + 7.0)) * 0.55 + smoothstep(uR - 1.4, uR, r) * 0.5; diffuseColor.rgb = mix(diffuseColor.rgb, d * 0.9, clamp(m, 0.0, 0.75));" : ""}
        // two inlaid rings of dark stone
        float ring = smoothstep(0.05, 0.0, abs(r - uR * 0.92) - 0.16) + smoothstep(0.04, 0.0, abs(r - 2.2) - 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.4, 0.38), ring * 0.85);
      }`);
  };
  const top = new THREE.Mesh(new THREE.CircleGeometry(R, 128).rotateX(-Math.PI / 2), mat);
  top.receiveShadow = true;
  // the uv of the circle runs 0..1 across it: scale to metres so the stones keep their size
  top.geometry.attributes.uv.array.forEach((_, i, a) => (a[i] *= R * 2));
  top.geometry.setAttribute("uv1", top.geometry.attributes.uv);
  const edgeMat = stoneMaterial(arena.floor, renderer, arena.floor.size_m);
  const edge = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.06, R + 0.2, 0.32, 128, 1, true).translate(0, -0.16, 0), edgeMat);
  edge.geometry.attributes.uv.array.forEach((v, i, a) => (a[i] = i % 2 === 0 ? v * Math.PI * 2 * R : v * 0.32));
  edge.receiveShadow = edge.castShadow = true;
  const g = new THREE.Group();
  g.add(top, edge);
  return g;
}

/** The pillar top around the floor, its ragged edge, and the cliff that falls from it into the clouds. */
function pillarOf(arena, renderer) {
  const R = arena.radius;
  const outer = R + 10.5;
  const deep = arena.cliff;
  const segs = 160;
  // a terrain set may be sized for a whole hillside (90 m); seen from 10 m up it must tile at a few metres
  const mat = arena.ground ? stoneMaterial(arena.ground, renderer, Math.min(6, Math.max(3, arena.ground.size_m))) : new THREE.MeshStandardMaterial({ color: 0x6d6658, roughness: 1 });
  const edgeAt = (a) => outer + wobble(a, 1) * 1.6 + wobble(a, 5) * 0.5;
  // the ground: rings from the floor's edge out to the ragged rim, sloping a little down
  const rings = 10;
  const pos = [];
  const uv = [];
  for (let r = 0; r <= rings; r++) {
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const k = r / rings;
      const rad = R + 0.15 + (edgeAt(a) - R - 0.15) * k;
      const y = -0.12 - k * k * 0.9 + (r > 0 && r < rings ? wobble(a * 3 + r, 2) * 0.08 * k : 0);
      pos.push(Math.cos(a) * rad, y, -Math.sin(a) * rad);
      uv.push(Math.cos(a) * rad, Math.sin(a) * rad);
    }
  }
  // the cliff: the rim's ring carried down, bulging in and out like karst
  const rows = 14;
  for (let r = 1; r <= rows; r++) {
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const k = r / rows;
      const rad = edgeAt(a) - k * 2.5 + wobble(a * 2 + r * 0.7, 3) * 0.9 * Math.sin(k * Math.PI) - k * k * 3;
      const y = -1.02 - k * deep;
      pos.push(Math.cos(a) * rad, y, -Math.sin(a) * rad);
      uv.push((a / (Math.PI * 2)) * outer * Math.PI * 2 * 0.5, y * 0.8);
    }
  }
  const idx = [];
  const lines = rings + rows + 1;
  for (let r = 0; r < lines - 1; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * (segs + 1) + s;
      const b = a + segs + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("uv1", geo.attributes.uv);
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}

/** The sea of cloud below and the puffs that drift past the pillar. */
function cloudsOf(arena, scene) {
  const loader = new THREE.TextureLoader();
  const updates = [];
  if (!arena.clouds.length) return () => {};
  const sea = loader.load(DIR + arena.clouds[0]);
  sea.colorSpace = THREE.SRGBColorSpace;
  sea.wrapS = sea.wrapT = THREE.RepeatWrapping;
  sea.repeat.set(5, 5);
  const seaMat = new THREE.MeshBasicMaterial({ map: sea, transparent: true, opacity: 0.95, depthWrite: false, fog: true, color: 0xfff0e0 });
  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), seaMat);
  seaMesh.position.y = -arena.cliff * 0.72;
  seaMesh.renderOrder = -1;
  scene.add(seaMesh);
  // a second layer a little higher, slower, for depth
  const sea2 = sea.clone();
  sea2.repeat.set(3, 3);
  const sea2Mat = seaMat.clone();
  sea2Mat.map = sea2;
  sea2Mat.opacity = 0.45;
  const sea2Mesh = new THREE.Mesh(seaMesh.geometry, sea2Mat);
  sea2Mesh.position.y = seaMesh.position.y + 5;
  scene.add(sea2Mesh);
  updates.push((t) => {
    sea.offset.set(t * 0.004, t * 0.0016);
    sea2.offset.set(-t * 0.002, t * 0.003);
  });
  const puffs = arena.clouds.slice(1).map((f) => {
    const t = loader.load(DIR + f);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  if (puffs.length) {
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.SpriteMaterial({ map: puffs[i % puffs.length], transparent: true, depthWrite: false, opacity: 0.85, color: 0xfff1e2, fog: true });
      const s = new THREE.Sprite(mat);
      const a = hash(i * 3.1) * Math.PI * 2;
      const r = arena.radius + 16 + hash(i * 7.7) * 70;
      const y = -arena.cliff * (0.2 + hash(i * 1.3) * 0.5);
      const size = 14 + hash(i * 5.1) * 26;
      s.scale.set(size, size * 0.5, 1);
      s.position.set(Math.cos(a) * r, y, -Math.sin(a) * r);
      scene.add(s);
      const speed = 0.25 + hash(i) * 0.5;
      const home = s.position.clone();
      updates.push((t) => s.position.set(home.x + Math.sin(t * 0.01 * speed + i) * 6 + t * speed * 0.05 % 30, home.y + Math.sin(t * 0.07 + i) * 0.6, home.z));
    }
  }
  return (t) => updates.forEach((u) => u(t));
}

const CUT = new WeakMap();
/** Does this colour map have holes (alpha well under 1 somewhere)? Sampled once, small. */
function cutOut(map) {
  const img = map?.image;
  if (!img?.width) return false;
  if (!CUT.has(img)) {
    const c = document.createElement("canvas");
    c.width = c.height = 48;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, 48, 48);
    const d = g.getImageData(0, 0, 48, 48).data;
    let holes = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 100) holes++;
    CUT.set(img, holes > 48);
  }
  return CUT.get(img);
}

/** Props from the arena list, one instanced mesh per part, so six lamps are one draw call each part. */
async function propsOf(arena, scene, look, breaks = new Map(), floats = new Map()) {
  // one batch per model and look: a sign that glows pink and the same sign glowing cyan are two batches; in a chapter
  // also one per square of ground, so the squares out of view are skipped
  const byGlb = new Map();
  const corner = arena.chapter ? [arena.center[0] - arena.yard[0] / 2, arena.center[1] - arena.yard[1] / 2] : [0, 0];
  const built = []; // houses and walls, baked together (masonry.js)
  for (const p of arena.props) {
    const square = arena.chapter ? `|${chunkKey(p.at[0] - corner[0], p.at[1] - corner[1], CHUNK)}` : "";
    if (p.merge) {
      built.push({ row: p, square: Math.floor((p.at[0] - corner[0]) / CHUNK) }); // the camera runs along x: strips will do
      continue;
    }
    const key = `${p.glb}|${p.glow ?? ""}|${p.glow_power ?? ""}|${p.cast ?? ""}${square}`;
    if (!byGlb.has(key)) byGlb.set(key, []);
    byGlb.get(key).push(p);
  }
  const reach = arena.radius ?? Math.hypot(...(arena.yard ?? [20, 20])) / 2;
  const placed = (p) => new THREE.Matrix4().compose(v3(p.at[0], p.at[1], p.at[2] ?? 0),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(p.yaw ?? 0)),
    new THREE.Vector3().setScalar(p.scale ?? 1));
  if (built.length) buildMasonry(scene, await Promise.all(built.map(async (b) => ({ ...b, root: (await loadOnce(DIR + b.row.glb)).scene, at: placed(b.row) }))));
  const index = new Map(arena.props.map((p, i) => [p, i]));
  await Promise.all([...byGlb].map(async ([key, rows]) => {
    const file = key.split("|")[0];
    const { glow, glow_power: power, cast } = rows[0];
    const root = (await loadOnce(DIR + file)).scene;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      let mat = o.material;
      // a sign or a lit window: its own colours, brightened, give the light (neon tubes bright, the backing dark)
      if (glow) {
        mat = mat.clone();
        Object.assign(mat, { emissive: new THREE.Color(glow), emissiveMap: mat.map, emissiveIntensity: power ?? 4 });
      } else if (arena.chapter) darkGlass(mat, look);
      // leaves, needles and grass cards whose export lost their cut-out flag: their colour map still has the holes
      if (mat.alphaTest > 0 || mat.transparent || cutOut(mat.map)) Object.assign(mat, { alphaTest: 0.42, transparent: false, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(o.geometry, mat, rows.length);
      const paint = rows.some((p) => p.tint) && !/glass|interior/i.test(mat.name); // a house front painted its own colour
      const m = new THREE.Matrix4();
      rows.forEach((p, i) => {
        const at = placed(p);
        mesh.setMatrixAt(i, m.copy(at).multiply(o.matrixWorld));
        if (paint) mesh.setColorAt(i, new THREE.Color(p.tint ?? "#ffffff"));
        if (p.float) {
          if (!floats.has(p)) floats.set(p, { prop: p, parts: [] }); // a boat: every part of it rocks (canal.js)
          floats.get(p).parts.push({ mesh, i, m: m.clone() });
        }
        // a prop that breaks: every part of it, to shake and to hide (breakables.js)
        if (p.break) {
          const k = index.get(p);
          if (!breaks.has(k)) breaks.set(k, { parts: [], color: p.break.color ?? 0x8a6a45, at: p.at });
          breaks.get(k).parts.push({ mesh, i, m: m.clone() });
        }
      });
      if (rows.some((p) => p.break || p.float)) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const far = !arena.chapter && rows.every((p) => Math.hypot(p.at[0], p.at[1]) > reach + 20);
      mesh.castShadow = cast !== false && !far && !(mat.alphaTest > 0);
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    });
  }));
}

/** Unreal glass and room-interior materials arrive as plain opaque white (their translucency does not export): the
 * untextured ones become dark glossy glass and dim rooms, or every window is a white pane. */
function darkGlass(mat, look) {
  if (!mat.map && /glass/i.test(mat.name)) Object.assign(mat, { color: new THREE.Color(look.night ? 0x0b0e14 : 0x5d6b78), roughness: 0.06, metalness: 0.2, envMapIntensity: 0.5 });
  else if (!mat.map && /interior|pure_white/i.test(mat.name)) Object.assign(mat, { color: new THREE.Color(0x1c1712), emissive: new THREE.Color(look.night ? 0x120b06 : 0) });
}

/** A chapter batches one model in many squares: it is loaded once. */
const LOADS = new Map();
function loadOnce(url) {
  if (!LOADS.has(url)) LOADS.set(url, gltf.loadAsync(url));
  return LOADS.get(url);
}

/** The still props baked into one model by the build (walls, shutters, windows): drawn whole, shadows received only. */
async function staticOf(arena, scene, look) {
  if (!arena.static) return;
  const root = (await gltf.loadAsync(DIR + arena.static)).scene;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = true;
    const mat = o.material;
    darkGlass(mat, look);
    if (mat.alphaTest > 0 || mat.transparent || cutOut(mat.map)) Object.assign(mat, { alphaTest: 0.42, transparent: false, side: THREE.DoubleSide });
  });
  scene.add(root);
}

async function skyOf(arena, scene, renderer, look) {
  const hdr = await new HDRLoader().loadAsync(DIR + arena.sky.hdr);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  // turn the sky so its sun sits where our light comes from
  const { data, width, height } = hdr.image;
  let best = -1;
  let at = 0;
  for (let i = 0; i < width * height; i++) {
    const v = THREE.DataUtils.fromHalfFloat(data[i * 4 + 1]);
    if (v > best) ((best = v), (at = i));
  }
  const azimuth = ((at % width) / width - 0.5) * 2 * Math.PI;
  const turn = azimuth + THREE.MathUtils.degToRad(look.from);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(hdr).texture;
  scene.environmentIntensity = look.sky;
  scene.environmentRotation.y = turn;
  const bg = await new THREE.TextureLoader().loadAsync(DIR + arena.sky.background);
  bg.mapping = THREE.EquirectangularReflectionMapping;
  bg.colorSpace = THREE.SRGBColorSpace;
  scene.background = bg;
  scene.backgroundRotation.y = turn;
  hdr.dispose();
  pm.dispose();
}

/** Only a body's big parts cast shadows: eyes, brows, teeth and lashes cost a shadow draw each and show nothing. */
function trimShadows(body) {
  const parts = [];
  body.group.traverse((o) => o.isMesh && parts.push(o));
  parts.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
  parts.forEach((m, i) => (m.castShadow = i < 3));
  return body;
}

// ---------- the view ----------

export async function createView(stage, game, chars, sim, say = () => {}, opts = {}) {
  const reduced = !!opts.reduced;
  const mobile = matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // not PCFSoft: three.js turns that into this at the first shadow, and every shader built before is built again
  renderer.info.autoReset = false;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.3, 900);
  // a chapter's ground is paved under its whole walk; an arena's is its yard
  const arena = game.level ? { ...game.arena, ...groundOf(game.level), water: game.level.water, chapter: true } : game.arena;
  layGround(game.level?.bridges);
  let look = lightAt(arena.hours, game.level?.start?.[0] ?? 0, LOOK[arena.lighting] ?? LOOK.golden);
  const cam = { ...CAMERA, ...(arena.camera ?? {}) }; // a walled street pulls the camera back to show its walls
  renderer.toneMappingExposure = look.exposure;

  const street = arena.style === "street";
  say("Sky");
  await skyOf(arena, scene, renderer, look);
  if (look.grade) scene.background = new THREE.Color(look.fog); // the street's ends melt into the haze, not into a sky photo
  if (look.night) scene.background = new THREE.Color(look.night); // walled in at night: no sky to see
  scene.fog = new THREE.FogExp2(look.fog, look.dense);
  const sun = new THREE.DirectionalLight(look.sun, look.power);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const half = game.level ? 24 : street ? Math.max(...arena.yard) / 2 + 2 : 22; // a chapter's shadows follow the hero
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 140 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  let a = THREE.MathUtils.degToRad(look.from);
  let e = THREE.MathUtils.degToRad(look.up);
  sun.position.set(Math.cos(a) * Math.cos(e) * 60, Math.sin(e) * 60, -Math.sin(a) * Math.cos(e) * 60);
  scene.add(sun, sun.target);
  // a cool fill from the opposite side, so the shadow side of a face is not black
  const fill = new THREE.DirectionalLight(look.grade ? 0xffe2c4 : 0x9fb8ff, look.grade ? 0.55 : street ? 0.15 : 0.5); // a street by day: light thrown back by the sunny side
  fill.position.set(-sun.position.x, 25, -sun.position.z);
  scene.add(fill);

  const weather = { rain: 0, want: 0 }; // a scene may bring rain (cue "rain")
  let clouds = () => {};
  if (street) {
    say("Street");
    clouds = buildStreet(arena, scene, renderer, stoneMaterial, { mobile, reduced, weather });
  } else {
    say("Stone terrace");
    scene.add(floorOf(arena, renderer), pillarOf(arena, renderer));
    clouds = cloudsOf(arena, scene);
  }
  say("Props");
  const breaks = new Map(); // prop index -> its instances (propsOf)
  const floats = new Map();
  await Promise.all([propsOf(arena, scene, look, breaks, floats), staticOf(arena, scene, look)]);
  const debris = makeDebris(scene);
  const buns = makeBuns(scene);
  const brella = makeIronbrella(scene, debris, !!game.reward); // the iron-umbrella boss's umbrella and falling signs
  const shaking = new Map(); // prop index -> seconds left
  const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
  const showProp = (k, matrix) => {
    for (const part of breaks.get(k)?.parts ?? []) {
      part.mesh.setMatrixAt(part.i, matrix ? matrix(part) : part.m);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  say("Fighters");
  const files = {};
  await Promise.all(Object.values(chars).map(async (c) => (files[c.name] = await gltf.loadAsync(`./assets/chars/${c.glb}`))));
  const hitfx = await makeHitFx(scene, camera, game.hitfx ?? {});
  const vfx = makeVfx(scene, camera, reduced, hitfx);

  const ghosts = makeGhosts(scene);
  const scars = makeScars(scene);
  const wayOf = (l) => {
    const [r, h] = [THREE.MathUtils.degToRad(l.from), THREE.MathUtils.degToRad(l.up)];
    return new THREE.Vector3(-Math.cos(r) * Math.cos(h), -Math.sin(h), Math.sin(r) * Math.cos(h));
  };
  const lightWay = wayOf(look);
  const alive = arena.alive || arena.shafts ? makeAlive(scene, arena.alive ?? [], { dir: lightWay, dirAt: (x) => wayOf(lightAt(arena.hours, x, look)), warm: look.warm ?? 0xfff0d8, beams: arena.shafts ?? [], roofs: arena.shade ?? [],
    fire: (at, k, dt) => vfx.fire(at, k, dt), pop: (at) => vfx.pop(at), height: () => renderer.domElement.height }) : null;
  const sky = arena.hours ? makeSky(scene) : null;
  sky?.light(look, lightWay);
  const canal = arena.water?.length ? makeCanal(scene, arena, look, lightWay, [...floats.values()]) : null;
  const armory = await makeArmory(scene, game.arms);
  const stilts = makeStilts(scene);
  const wear = await makeWear(scene, game.wear, files);
  const dragon = game.dragon ? await makeDragon(scene, game.dragon.url, { ...game.dragon, fire: (at, k, dt) => vfx.fire(at, k, dt) }) : null;
  await alive?.ready;
  say("People");
  const crowd = await makeCrowd(scene, arena.crowd, { mobile, most: arena.seen });
  canal?.mirror(camera);
  const grade = new Grade(look.grade ?? 0);
  let soft = null; // the contact shadows' pass, if this screen gets one

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  if (!mobile) {
    const ao = (soft = new N8AOPostPass(scene, camera));
    ao.autoDetectTransparency = ao.configuration.transparencyAware = false; // or it draws every leaf and spark twice more
    Object.assign(ao.configuration, { aoRadius: 1.0, distanceFalloff: 1, intensity: 2.0, halfRes: true, gammaCorrection: false });
    composer.addPass(ao);
  }
  const [bloom, threshold] = look.bloom ?? [0.85, 0.95];
  composer.addPass(new EffectPass(camera, new BloomEffect({ intensity: bloom, luminanceThreshold: threshold, luminanceSmoothing: 0.25, mipmapBlur: true }),
    new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), grade, new HueSaturationEffect({ saturation: 0.1 }),
    new VignetteEffect({ darkness: 0.5, offset: 0.28 }), new SMAAEffect()));

  let warming = false;
  const sharp = renderer.getPixelRatio();
  const quality = navigator.webdriver ? null : makeQuality(); // a slow card gets fewer pixels; the gates look at the full picture
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  let bodies = new Map();
  const focus = new THREE.Vector3(0, cam.lift, 0);
  let distance = cam.distance;
  let pitch = THREE.MathUtils.degToRad(cam.pitch);
  let trauma = 0;
  const IMPACT = 0.05; // seconds of an impact frame: three at 60 Hz
  let impactUntil = -1;
  let impactOn = false;
  // the camera is knocked along the blow and springs back: the blow's way reads on screen, not just a rattle
  const kick = new THREE.Vector3();
  const kickVel = new THREE.Vector3();
  let fovKick = 0;
  let fovVel = 0;
  let time = 0;
  let close = null; // {f, until}: the camera leans in on a super or a finishing blow
  let current = sim;
  let shot = null; // {shot, at, t}: a cutscene's camera (cinema.js)
  let hush = 0; // a super's hush: the world drains of colour
  let faded = 0;
  const trail = new Map(); // fighter id -> seconds to its next afterimage
  const squash = new Map(); // fighter id -> {t, amount}

  let cut = false; // back from a film shot: the play camera takes its place at once
  const view = {
    renderer,
    alive,
    crowd,
    /** What a blow does to the street round it: wind for what hangs, cracks, a shout from the crowd, afterimages. */
    stir(ev, s) {
      const big = { light: 0.12, medium: 0.35, heavy: 0.7, crit_finisher: 1.2 };
      if (ev.type === "hit") {
        const k = (big[ev.tier] ?? 0.2) * (ev.ko ? 1.3 : 1);
        alive?.gust(ev.at, ev.dir ?? 0, k);
        if (ev.att === s.player && (k >= 0.7 || ev.ko || ev.combo >= 5)) crowd?.cheer(Math.min(1, k * 0.7));
        if (ev.tier === "crit_finisher" || (ev.tier === "heavy" && ev.att === s.player && ev.o.z < 0.6 && Math.random() < 0.5)) {
          scars.crack([ev.o.x, ev.o.y], ev.tier === "crit_finisher" ? 1.9 : 0.95, ev.tier === "crit_finisher" ? [3.2, 1.8, 0.6] : [1.2, 0.7, 0.3]);
          debris.burst([ev.o.x, ev.o.y, 0.2], ev.dir ?? 0, 0x8d8376, ev.tier === "crit_finisher" ? 18 : 7, 0.7);
        }
      }
      if (ev.type === "land" && ev.heavy) alive?.gust([ev.f.x, ev.f.y, 0], 0, 0.5);
      if (ev.type === "blast") {
        alive?.gust(ev.at, 0, 1.6);
        scars.crack(ev.at, 2.4, [4, 1.6, 0.4]);
        debris.burst(ev.at, 0, 0x6b6258, 30, 1.3);
        debris.burst(ev.at, Math.PI, 0xc0392b, 20, 1.2);
        crowd?.cheer(1);
        if (!reduced) trauma = 1;
      }
      if (ev.type === "super") {
        hush = 1;
        alive?.gust([ev.f.x, ev.f.y, 0], ev.f.yaw, 1);
        crowd?.cheer(1);
      }
      if (ev.type === "splash") (canal?.splash(ev.at, ev.f.sunk ? 1 : 0.6), crowd?.cheer(0.9));
      if (ev.type === "ko") crowd?.cheer(ev.last ? 1 : 0.7);
    },
    /** The afterimages of whoever moves faster than the eye: a special, a super, a dash. */
    shadowOf(f, b, dt) {
      if (reduced || mobile) return;
      const fast = f.state === "dash" || (f.state === "attack" && (f.move?.kind === "special" || f.move?.kind === "super" || f.move?.kind === "follow")) || (f.state === "attack" && f.move?.tier === "heavy" && f.team === "player");
      if (!fast || f.hitstop > 0) return void trail.delete(f.id);
      const left = (trail.get(f.id) ?? 0) - dt;
      if (left > 0) return void trail.set(f.id, left);
      const strong = f.move?.kind === "super" || f.move?.kind === "follow";
      ghosts.leave(b.group, vfx.colorOf(f).map((c) => c * 0.42), strong ? 0.46 : 0.32, strong ? 1.25 : f.move?.kind === "special" ? 1.05 : 0.7);
      trail.set(f.id, 0.075);
    },
    scene,
    camera,
    /** the camera's framing ({pitch, distance, lift}): a probe may lower it to see the fighters side-on */
    cam,
    /** fighter id -> body, for the gate (planted feet) */
    get bodies() {
      return bodies;
    },
    onFrame(cb) {
      let last = performance.now();
      renderer.setAnimationLoop((now) => {
        if (warming) return void (last = now);
        const less = quality?.frame((now - last) / 1000);
        if (less) {
          renderer.setPixelRatio(sharp * less.scale);
          if (soft) soft.enabled = less.ao;
          resize();
        }
        cb(Math.min(0.1, Math.max(0, (now - last) / 1000)));
        last = now;
      });
    },
    /** Where (x, y, z) falls in screen pixels, off the screen included. */
    project(x, y, z) {
      const v = stand(x, y, z).project(camera);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    toScreen(x, y, z) {
      const v = stand(x, y, z).project(camera);
      return v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1 ? null : { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    event(ev, s) {
      vfx.event(ev, s);
      this.stir(ev, s);
      if (ev.type === "prop_hit") {
        shaking.set(ev.b.prop, 0.3);
        debris.burst(ev.at, ev.dir ?? 0, breaks.get(ev.b.prop)?.color, 3, 0.6);
      }
      if (ev.type === "topple") debris.burst([ev.f.x, ev.f.y, 0.5], ev.dir ?? 0, 0x9c6b3a, 16, 1.1);
      if (ev.type === "arm_break") debris.burst(ev.at, ev.dir ?? 0, 0x8a6a45, 14, 0.8);
      if (ev.type === "smash") {
        shaking.delete(ev.b.prop);
        showProp(ev.b.prop, () => HIDDEN);
        debris.burst([ev.b.x, ev.b.y, ev.b.h], ev.dir ?? 0, breaks.get(ev.b.prop)?.color, 22, 1);
        if (!reduced) trauma = Math.min(1, trauma + 0.35);
      }
      if (ev.type === "hit" && !reduced) {
        // the struck body squashes along the blow and springs back (the spec's 弹性挤压形变)
        const amount = { light: 0.05, medium: 0.08, heavy: 0.12, crit_finisher: 0.16 }[ev.tier] ?? 0.05;
        squash.set(ev.o.id, { t: 0, amount: amount * (ev.counter ? 1.3 : 1) });
      }
      if (ev.type === "hit" || ev.type === "block") {
        const t = TIERS[ev.tier] ?? TIERS.light;
        const scale = ev.type === "block" ? 0.45 : ev.o === s.player ? 1.2 : 1;
        if (!reduced) {
          trauma = Math.min(1, trauma + t.trauma * scale);
          fovKick += t.fov * (ev.type === "block" ? 0.3 : 1);
          const push = (KICK[ev.tier] ?? KICK.light) * scale * (ev.counter || ev.punish ? 1.3 : 1);
          kickVel.add(new THREE.Vector3(Math.cos(ev.dir ?? 0), 0, -Math.sin(ev.dir ?? 0)).multiplyScalar(push * 26));
          // a body struck in the air: the picture jolts up and down, as the blow juggles it (the juice spec)
          if (ev.type === "hit" && (ev.o.z > 0.3 || ev.o.state === "launched")) kickVel.y += push * 34;
        }
        if (ev.ko && ev.o.def.boss) close = { f: ev.o, until: time + 1.6, d: 7 };
      }
      if (ev.type === "super") close = { f: ev.f, until: time + 0.75, d: 6.5 };
      // a cutscene: the camera leans in on whoever speaks, and stays out for the narrator
      if (ev.type === "line") {
        const l = ev.line ?? {};
        if (l.shot) ((shot = { shot: l.shot, at: anchorOf(l.shot.on, s), t: 0 }), (close = null));
        else if (!shot) close = ev.f ? { f: ev.f, until: Infinity, d: 6.2 } : null;
        for (const cue of [l.cue].flat()) {
          if (cue === "rain") weather.want = 1;
          if (cue === "clear") weather.want = 0;
          if (cue === "memory") faded = 1;
          if (cue === "now") faded = 0;
        }
      }
      if (ev.type === "scene_end") ((close = null), (faded = 0), shot && ((shot = null), (cut = true)));
      if (ev.type === "hazard_warn") brella.warn(ev);
      if (ev.type === "hazard_fall") {
        brella.land(ev);
        if (!reduced) trauma = Math.min(1, trauma + 0.5);
      }
      if (ev.type === "phase" && ev.f.def.boss) close = { f: ev.f, until: time + 1.2, d: 6.5 };
      if (ev.type === "ko" && !reduced) trauma = Math.min(1, trauma + 0.6);
      if (ev.type === "wall" && !reduced) {
        trauma = Math.min(1, trauma + 0.45);
        kickVel.add(new THREE.Vector3(Math.cos(ev.dir), 0, -Math.sin(ev.dir)).multiplyScalar(-3));
      }
      // the impact frame: a finisher or a KO blow flips the picture to its negative for a moment (anime, SF6)
      if (ev.type === "hit" && !reduced && (ev.ko || ev.tier === "crit_finisher")) impactUntil = time + IMPACT;
    },
    reset(s) {
      for (const k of breaks.keys()) showProp(k); // a new fight: every crate whole again
      shaking.clear();
      debris.reset();
      brella.reset();
      scars.reset();
      shot = null;
      weather.want = 0;
      for (const b of bodies.values()) (ghosts.drop(b.group), b.remove());
      bodies = new Map();
      vfx.reset();
      current = s;
    },
    draw(dt, tween = 1) {
      time += dt;
      const s = current;
      debris.update(dt);
      buns.draw(s.items ?? [], time);
      for (const [k, left] of shaking) {
        const t = left - dt;
        if (t <= 0) {
          shaking.delete(k);
          showProp(k);
          continue;
        }
        shaking.set(k, t);
        // a struck crate jolts and settles: a small tilt about its foot, dying away
        const tilt = Math.sin(t * 60) * 0.08 * (t / 0.3);
        const at = breaks.get(k).at;
        const pivot = new THREE.Matrix4().makeTranslation(at[0], at[2] ?? 0, -at[1]);
        const turn = pivot.clone().multiply(new THREE.Matrix4().makeRotationZ(tilt)).multiply(pivot.clone().invert());
        showProp(k, (part) => turn.clone().multiply(part.m));
      }
      for (const f of s.fighters) {
        let b = bodies.get(f.id);
        if (!b) bodies.set(f.id, (b = trimShadows(makeBody(files[f.char.name], f, scene))));
        // the struck body shivers in its hitstop, the striker holds still
        const shiver = f.hitstop > 0 && ["hitstun", "blockstun", "launched", "knockdown", "ko", "dizzy"].includes(f.state) && !reduced ? 0.035 : 0;
        const [fx, fy, fz] = drawnAt(f, tween); // between the last two sim steps: no 60 Hz judder at 180 Hz
        b.group.position.set(fx + (Math.random() - 0.5) * shiver, fz + lift(fx, fy) + (f.stilts ?? 0), -fy + (Math.random() - 0.5) * shiver);
        b.draw(dt, { t: clipTimeAt(f, tween), yaw: yawAt(f, tween) });
        this.shadowOf(f, b, dt);
        b.base ??= b.group.scale.x;
        const sq = squash.get(f.id);
        if (sq) {
          sq.t += dt;
          // wide and short at the blow, then a damped wobble back: lasts about a quarter second
          const a = sq.amount * Math.exp(-sq.t * 14) * Math.cos(sq.t * 38);
          b.group.scale.set(b.base * (1 + a), b.base * (1 - a), b.base * (1 + a));
          if (sq.t > 0.35) (squash.delete(f.id), b.group.scale.setScalar(b.base));
        }
      }
      for (const [id, b] of bodies) {
        if (s.fighters.some((f) => f.id === id)) continue;
        ghosts.drop(b.group);
        armory.drop(b.group);
        b.remove();
        bodies.delete(id);
      }
      armory.draw(s, bodies);
      stilts.draw(s, bodies);
      wear.draw(s, bodies, dt);
      dragon?.update(dt, time, s, focus);
      brella.draw(dt, s, bodies, s.frame);
      vfx.update(dt, s);
      ghosts.update(dt);
      scars.update(dt);
      alive?.update(dt, time, focus, s);
      canal?.update(dt, time);
      sky?.update(time);
      blow(time);
      crowd?.draw(dt, focus, s);
      weather.rain += (weather.want - weather.rain) * Math.min(1, dt * 0.8);
      if (arena.hours) this.hour(focus.x);
      sun.intensity = look.power * (1 - 0.82 * weather.rain);
      scene.environmentIntensity = look.sky * (1 - 0.25 * weather.rain);
      hush = Math.max(0, hush - dt * 1.25);
      grade.set("uHush", Math.min(1, hush * 1.6));
      grade.set("uFaded", faded * 0.85);
      clouds(time, focus);
      this.aim(dt, s, tween);
      if (shot) this.film(dt);
      renderer.info.reset();
      composer.render(dt);
    },
    /** The time of day where the picture is: a chapter whose walk takes from sunrise to lamplight. */
    hour(x) {
      if (Math.abs(x - (this.hourX ?? 1e9)) < 0.05) return;
      this.hourX = x;
      look = lightAt(arena.hours, x, look);
      a = THREE.MathUtils.degToRad(look.from);
      e = THREE.MathUtils.degToRad(look.up);
      sun.color.set(look.sun);
      scene.fog.color.set(look.fog);
      scene.fog.density = look.dense;
      if (look.grade) scene.background.set(look.fog);
      renderer.toneMappingExposure = look.exposure;
      grade.set("uCool", look.grade ?? 0);
      canal?.light(look, wayOf(look));
      sky?.light(look, wayOf(look));
    },
    /** A cutscene's own camera, in place of the play one. */
    film(dt) {
      shot.t += dt;
      const { eye, look: to, fov } = frameOf(shot.shot, shot.at, shot.t);
      const up = lift(...shot.at); // a scene on the bridge is filmed from the bridge
      camera.position.copy(v3(eye[0], eye[1], eye[2] + up));
      camera.lookAt(v3(to[0], to[1], to[2] + up));
      focus.set(to[0], cam.lift + up, -to[1]);
      sun.target.position.copy(focus).setY(0);
      sun.position.set(focus.x + Math.cos(a) * Math.cos(e) * 60, Math.sin(e) * 60, focus.z - Math.sin(a) * Math.cos(e) * 60);
      if (Math.abs(camera.fov - fov) > 1e-3) ((camera.fov = fov), camera.updateProjectionMatrix());
    },
    /** Frame the player and the foes near them; lean in for a super; shake and punch with the blows. */
    aim(dt, s, tween = 1) {
      const p = s.player;
      if (!p) {
        // the title: a slow turn around the terrace, the temple and the cloud sea
        const t = time * 0.05;
        if (street) {
          // walled in: sway across the yard from the open south side
          const [ox, oy] = game.level ? game.level.start : [0, 0];
          const back = game.level ? 9 : arena.bounds[1] / 2 + 6;
          camera.position.set(ox + Math.sin(t * 2) * 3, 6.5, -oy + back);
          camera.lookAt(ox, 2.2, -oy - 1);
          focus.set(ox, cam.lift, -oy);
        } else {
          camera.position.set(Math.cos(t) * 17, 7.5, Math.sin(t) * 17);
          camera.lookAt(0, 1.2, -3);
        }
        renderer.info.reset();
        return;
      }
      const [px, py] = drawnAt(p, tween);
      let cx = px;
      let cy = py;
      let spread = 0;
      const near = s.fighters.filter((f) => f.team !== p.team && f.state !== "ko" && Math.hypot(f.x - p.x, f.y - p.y) < 9);
      if (near.length) {
        const mx = near.reduce((a, f) => a + f.x, 0) / near.length;
        const my = near.reduce((a, f) => a + f.y, 0) / near.length;
        cx = px * 0.6 + mx * 0.4;
        cy = py * 0.6 + my * 0.4;
        spread = Math.max(...near.map((f) => Math.hypot(f.x - p.x, f.y - p.y)));
      }
      let wantD = cam.distance + Math.min(1.8, Math.max(0, spread - 3.6) * 0.45); // bodies stay big on screen
      let wantPitch = THREE.MathUtils.degToRad(cam.pitch);
      if (close && time < close.until) {
        cx = close.f.x;
        cy = close.f.y;
        wantD = close.d;
        wantPitch = THREE.MathUtils.degToRad(34);
      } else close = null;
      const k = cut ? 1 : 1 - Math.exp(-dt * (close ? 7 : 3.2));
      cut = false;
      focus.lerp(stand(cx, cy, cam.lift), k);
      distance += (wantD - distance) * k;
      pitch += (wantPitch - pitch) * k;
      // from the south, looking north at the temple
      camera.position.set(focus.x, focus.y + Math.sin(pitch) * distance, focus.z + Math.cos(pitch) * distance);
      const impact = time < impactUntil;
      if (impact !== impactOn) {
        impactOn = impact;
        renderer.domElement.style.filter = impact ? "invert(1) contrast(1.6) saturate(0)" : "";
      }
      // trauma shake: squared, so small knocks barely move it and big ones rattle
      trauma = Math.max(0, trauma - dt * 1.6);
      const amp = trauma * trauma;
      const shakeX = amp * 0.45 * (Math.sin(time * 61) * 0.6 + Math.sin(time * 97 + 1.3) * 0.4);
      const shakeY = amp * 0.45 * (Math.sin(time * 71 + 2.1) * 0.6 + Math.sin(time * 113) * 0.4);
      camera.position.x += shakeX;
      camera.position.y += shakeY;
      // the blow's knock: a stiff spring, so it snaps out and settles in about a tenth of a second
      kickVel.addScaledVector(kick, -420 * dt).multiplyScalar(Math.exp(-dt * 26));
      kick.addScaledVector(kickVel, dt);
      camera.position.add(kick);
      camera.lookAt(focus.x + shakeX * 0.3 + kick.x * 0.6, focus.y + kick.y * 0.6, focus.z + kick.z * 0.6);
      if (amp > 0) camera.rotateZ(amp * 0.03 * Math.sin(time * 83));
      // the FOV punch springs back
      fovVel += (-fovKick * 160 - fovVel * 18) * dt;
      fovKick += fovVel * dt;
      const fov = CAMERA.fov + fovKick;
      if (Math.abs(camera.fov - fov) > 1e-3) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      sun.target.position.copy(focus).setY(0);
      sun.position.set(focus.x + Math.cos(a) * Math.cos(e) * 60, Math.sin(e) * 60, focus.z - Math.sin(a) * Math.cos(e) * 60);
    },
    /** Before play, under the loading screen: every shader built and every texture on the card, so the first
     * fighter, fireball or blow does not freeze the game while the browser makes them (seconds on Windows, where
     * ANGLE turns each shader into Direct3D). One body of each character and one fireball of each look are shown
     * with everything hidden, then taken away. */
    async warm() {
      const stand = () => {
        const extra = Object.values(chars).map((c) =>
          makeBody(files[c.name], { def: {}, height: c.height, char: c, clip: "idle", t: 0, yaw: 0, onGround: true }, scene));
        for (const b of extra) ghosts.stand(b.group);
        armory.stand();
        const uncrowd = crowd?.stand() ?? (() => {});
        const unstand = vfx.stand();
        const undo = [];
        scene.traverse((o) => {
          if (!o.visible) (undo.push(() => (o.visible = false)), (o.visible = true));
          if (o.isInstancedMesh && o.count === 0) (undo.push(() => (o.count = 0)), (o.count = 1));
          if (o.frustumCulled) (undo.push(() => (o.frustumCulled = true)), (o.frustumCulled = false));
        });
        return () => {
          for (const u of undo) u();
          for (const b of extra) (ghosts.drop(b.group), b.remove());
          uncrowd();
          unstand();
        };
      };
      warming = true;
      const took = await warmUp({ renderer, scene, camera, stand, say, canvas: composer.inputBuffer, draw: () => composer.render(0.016) });
      warming = false;
      return took;
    },
  };
  return view;
}
