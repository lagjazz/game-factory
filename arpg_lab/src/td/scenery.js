// The battlefield: scanned ground with roads and scorch marks, hills, trees, grass, wreckage, the building grid.
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { seeded } from "../core/sim.js";
import { clock, gltf, softLeaves } from "../three/environment.js";
import { commandPost } from "./models.js";
import { weathered } from "./units.js";
import { WATER, buildBridges, buildWater, fbm, lineDistance, noise, shapeLand, smooth } from "./land.js";
import { buildFalls, buildWalls } from "./slab.js";
import { buildRuins, siteHouses } from "./ruins.js";

let DIR = "./assets/env/0/"; // set from env.dir: each level has its own
const SPLAT = 12; // pixels per metre
const LAYERS = 5; // grass, dirt, road, burnt, rock: the order of td_env.py

// sun colour and strength, strength of the sky, haze colour, exposure, where the sun stands (degrees)
export const LIGHT = {
  day: { sun: 0xffe2b8, power: 4.6, sky: 0.62, haze: 0xb9b6a8, near: 62, far: 190, exposure: 1.0, from: 132, up: 38, clouds: 0.34 },
  dusk: { sun: 0xffad70, power: 4.6, sky: 0.55, haze: 0x9c7a68, near: 50, far: 150, exposure: 1.05, from: 160, up: 17, clouds: 0.34 },
  night: { sun: 0xa9bcf0, power: 2.3, sky: 0.6, haze: 0x1c2230, near: 45, far: 140, exposure: 1.3, from: 120, up: 45, clouds: 0.34 },
};
LIGHT.battle = { ...LIGHT.day }; // afternoon to night: mood.js moves the sun

