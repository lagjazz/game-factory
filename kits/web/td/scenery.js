// The battlefield: scanned ground with roads and scorch marks, hills, trees, grass, wreckage, the building grid.
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { seeded } from "../core/sim.js";
import { clock, gltf, softLeaves } from "../three/environment.js";
import { commandPost } from "./models.js";
import { weathered } from "./units.js";

const DIR = "./assets/env/";
const MARGIN = 34;
const SPLAT = 12; // pixels per metre
const LAYERS = 4;

// sun colour and strength, strength of the sky, haze colour, exposure, where the sun stands (degrees)
export const LIGHT = {
  day: { sun: 0xffe2b8, power: 4.6, sky: 0.62, haze: 0xb9b6a8, near: 62, far: 190, exposure: 1.0, from: 132, up: 38, clouds: 0.2 },
  dusk: { sun: 0xffad70, power: 4.6, sky: 0.55, haze: 0x9c7a68, near: 50, far: 150, exposure: 1.05, from: 160, up: 17, clouds: 0.2 },
  night: { sun: 0xa9bcf0, power: 2.3, sky: 0.6, haze: 0x1c2230, near: 45, far: 140, exposure: 1.3, from: 120, up: 45, clouds: 0.2 },
};

// smooth value noise, 0..1
function noise(seed) {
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
const fbm = (n, x, y) => n(x, y) * 0.55 + n(x * 2.1 + 7, y * 2.1) * 0.3 + n(x * 4.3, y * 4.3 + 3) * 0.15;
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// the roads go on past the edge of the field, out of sight
function roadsOf(map) {
  return Object.values(map.roads).map((pts) => {
    const [[ax, ay], [bx, by]] = pts;
    const k = (MARGIN + 10) / Math.hypot(ax - bx, ay - by);
    return [[ax + (ax - bx) * k, ay + (ay - by) * k], ...pts];
  });
}
function lineDistance(roads, x, y) {
  let best = Infinity;
  for (const pts of roads)
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [dx, dy] = [pts[i + 1][0] - ax, pts[i + 1][1] - ay];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
  return best;
}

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
function paintSplat(box, roads) {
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
      const near = smooth(7, 2, lineDistance(roads, x, y));
      const v = smooth(0.42, 0.7, fbm(n, x * 0.11, y * 0.11) + near * 0.25);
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

function groundMaterial(textures, metres, splat, burn, box, look) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const u = {
    tColour: { value: textures[0] }, tDetail: { value: textures[1] }, tSplat: { value: splat }, tBurn: { value: burn }, uTime: clock,
    uBox: { value: new THREE.Vector4(box[0], box[1], box[2] - box[0], box[3] - box[1]) }, uMetres: { value: new THREE.Vector4(...metres) }, uClouds: { value: look.clouds },
  };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec3 vWN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vW; varying vec3 vWN;
        uniform highp sampler2DArray tColour, tDetail; uniform sampler2D tSplat, tBurn; uniform vec4 uBox, uMetres; uniform float uTime, uClouds;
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
        c0 = mix(vec3(dot(c0, vec3(0.3, 0.6, 0.1))), c0, 0.55) * mix(vec3(1.5, 1.75, 1.0), vec3(2.1, 1.85, 1.15), vn(gp * 0.16 + 9.0)); c1 = mix(vec3(dot(c1, vec3(0.33))), c1, 0.75) * 0.62;
        float l0 = dot(c0, vec3(0.33)), l1 = dot(c1, vec3(0.33));
        float wDirt = smoothstep(0.2, 0.85, sp.r + (l1 - l0) * 0.5 + (rough1 - 0.5) * 0.5);
        float wRoad = smoothstep(0.35, 0.6, sp.g + (rough1 - 0.5) * 0.45);
        float wBurn = smoothstep(0.15, 0.75, burnt + (rough1 - 0.5) * 0.35 * step(0.02, burnt));
        vec3 gc = mix(c0, c1, wDirt); vec3 gd = mix(d0, d1, wDirt);
        gc = mix(gc, mix(vec3(dot(c2, vec3(0.33))), c2, 0.8) * 1.05, wRoad); gd = mix(gd, d2, wRoad);
        float rut = sp.b * wRoad * (0.55 + 0.45 * vn(gp * 3.1));
        gc *= 1.0 - 0.42 * rut;
        gc = mix(gc, c3 * 0.42, wBurn * 0.92); gd = mix(gd, d3, wBurn);
        // large patches of darker and paler ground, and the shadows of clouds
        gc *= 0.9 + 0.18 * vn(gp * 0.075 + 3.0);
        float cloud = vn(gp * 0.022 + vec2(uTime * 0.02, uTime * 0.008)) * 0.65 + vn(gp * 0.055 + vec2(uTime * 0.03, 0.0)) * 0.35;
        gc *= 1.0 - uClouds * smoothstep(0.45, 0.75, cloud);
        diffuseColor.rgb = gc;
        gfRough = mix(gd.b, 0.65, rut * 0.5);
        vec2 gn = (gd.rg * 2.0 - 1.0) * 0.8;
        gfNormal = normalize(vWN + vec3(gn.x, 0.0, -gn.y));`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(clamp(gfRough, 0.0, 1.0), 1.0, 0.75);")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(gfNormal, 0.0)).xyz);");
  };
  return mat;
}

async function skyLight(scene, renderer, file, look) {
  const hdr = await new HDRLoader().loadAsync(DIR + file);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(hdr).texture;
  scene.environmentIntensity = look.sky;
  hdr.dispose();
}

export async function buildScenery(scene, renderer, sim, env, mobile) {
  const { map } = sim.game;
  const look = LIGHT[env.lighting];
  const [x0, y0, x1, y1] = map.size;
  const box = [x0 - MARGIN, y0 - MARGIN, x1 + MARGIN, y1 + MARGIN];
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  const mid = [(x0 + x1) / 2, (y0 + y1) / 2];
  const roads = roadsOf(map);
  const n = noise(9);
  const outside = (x, y) => Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(y0 - y, y - y1, 0));
  const height = (x, y) => {
    const out = smooth(2.5, 22, outside(x, y)) * smooth(3.5, 12, lineDistance(roads, x, y));
    const toCamera = y < y0 ? 0.2 : 1; // nothing may rise between the camera and the field
    return out * toCamera * (1 + fbm(n, x * 0.06, y * 0.06) * 9) - out * 1.5;
  };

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

  const geo = new THREE.PlaneGeometry(w, h, Math.round(w), Math.round(h)).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i) + mid[0], -pos.getZ(i) + mid[1]));
  geo.computeVertexNormals();
  const floor = new THREE.Mesh(geo, groundMaterial(textures, env.ground.metres, paintSplat(box, roads), burn, box, look));
  floor.position.set(mid[0], 0, -mid[1]);
  floor.receiveShadow = true;
  scene.add(floor);

  // two roads may end at the same post
  for (const end of new Map(sim.ends.map((e) => [`${e.x},${e.y}`, e])).values()) {
    const post = new THREE.Mesh(commandPost(), weathered(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
    post.position.set(end.x, 0, -end.y);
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
  async function plant(models, rows, { leaves = false, grass = false, shadow = true, size = null } = {}) {
    if (!models?.length) return;
    const loaded = await Promise.all(models.map((m) => gltf.loadAsync(DIR + m.glb)));
    loaded.forEach(({ scene: root }, k) => {
      const mine = rows.filter((_, i) => i % models.length === k);
      const fit = size ? size / Math.max(models[k].height, models[k].radius * 2) : 1;
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (!o.isMesh) return;
        const mat = o.material;
        if (mat.alphaTest > 0 || mat.transparent) {
          Object.assign(mat, { alphaTest: 0.4, transparent: false, side: THREE.DoubleSide });
          if (leaves) softLeaves(o.geometry, mat, grass);
          mat.color.multiplyScalar(grass ? 1.5 : 1.15);
        }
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
  const wild = (x, y) => outside(x, y) > 2.5 && road(x, y) > 4.5;
  const wood = (x, y) => wild(x, y) && fbm(n, x * 0.08 + 40, y * 0.08) > 0.47 && y > y0;
  await Promise.all([
    plant(env.models.tree, spots(Math.round(60 * less), wood), { leaves: true, size: 8 }),
    plant(env.models.dead, spots(9, (x, y) => wild(x, y) && outside(x, y) < 9)),
    plant(env.models.shrub, spots(Math.round(110 * less), (x, y) => wild(x, y) || (outside(x, y) === 0 && road(x, y) > 3.4 && rnd() < 0.15 && clearOfPost(x, y))), { leaves: true, size: 1.7 }),
    plant(env.models.rock, spots(Math.round(60 * less), (x, y) => wild(x, y) || (road(x, y) > 2.6 && road(x, y) < 2.95 && rnd() < 0.2)), { size: 1.1 }),
    plant(env.models.grass, spots(Math.round(1800 * less), (x, y) => road(x, y) > 2.5 && outside(x, y) < 16 && fbm(n, x * 0.12, y * 0.12 + 20) > 0.4 && clearOfPost(x, y)), { leaves: true, grass: true, shadow: false, size: 0.75 }),
    plant(env.models.junk, spots(Math.round(34 * less), (x, y) => clearOfPost(x, y) && ((road(x, y) > 2.45 && road(x, y) < 2.9 && outside(x, y) === 0) || (outside(x, y) > 1 && outside(x, y) < 4 && road(x, y) > 4 && rnd() < 0.3)))),
  ]);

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
    look, height,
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
    },
    grid(now, show) {
      quads.visible = show;
      if (!show) return;
      let k = 0;
      for (let x = x0 + cell / 2; x < x1; x += cell)
        for (let y = y0 + cell / 2; y < y1; y += cell) {
          const [cx, cy] = now.cellAt(x, y);
          if (!now.whyNot(cx, cy)) quads.setMatrixAt(k++, m4.makeTranslation(cx, 0.06, -cy));
        }
      quads.count = k;
      quads.instanceMatrix.needsUpdate = true;
    },
  };
}
