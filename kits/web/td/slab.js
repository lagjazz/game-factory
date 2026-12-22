// The cut sides of the floating slab: layers of soil and rock, and the river falling off the edge.
import * as THREE from "three";
import { clock } from "../three/environment.js";
import { BOTTOM, fbm, noise } from "./land.js";
import { RIVER_HALF } from "./sim.js";

const STEP = 0.5; // metres between posts of the wall
const TOP = 10; // the highest ground the strata picture reaches

// bands of earth, top to bottom, drawn with a wobble; u runs along the edge, v from TOP (0) down to BOTTOM (1)
function strataTexture() {
  const [W, H] = [1024, 512];
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const p = c.getContext("2d");
  const n = noise(31);
  const bands = [
    [0.0, "#3b2c1e"], [0.34, "#2e2218"], [0.4, "#6e4c2c"], [0.47, "#8a6a44"], [0.5, "#5a3e28"], [0.55, "#b89a6a"], [0.58, "#7a5e44"],
    [0.64, "#6a6660"], [0.7, "#8a847a"], [0.73, "#4a4642"], [0.8, "#6e685e"], [0.86, "#3a3532"], [0.92, "#26221f"], [1.0, "#121010"],
  ];
  const img = p.createImageData(W, H);
  const col = bands.map(([, h]) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  for (let x = 0; x < W; x++) {
    const wob = (fbm(n, x / 90, 3) - 0.5) * 0.08 + (fbm(n, x / 25, 9) - 0.5) * 0.02;
    for (let y = 0; y < H; y++) {
      const v = Math.min(1, Math.max(0, y / H + wob));
      let k = bands.findIndex(([at]) => at > v);
      if (k < 1) k = k === 0 ? 1 : bands.length - 1;
      const f = (v - bands[k - 1][0]) / (bands[k][0] - bands[k - 1][0]);
      const grain = 0.82 + 0.3 * fbm(n, x / 6, y / 3) + (Math.random() - 0.5) * 0.08;
      const crack = fbm(n, x / 14 + 40, y / 60) > 0.72 ? 0.7 : 1;
      const soft = Math.max(0, (f - 0.85) / 0.15); // hard bands, a short blur where one meets the next
      const rgb = col[k - 1].map((a, i) => (a + (col[k][i] - a) * soft) * grain * crack);
      img.data.set([...rgb, 255], (y * W + x) * 4);
    }
  }
  p.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false; // v = 0 is the top of the picture
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// the four walls under the edge of the ground, from the ground down to the bottom
export function buildWalls(scene, slab, height) {
  const [x0, y0, x1, y1] = slab;
  const ring = [];
  const side = (ax, ay, bx, by) => {
    const len = Math.hypot(bx - ax, by - ay);
    for (let d = 0; d < len; d += STEP) ring.push([ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len]);
  };
  side(x0, y0, x1, y0);
  side(x1, y0, x1, y1);
  side(x1, y1, x0, y1);
  side(x0, y1, x0, y0);
  ring.push(ring[0]);
  const pos = [];
  const uv = [];
  const index = [];
  let run = 0;
  ring.forEach(([x, y], i) => {
    if (i) run += Math.hypot(x - ring[i - 1][0], y - ring[i - 1][1]);
    const top = height(x, y);
    pos.push(x, top, -y, x, BOTTOM - (fbm(noise(4), x * 0.3, y * 0.3) * 1.5), -y);
    uv.push(run / 16, (TOP - top) / (TOP - BOTTOM), run / 16, 1);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const walls = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: strataTexture(), roughness: 0.95, side: THREE.DoubleSide }));
  walls.castShadow = walls.receiveShadow = true;
  const under = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b0a0a }));
  under.position.set((x0 + x1) / 2, BOTTOM - 1.4, -(y0 + y1) / 2);
  scene.add(walls, under);
  return walls;
}

// where the river runs off the slab it falls down the wall
export function buildFalls(scene, river, slab, water) {
  if (!river) return { update() {} };
  const [x0, y0, x1, y1] = slab;
  const tex = (() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 256;
    const p = c.getContext("2d");
    p.fillStyle = "rgba(70,150,125,0.35)";
    p.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 90; i++) {
      p.fillStyle = `rgba(225,245,240,${0.15 + Math.random() * 0.5})`;
      p.fillRect(Math.random() * 64, Math.random() * 256, 1 + Math.random() * 2, 30 + Math.random() * 90);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  })();
  const mats = [];
  const edge = (x, y) => Math.min(x - x0, x1 - x, y - y0, y1 - y) < 0.05;
  for (const end of [river[0], river.at(-1)]) {
    if (!edge(...end)) continue;
    const [x, y] = end;
    const out = x - x0 < 0.05 ? [-1, 0] : x1 - x < 0.05 ? [1, 0] : y - y0 < 0.05 ? [0, -1] : [0, 1];
    const width = (RIVER_HALF + 0.4) * 2;
    const mat = new THREE.MeshBasicMaterial({ map: tex.clone(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.8 });
    mat.map.repeat.set(width / 3, 2);
    mats.push(mat);
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(width, water - BOTTOM + 3), mat);
    fall.position.set(x + out[0] * 0.15, (water + BOTTOM - 3) / 2, -(y + out[1] * 0.15));
    fall.rotation.y = Math.atan2(out[0], out[1]);
    scene.add(fall);
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.6, 2.2), new THREE.MeshBasicMaterial({ color: 0xe8f4f0, transparent: true, opacity: 0.18, depthWrite: false }));
    mist.position.set(x + out[0] * 0.3, water - 0.1, -(y + out[1] * 0.3));
    mist.rotation.y = fall.rotation.y;
    scene.add(mist);
  }
  return {
    update() {
      for (const m of mats) m.map.offset.y = clock.value * 0.9;
    },
  };
}

// the dark around the slab: lighter in the middle, black at the corners
// open: the haze over a country that goes on, the same all over
export function voidBackground(open = false) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const p = c.getContext("2d");
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return {
    texture: t,
    paint(hex) {
      const col = new THREE.Color(hex);
      if (open) {
        p.fillStyle = `#${col.getHexString()}`;
        p.fillRect(0, 0, 256, 256);
        t.needsUpdate = true;
        return;
      }
      const g = p.createRadialGradient(128, 110, 10, 128, 128, 190);
      g.addColorStop(0, `#${col.getHexString()}`);
      g.addColorStop(1, `#${col.multiplyScalar(0.18).getHexString()}`);
      p.fillStyle = g;
      p.fillRect(0, 0, 256, 256);
      t.needsUpdate = true;
    },
  };
}