async function layers(file, color) {
  const img = await createImageBitmap(await (await fetch(DIR + file)).blob());
  const size = img.width;
  const c = new OffscreenCanvas(size, size * LAYERS);
  const p = c.getContext("2d", { willReadFrequently: true });
  p.drawImage(img, 0, 0);
  const t = new THREE.DataArrayTexture(new Uint8Array(p.getImageData(0, 0, size, size * LAYERS).data.buffer), size, size, LAYERS);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// red = bare earth, green = road, blue = wheel ruts
function paintSplat(box, roads, water) {
  const [x0, y0, x1, y1] = box;
  const c = document.createElement("canvas");
  c.width = Math.round((x1 - x0) * SPLAT);
  c.height = Math.round((y1 - y0) * SPLAT);
  const p = c.getContext("2d");
  const n = noise(5);
  const img = p.createImageData(c.width / 4, c.height / 4);
  for (let j = 0; j < img.height; j++)
    for (let i = 0; i < img.width; i++) {
      const [x, y] = [x0 + (i * 4) / SPLAT, y1 - (j * 4) / SPLAT];
      const near = Math.max(smooth(7, 2, lineDistance(roads, x, y)), smooth(6.5, 2.5, water(x, y)) * 1.6);
      const v = smooth(0.55, 0.78, fbm(n, x * 0.11, y * 0.11) + near * 0.12); // mostly grass, bare earth in patches
      img.data.set([v * 255, 0, 0, 255], (j * img.width + i) * 4);
    }
  const small = document.createElement("canvas");
  small.width = img.width;
  small.height = img.height;
  small.getContext("2d").putImageData(img, 0, 0);
  p.drawImage(small, 0, 0, c.width, c.height);
  p.globalCompositeOperation = "lighter";
  p.setTransform(SPLAT, 0, 0, -SPLAT, -x0 * SPLAT, y1 * SPLAT);
  p.lineJoin = "round";
  const line = (pts, w, style, blur) => {
    p.filter = blur ? `blur(${blur * SPLAT}px)` : "none";
    p.lineWidth = w;
    p.strokeStyle = style;
    p.beginPath();
    pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    p.stroke();
  };
  // wheel ruts first, on a canvas of their own, because the middle has to be taken out again
  const ruts = document.createElement("canvas");
  ruts.width = c.width;
  ruts.height = c.height;
  const r = ruts.getContext("2d");
  r.setTransform(SPLAT, 0, 0, -SPLAT, -x0 * SPLAT, y1 * SPLAT);
  r.lineJoin = "round";
  for (const pts of roads) {
    for (const [w, style, op] of [[2.75, "rgb(0,0,255)", "source-over"], [1.75, "#000", "destination-out"]]) {
      r.globalCompositeOperation = op;
      r.lineWidth = w;
      r.strokeStyle = style;
      r.beginPath();
      pts.forEach(([x, y], i) => (i ? r.lineTo(x, y) : r.moveTo(x, y)));
      r.stroke();
    }
    line(pts, 3.7, "rgb(0,255,0)", 0.35);
  }
  p.setTransform(1, 0, 0, 1, 0, 0);
  p.filter = `blur(${0.12 * SPLAT}px)`;
  p.drawImage(ruts, 0, 0);
  p.filter = "none";
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

const FIELD = { green: 1, dirt: 0.62, road: [0.74, 0.71, 0.68], nature: 1 }; // env.paint of the first theme, for older env.json
const FROST = new THREE.Color(0xd9e4f1); // what paint.frost dustes plants, rocks and junk with (a snowfield)

function groundMaterial(textures, metres, splat, burn, box, look, paint = FIELD) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const u = {
    tColour: { value: textures[0] }, tDetail: { value: textures[1] }, tSplat: { value: splat }, tBurn: { value: burn }, uTime: clock,
    uBox: { value: new THREE.Vector4(box[0], box[1], box[2] - box[0], box[3] - box[1]) }, uMetres: { value: new THREE.Vector4(...metres) }, uRock: { value: metres[4] ?? 4.5 }, uClouds: { value: look.clouds },
    uGreen: { value: paint.green }, uDirt: { value: paint.dirt }, uRoadTint: { value: new THREE.Vector3(...paint.road) },
    uRockTint: { value: new THREE.Vector3(...(paint.rock ?? [0.85, 0.85, 0.85])) }, // steep faces: a snow cliff is paler and colder than rock
  };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec3 vWN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vW; varying vec3 vWN;
        uniform highp sampler2DArray tColour, tDetail; uniform sampler2D tSplat, tBurn; uniform vec4 uBox, uMetres; uniform float uTime, uClouds, uRock, uGreen, uDirt; uniform vec3 uRoadTint, uRockTint;
        float gfRough; vec3 gfNormal;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        // two sizes of the same scan, so the tiles do not show from above
        void layer(vec2 p, float n, float m, out vec3 c, out vec3 d) {
          vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
          float k = smoothstep(0.35, 0.65, vn(p * 0.23 + n * 11.0));
          c = mix(texture(tColour, vec3(p / m, n)).rgb, texture(tColour, vec3(q / (m * 1.63), n)).rgb, k);
          d = mix(texture(tDetail, vec3(p / m, n)).rgb, texture(tDetail, vec3(q / (m * 1.63), n)).rgb, k);
        }`)
      .replace("#include <map_fragment>", `
        vec2 gp = vec2(vW.x, -vW.z);
        vec2 suv = (gp - uBox.xy) / uBox.zw;
        vec3 sp = texture2D(tSplat, suv).rgb;
        float burnt = texture2D(tBurn, suv).r;
        float rough1 = vn(gp * 1.7) * 0.6 + vn(gp * 5.3) * 0.4;
        vec3 c0, d0, c1, d1, c2, d2, c3, d3;
        layer(gp, 0.0, uMetres.x, c0, d0); layer(gp, 1.0, uMetres.y, c1, d1); layer(gp, 2.0, uMetres.z, c2, d2); layer(gp, 3.0, uMetres.w, c3, d3);
        c0 = mix(c0, mix(vec3(dot(c0, vec3(0.3, 0.6, 0.1))), c0, 0.55) * mix(vec3(1.25, 1.85, 0.95), vec3(1.9, 1.9, 1.0), vn(gp * 0.16 + 9.0)), uGreen); // grass, if the first layer is grass
        c1 = mix(vec3(dot(c1, vec3(0.33))), c1, 0.75) * uDirt;
        float l0 = dot(c0, vec3(0.33)), l1 = dot(c1, vec3(0.33));
        float wDirt = smoothstep(0.2, 0.85, sp.r + (l1 - l0) * 0.5 + (rough1 - 0.5) * 0.5);
        float wRoad = smoothstep(0.35, 0.6, sp.g + (rough1 - 0.5) * 0.45 + (vn(gp * 0.33 + 4.0) - 0.5) * 0.5); // ragged edges, grass creeping in
        float wBurn = smoothstep(0.15, 0.75, burnt + (rough1 - 0.5) * 0.35 * step(0.02, burnt));
        vec3 gc = mix(c0, c1, wDirt); vec3 gd = mix(d0, d1, wDirt);
        gc = mix(gc, c2 * uRoadTint, wRoad); // a little darker than the bare scan
        gd = mix(gd, d2, wRoad);
        float rut = sp.b * wRoad * (0.55 + 0.45 * vn(gp * 3.1));
        gc *= 1.0 - 0.25 * rut;
        gc = mix(gc, c3 * 0.42, wBurn * 0.92); gd = mix(gd, d3, wBurn);
        // large patches of darker and paler ground, and the shadows of clouds
        gc *= 0.9 + 0.18 * vn(gp * 0.075 + 3.0);
        float cloud = vn(gp * 0.022 + vec2(uTime * 0.02, uTime * 0.008)) * 0.65 + vn(gp * 0.055 + vec2(uTime * 0.03, 0.0)) * 0.35;
        gc *= 1.0 - uClouds * smoothstep(0.45, 0.75, cloud);
        // rock on every steep face, mapped from the side so it is not stretched down the cliff
        float steep = smoothstep(0.42, 0.62, 1.0 - vWN.y + (vn(gp * 0.9) - 0.5) * 0.25);
        vec2 rp = abs(vWN.x) > abs(vWN.z) ? vec2(-vW.z, vW.y) : vec2(vW.x, vW.y);
        vec3 c4 = texture(tColour, vec3(rp / uRock, 4.0)).rgb; vec3 d4 = texture(tDetail, vec3(rp / uRock, 4.0)).rgb;
        gc = mix(gc, c4 * uRockTint, steep); gd = mix(gd, d4, steep);
        diffuseColor.rgb = gc;
        gfRough = mix(gd.b, 0.65, rut * 0.5);
        vec2 gn = (gd.rg * 2.0 - 1.0) * 0.8;
        gfNormal = normalize(vWN + vec3(gn.x, 0.0, -gn.y));`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(clamp(gfRough, 0.0, 1.0), 1.0, 0.75);")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(gfNormal, 0.0)).xyz);");
  };
  return mat;
}

// weather: CPU-wrapped particles over the whole diorama; the theme recipe decides what falls — snow from the sky, dust on the wind
const SNOW = { count: 1600, color: 0xffffff, size: 0.13, opacity: 0.9, vy: [0.7, 2.2], wind: 0, wobble: 0.5, ceiling: 13 };
const DUST = { count: 900, color: 0xd9bd93, size: 0.1, opacity: 0.5, vy: [-0.04, 0.12], wind: 2.2, wobble: 0.3, ceiling: 3.2 };
function buildWeather(box, groundAt, mobile, strength, cfg) {
  const n = Math.round(cfg.count * strength * (mobile ? 0.35 : 1));
  const pos = new Float32Array(n * 3), vy = new Float32Array(n), vx = new Float32Array(n), ph = new Float32Array(n);
  const [x0, y0, x1, y1] = [box[0] - 5, box[1] - 5, box[2] + 5, box[3] + 5];
  const rnd = seeded(77);
  const falling = cfg.wind === 0;
  for (let i = 0; i < n; i++) {
    pos[i * 3] = x0 + rnd() * (x1 - x0);
    pos[i * 3 + 2] = -(y0 + rnd() * (y1 - y0));
    pos[i * 3 + 1] = falling ? 0.5 + rnd() * 13 : groundAt(pos[i * 3], -pos[i * 3 + 2]) + 0.2 + rnd() * cfg.ceiling;
    vy[i] = cfg.vy[0] + rnd() * (cfg.vy[1] - cfg.vy[0]);
    vx[i] = cfg.wind ? cfg.wind * (0.7 + rnd() * 0.6) : 0; // dust rides the wind sideways at its own speed
    ph[i] = rnd() * 6.283;
  }
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const pen = c.getContext("2d");
  const g = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, `rgba(255,255,255,1)`);
  g.addColorStop(0.45, "rgba(255,255,255,0.5)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  pen.fillStyle = g;
  pen.fillRect(0, 0, 32, 32);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), color: cfg.color, size: cfg.size, transparent: true, depthWrite: false, opacity: cfg.opacity, sizeAttenuation: true }));
  points.frustumCulled = false;
  let t = 0;
  return {
    points,
    update(dt) {
      t += dt;
      for (let i = 0; i < n; i++) {
        pos[i * 3 + 1] -= vy[i] * dt;
        pos[i * 3] += (vx[i] + Math.sin(t * (falling ? 0.6 : 0.9) + ph[i]) * cfg.wobble) * dt;
        const gy = groundAt(pos[i * 3], -pos[i * 3 + 2]) + 0.05;
        if (falling ? pos[i * 3 + 1] < gy : pos[i * 3] > x1) {
          pos[i * 3] = x0 + rnd() * (x1 - x0) * (falling ? 1 : 0.1); // snow re-falls from the clouds; dust wraps to the windward edge
          pos[i * 3 + 2] = -(y0 + rnd() * (y1 - y0));
          pos[i * 3 + 1] = falling ? gy + cfg.ceiling : gy + 0.15 + rnd() * cfg.ceiling;
        } else if (!falling) {
          pos[i * 3 + 1] = Math.max(pos[i * 3 + 1], gy + 0.1); // dust hugs the sand, never sinks into it
        }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

async function skyLight(scene, renderer, file, look) {
  const hdr = await new HDRLoader().loadAsync(DIR + file);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(hdr).texture;
  scene.environmentIntensity = look.sky;
  hdr.dispose();
}

// props: false leaves out the cars and junk along the roads (a shooter places its own, solid cover)
export async function buildScenery(scene, renderer, sim, env, mobile, { props = true } = {}) {
  DIR = env.dir ?? DIR;
  const { map } = sim.game;
  const paint = env.paint ?? FIELD;
  const look = paint.air ? { ...LIGHT[env.lighting], ...paint.air } : LIGHT[env.lighting]; // a theme may pale and cool the air (snow) without touching the lighting table
  const [x0, y0, x1, y1] = map.size;
  const n = noise(9);
  const land = shapeLand(map, n);
  const box = land.slab;
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const { height, roads, outside, water } = land;
  const snow = paint.snowfall > 0 ? buildWeather(box, land.groundAt, mobile, paint.snowfall, SNOW) : null;
  if (snow) scene.add(snow.points);
  const dust = paint.dust > 0 ? buildWeather(box, land.groundAt, mobile, paint.dust, DUST) : null; // a desert recipe drifts sand across the diorama
  if (dust) scene.add(dust.points);

  await skyLight(scene, renderer, env.sky, look);
  const textures = await Promise.all([layers(env.ground.colour, true), layers(env.ground.detail, false)]);

  // scorch marks, painted while the game runs
  const scorch = document.createElement("canvas");
  scorch.width = Math.round(w * 8);
  scorch.height = Math.round(h * 8);
  const pen = scorch.getContext("2d");
  const wipe = () => ((pen.fillStyle = "#000"), pen.fillRect(0, 0, scorch.width, scorch.height));
  wipe();
  const burn = new THREE.CanvasTexture(scorch);

  const geo = new THREE.PlaneGeometry(w, h, Math.round(w * 2), Math.round(h * 2)).rotateX(-Math.PI / 2); // fine enough for the cliffs
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i) + mid[0], -pos.getZ(i) + mid[1]));
  geo.computeVertexNormals();
  const floor = new THREE.Mesh(geo, groundMaterial(textures, env.ground.metres, paintSplat(box, roads, water), burn, box, look, env.paint));
  floor.position.set(mid[0], 0, -mid[1]);
  floor.receiveShadow = true;
  scene.add(floor);
  const isCoast = map.theme === "coast";
  const river = buildWater(scene, land.river, { slab: box, height, isCoast });
  const walls = isCoast ? null : buildWalls(scene, box, height);
  const falls = isCoast ? { update() {} } : buildFalls(scene, land.river, box, WATER);
  buildBridges(scene, land.bridges);

  // two roads may end at the same post
  for (const end of new Map(sim.ends.map((e) => [`${e.x},${e.y}`, e])).values()) {
    const post = new THREE.Mesh(commandPost(), weathered(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
    post.position.set(end.x, height(end.x, end.y), -end.y);
    post.rotation.y = end.yaw;
    post.castShadow = post.receiveShadow = true;
    scene.add(post);
  }

  // ---- plants and junk ----
  const rnd = seeded(21);
  const UP = new THREE.Vector3(0, 1, 0);
  const m4 = new THREE.Matrix4();
  const cells = new Map(); // "x,y" of a cell -> what grows there, so that building clears it
  const key = (x, y) => sim.cellAt(x, y).join();
  const spots = (count, ok, near = box) => {
    const out = [];
    for (let i = 0; i < count * 14 && out.length < count; i++) {
      const [x, y] = [near[0] + rnd() * (near[2] - near[0]), near[1] + rnd() * (near[3] - near[1])];
      if (ok(x, y)) out.push([x, y, rnd() * 6.28, 0.8 + rnd() * 0.5]);
    }
    return out;
  };
  const gone = new THREE.Matrix4().makeScale(0, 0, 0);
  async function plant(models, rows, { leaves = false, grass = false, shadow = true, size = null, scale = 1 } = {}) {
    if (!models?.length) return;
    const loaded = await Promise.all(models.map((m) => gltf.loadAsync(DIR + m.glb)));
    loaded.forEach(({ scene: root }, k) => {
      const mine = rows.filter((_, i) => i % models.length === k);
      const fit = (size ? size / Math.max(models[k].height, models[k].radius * 2) : 1) * scale;
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (!o.isMesh) return;
        const mat = o.material;
        if (mat.alphaTest > 0 || mat.transparent) {
          Object.assign(mat, { alphaTest: grass ? 0.4 : 0.28, transparent: false, side: THREE.DoubleSide }); // fuller crowns
          if (leaves) softLeaves(o.geometry, mat, grass);
          mat.color.multiplyScalar(grass ? 1.5 : 1.15);
        }
        if ((paint.frost ?? 0) > 0 && !grass) mat.color.lerp(FROST, paint.frost); // plants, rocks and junk come dusted with snow
        const mesh = new THREE.InstancedMesh(o.geometry, mat, mine.length);
        mine.forEach(([x, y, yaw, s], i) => {
          m4.compose(new THREE.Vector3(x, height(x, y) - 0.04, -y), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3().setScalar(s * fit));
          mesh.setMatrixAt(i, m4.multiply(o.matrixWorld));
          const c = key(x, y);
          if (!cells.has(c)) cells.set(c, []);
          cells.get(c).push([mesh, i, mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)]);
        });
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        scene.add(mesh);
      });
    });
  }
  const road = (x, y) => lineDistance(roads, x, y);
  const post = sim.roads.map((r) => r.at(r.length));
  const clearOfPost = (x, y) => post.every((p) => Math.hypot(x - p.x, y - p.y) > 5.5);
  const less = mobile ? 0.35 : 1;
  const wilds = less * (env.paint ?? FIELD).nature; // a town has few trees and little grass
  const dry = (x, y, m = 0.8) => water(x, y) > 2 + m; // river half width + a margin
  const onSlab = (x, y, m = 2.5) => x > box[0] + m && x < box[2] - m && y > box[1] + m && y < box[3] - m;
  const wild = (x, y) => outside(x, y) > 2.5 && road(x, y) > 4.5 && dry(x, y, 1.5) && onSlab(x, y);
  const wood = (x, y) => wild(x, y) && fbm(n, x * 0.07 + 40, y * 0.07) > 0.5 && y > y0; // trees grow in clumps, not sprinkled
  const grove = (x, y) => (map.woods ?? []).some(([wx, wy, r]) => Math.hypot(x - wx, y - wy) < r - 0.6) && road(x, y) > 3 && dry(x, y);
  // a second crown, turned and a little apart, so the leaves close up
  const thick = (list) => list.flatMap(([x, y, yaw, k]) => [[x, y, yaw, k], [x + Math.cos(yaw) * 0.9, y + Math.sin(yaw) * 0.9, yaw + 2.2, k * 0.85]]);
  const groveSpots = (map.woods ?? []).flatMap(([wx, wy, r]) => spots(Math.round(r * r * 0.75 + 2), grove, [wx - r, wy - r, wx + r, wy + r]));
  const reeds = (x, y) => water(x, y) > 2.2 && water(x, y) < 3.6 && road(x, y) > 3.5;
  await Promise.all([
    plant(env.models.tree, thick(spots(Math.round(55 * wilds), wood)), { leaves: true, size: 6.5 }),
    plant(env.models.big, thick([...groveSpots, ...spots(Math.round(60 * wilds), (x, y) => wood(x, y) && outside(x, y) > 3 && outside(x, y) < 18)]), { leaves: true, size: 7.5 }),
    plant(env.models.shrub, spots(Math.round(50 * wilds), grove), { leaves: true, size: 2.2 }),
    plant(env.models.shrub, spots(Math.round(40 * wilds), reeds), { leaves: true, size: 1.4 }),
    plant(env.models.grass, spots(Math.round(500 * wilds), reeds), { leaves: true, grass: true, shadow: false, size: 1.1 }),
    plant(env.models.dead, spots(9, (x, y) => wild(x, y) && outside(x, y) < 9)),
    plant(env.models.shrub, spots(Math.round(110 * wilds), (x, y) => wild(x, y) || (outside(x, y) === 0 && dry(x, y) && road(x, y) > 3.4 && rnd() < 0.15 && clearOfPost(x, y))), { leaves: true, size: 1.7 }),
    plant(env.models.rock, spots(Math.round(60 * wilds), (x, y) => wild(x, y) || (dry(x, y, 0) && water(x, y) < 3.4) || (road(x, y) > 2.6 && road(x, y) < 2.95 && rnd() < 0.2)), { size: 1.1 }),
    plant(env.models.grass, spots(Math.round(1800 * wilds), (x, y) => road(x, y) > 2.5 && dry(x, y, 0.5) && outside(x, y) < 16 && fbm(n, x * 0.12, y * 0.12 + 20) > 0.4 && clearOfPost(x, y)), { leaves: true, grass: true, shadow: false, size: 0.75 }),
    props && plant(env.models.car, spots(Math.round(10 * less), (x, y) => clearOfPost(x, y) && dry(x, y) && road(x, y) > 2.7 && road(x, y) < 3.4 && outside(x, y) < 6), { scale: 0.75 }),
    props && plant(env.models.junk, spots(Math.round(34 * less / (env.paint ?? FIELD).nature ** 0.5), (x, y) => clearOfPost(x, y) && dry(x, y) && ((road(x, y) > 2.45 && road(x, y) < 2.9 && outside(x, y) === 0) || (outside(x, y) > 1 && outside(x, y) < 4 && road(x, y) > 4 && rnd() < 0.3))), { scale: 0.7 }),
  ]);

  // ---- a town's bombed houses ----
  const sites = env.ruins ? siteHouses({ houses: env.ruins.houses, circles: map.ruins ?? [], field: map.size, box, road, water, outside, level: height, rnd, most: mobile ? 8 : 20 }) : [];
  const fires = await buildRuins(scene, gltf, DIR + (env.ruins?.glb ?? ""), sites);

  const set = (c, show) => {
    for (const [mesh, i, was] of cells.get(c) ?? []) {
      if (show) mesh.instanceMatrix.array.set(was, i * 16);
      else mesh.setMatrixAt(i, gone);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  // ---- building grid, shown only while placing ----
  const cell = map.cell;
  const quads = new THREE.InstancedMesh(new THREE.PlaneGeometry(cell * 0.94, cell * 0.94).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fe08a, transparent: true, opacity: 0.16, depthWrite: false }), Math.ceil(((x1 - x0) * (y1 - y0)) / cell ** 2));
  quads.frustumCulled = false;
  quads.visible = false;
  scene.add(quads);
  return {
    look, height, groundAt: land.groundAt, floor, walls, slab: box, bridges: land.bridges, roads, outside, fires,
    clearCell: (x, y) => set(key(x, y), false),
    growCell: (x, y) => set(key(x, y), true),
    growAll() {
      for (const c of cells.keys()) set(c, true);
      wipe();
      burn.needsUpdate = true;
    },
    scorch(x, y, r) {
      const [px, py, pr] = [(x - box[0]) * 8, (box[3] - y) * 8, r * 8];
      const g = pen.createRadialGradient(px, py, 0, px, py, pr);
      g.addColorStop(0, "rgba(255,255,255,0.55)");
      g.addColorStop(0.5, "rgba(255,255,255,0.28)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      pen.fillStyle = g;
      pen.fillRect(px - pr, py - pr, pr * 2, pr * 2);
      burn.needsUpdate = true;
    },
    update(dt) {
      clock.value += dt;
      river.update(dt);
      falls.update(dt);
      snow?.update(dt);
      dust?.update(dt);
    },
    grid(now, show) {
      quads.visible = show;
      if (!show) return;
      let k = 0;
      for (let x = x0 + cell / 2; x < x1; x += cell)
        for (let y = y0 + cell / 2; y < y1; y += cell) {
          const [cx, cy] = now.cellAt(x, y);
          if (!now.whyNot(cx, cy)) quads.setMatrixAt(k++, m4.makeTranslation(cx, height(cx, cy) + 0.06, -cy));
        }
      quads.count = k;
      quads.instanceMatrix.needsUpdate = true;
    },
  };
}
