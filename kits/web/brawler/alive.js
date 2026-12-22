// The things of the street that live (game.json arena.alive): painted signs and lantern strings that swing, washing
// that blows, pigeons that burst up as the hero comes, woks that flare, a string of firecrackers a blow sets off, a
// waving lucky cat, fans, papers that skitter, dust in the sunbeams. Everything answers the fight: gust(at, dir, k)
// is a blow's wind. Nothing here is solid.
import { hangLanterns } from "./hung.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const v3 = (x, y, z = 0) => new THREE.Vector3(x, z, -y);
const hash = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const PAPERS = 46;
const MOTES = 260;

/** A pendulum about one axis: pushed by the wind and by blows. */
function swinger(i, stiff = 9, damp = 0.9) {
  const s = { a: 0, v: 0, push(k) { s.v += k; }, step(dt, t, wind) {
    const breeze = Math.sin(t * 1.1 + i * 2.3) * 0.16 + Math.sin(t * 2.7 + i) * 0.06;
    s.v += (-stiff * s.a + (breeze + wind) * 2.2 - damp * s.v) * dt;
    s.a = Math.max(-1.2, Math.min(1.2, s.a + s.v * dt));
    return s.a;
  } };
  return s;
}

// ---- painted signboards --------------------------------------------------------------------------------------------
function signCanvas({ text, size: [w, h], bg = "#8c1f1a", ink = "#f6d98a", sub }) {
  const c = document.createElement("canvas");
  const k = 256 / Math.max(w, h);
  c.width = Math.max(64, Math.round(w * k));
  c.height = Math.max(64, Math.round(h * k));
  const g = c.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.strokeRect(8, 8, c.width - 16, c.height - 16);
  g.fillStyle = ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const chars = [...text];
  const tall = h > w;
  const room = tall ? (c.height - (sub ? 60 : 30)) / chars.length : (c.width - 30) / chars.length;
  const px = Math.min(room * 0.98, (tall ? c.width : c.height - (sub ? 40 : 0)) * 0.72);
  g.font = `900 ${px}px "Noto Serif CJK SC","Noto Serif SC","Songti SC","STSong","SimSun",serif`;
  chars.forEach((ch, i) => (tall ? g.fillText(ch, c.width / 2, 15 + room * (i + 0.5)) : g.fillText(ch, 15 + room * (i + 0.5), (c.height - (sub ? 30 : 0)) / 2)));
  if (sub) {
    g.font = `700 ${Math.min(24, (c.width / sub.length) * 1.5)}px sans-serif`;
    g.fillText(sub, c.width / 2, c.height - 24);
  }
  // weather: rust runs down from the top, the paint is worn at the edges
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(60,34,18,${0.05 + hash(i + w) * 0.12})`;
    g.fillRect(hash(i * 3 + h) * c.width, 0, 1 + hash(i * 5) * 5, c.height * (0.1 + hash(i * 7) * 0.7));
  }
  for (let i = 0; i < 160; i++) {
    g.fillStyle = i % 2 ? "rgba(30,20,14,0.16)" : "rgba(255,240,210,0.10)";
    g.fillRect(hash(i * 1.3 + w) * c.width, hash(i * 2.1) * c.height, 1 + hash(i) * 5, 1 + hash(i + 9) * 3);
  }
  return c;
}

const CELL = 256; // pixels a side of one board's place in the shared picture
/** Every board in one mesh with one picture (a draw call, not nine a board): each hangs from its bar and swings, its
 * corners worked out here each frame. */
function signs(scene, rows) {
  if (!rows.length) return [];
  const cols = Math.ceil(Math.sqrt(rows.length));
  const atlas = document.createElement("canvas");
  atlas.width = atlas.height = cols * CELL;
  const pen = atlas.getContext("2d");
  const N = 24; // corners of a box
  const pos = new Float32Array(rows.length * N * 3);
  const nor = new Float32Array(rows.length * N * 3);
  const uv = new Float32Array(rows.length * N * 2);
  const index = [];
  const hung = rows.map((r, i) => {
    const [w, h] = r.size;
    const [cx, cy] = [(i % cols) * CELL, Math.floor(i / cols) * CELL];
    pen.drawImage(signCanvas(r), cx, cy, CELL, CELL);
    const box = new THREE.BoxGeometry(w, h, 0.09).translate(0, -h / 2 - 0.1, 0);
    const face = box.attributes.uv;
    for (let k = 0; k < N; k++) {
      const front = k >= 16; // the two broad faces show the board, the edges a dark speck of its frame
      const [u, v] = front ? [face.getX(k) * 0.98 + 0.01, face.getY(k) * 0.98 + 0.01] : [0.012, 0.5];
      uv.set([(cx + u * CELL) / atlas.width, 1 - (cy + (1 - v) * CELL) / atlas.height], (i * N + k) * 2);
    }
    index.push(...Array.from(box.index.array, (k) => k + i * N));
    const at = v3(...r.at);
    const turn = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(r.yaw ?? 0)).setPosition(at);
    const s = swinger(i, 14, 0.7);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const place = (angle) => {
      m.makeRotationX(angle).premultiply(turn);
      for (let k = 0; k < N; k++) {
        p.fromBufferAttribute(box.attributes.position, k).applyMatrix4(m).toArray(pos, (i * N + k) * 3);
        p.fromBufferAttribute(box.attributes.normal, k).transformDirection(m).toArray(nor, (i * N + k) * 3);
      }
    };
    place(0);
    return { at: r.at, s, step: (dt, t, wind) => ((geo.attributes.position.needsUpdate = geo.attributes.normal.needsUpdate = true), place(s.step(dt, t, wind * 0.5))) };
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  const map = new THREE.CanvasTexture(atlas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.62, metalness: 0.05 }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const bars = mergeGeometries(rows.map((r) => new THREE.CylinderGeometry(0.022, 0.022, r.size[0] * 1.12, 6).rotateZ(Math.PI / 2)
    .rotateY(THREE.MathUtils.degToRad(r.yaw ?? 0)).translate(r.at[0], r.at[2], -r.at[1])));
  scene.add(mesh, new THREE.Mesh(bars, new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.7, metalness: 0.5 })));
  return hung;
}

// ---- washing on a line: one shader moves every sheet ------------------------------------------------------------------
const CLOTH = ["#f4efe2", "#d9593d", "#3f7fa6", "#e7b13f", "#6d9a5b", "#c97f92", "#e9e2cf", "#59507d", "#2f4a63"];
function washing(scene, rows) {
  const parts = [];
  const lines = [];
  rows.forEach((r, j) => {
    const a = v3(...r.at);
    const b = v3(...r.to);
    lines.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, -0.14, 0)), b]), 10, 0.012, 4));
    const n = r.n ?? 5;
    const along = b.clone().sub(a);
    const yaw = Math.atan2(-along.z, along.x);
    for (let i = 0; i < n; i++) {
      const w = (along.length() / n) * (0.62 + hash(i + j * 7) * 0.24);
      const h = 0.7 + hash(i * 3 + j) * 0.9;
      const g = new THREE.PlaneGeometry(w, h, 6, 8).translate(0, -h / 2, 0);
      const hang = new Float32Array(g.attributes.position.count);
      for (let k = 0; k < hang.length; k++) hang[k] = -g.attributes.position.getY(k);
      g.setAttribute("aHang", new THREE.BufferAttribute(hang, 1));
      g.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array(hang.length).fill(i * 1.7 + j * 3.1), 1));
      const c = new THREE.Color(CLOTH[Math.floor(hash(i * 5 + j * 11) * CLOTH.length)]);
      g.setAttribute("color", new THREE.BufferAttribute(Float32Array.from({ length: hang.length * 3 }, (_, k) => [c.r, c.g, c.b][k % 3]), 3));
      g.rotateY(yaw);
      const t = (i + 0.5) / n;
      const at = a.clone().lerp(b, t);
      g.translate(at.x, at.y - 0.14 * 4 * t * (1 - t), at.z);
      parts.push(g);
    }
  });
  if (!parts.length) return () => {};
  const wind = { uTime: { value: 0 }, uWind: { value: 0 } };
  const bend = (sh) => {
    Object.assign(sh.uniforms, wind);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aHang; attribute float aPhase; uniform float uTime; uniform float uWind;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        { float s = aHang * aHang;
          float w = sin(uTime * 1.7 + aPhase + aHang * 2.2 + position.x * 1.3) * 0.13 + sin(uTime * 3.9 + aPhase * 2.0 + aHang * 4.0) * 0.045;
          transformed.z += s * (w + 0.10 + uWind * 0.55);
          transformed.x += s * (w * 0.35 + uWind * 0.25);
          transformed.y += s * abs(uWind) * 0.18; }`);
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = bend;
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  mesh.customDepthMaterial.onBeforeCompile = bend;
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh, new THREE.Mesh(mergeGeometries(lines), new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.8 })));
  return (dt, t, w) => ((wind.uTime.value = t), (wind.uWind.value = w));
}

// ---- lanterns on a string ---------------------------------------------------------------------------------------------
function lanterns(scene, rows) {
  const red = new THREE.MeshStandardMaterial({ color: 0xd2281e, roughness: 0.55, emissive: 0xff5a2a, emissiveIntensity: 0.75 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe8b64a, roughness: 0.5, metalness: 0.3 });
  const profile = [[0.03, 0.2], [0.13, 0.17], [0.2, 0.08], [0.215, 0], [0.2, -0.08], [0.13, -0.17], [0.03, -0.2]].map(([x, y]) => new THREE.Vector2(x, y));
  const ball = new THREE.LatheGeometry(profile, 14).translate(0, -0.38, 0);
  const trim = mergeGeometries([new THREE.CylinderGeometry(0.075, 0.075, 0.05, 10).translate(0, -0.17, 0), new THREE.CylinderGeometry(0.075, 0.075, 0.05, 10).translate(0, -0.59, 0),
    new THREE.CylinderGeometry(0.008, 0.008, 0.2, 4).translate(0, -0.08, 0), new THREE.CylinderGeometry(0.012, 0.035, 0.24, 6).translate(0, -0.73, 0)]);
  const all = [];
  const cords = [];
  for (const [j, r] of rows.entries()) {
    const a = v3(...r.at);
    const b = v3(...r.to);
    const n = r.n ?? 5;
    const drop = (t) => 4 * t * (1 - t) * (r.sag ?? 0.5);
    cords.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map((t) => a.clone().lerp(b, t).add(new THREE.Vector3(0, -drop(t), 0)))), 16, 0.012, 4));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const p = a.clone().lerp(b, t);
      p.y -= drop(t);
      all.push({ p, at: [p.x, -p.z, p.y], s: swinger(i + j * 5, 11, 0.55) });
    }
  }
  if (!all.length) return [];
  const balls = new THREE.InstancedMesh(ball, red, all.length);
  const trims = new THREE.InstancedMesh(trim, gold, all.length);
  balls.castShadow = true;
  balls.frustumCulled = trims.frustumCulled = false;
  scene.add(balls, trims, new THREE.Mesh(mergeGeometries(cords), new THREE.MeshStandardMaterial({ color: 0x221c18 })));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  return all.map((l, i) => ({ at: l.at, s: l.s, step(dt, t, wind) {
    const a = l.s.step(dt, t, wind);
    m.compose(l.p, q.setFromEuler(e.set(a * 0.5, 0, -a)), one);
    balls.setMatrixAt(i, m);
    trims.setMatrixAt(i, m);
    balls.instanceMatrix.needsUpdate = trims.instanceMatrix.needsUpdate = true; // only those near are stepped: any may be the last
  } }));
}

// ---- pigeons ------------------------------------------------------------------------------------------------------------
const SHY = 3.4; // metres at which a flock goes up
function pigeons(scene, rows) {
  const birds = rows.flatMap((r, j) => Array.from({ length: r.n ?? 7 }, (_, i) => {
    const h = (k) => hash(i * 7.3 + j * 31 + k);
    return { flock: j, home: [r.at[0] + (h(1) - 0.5) * 3, r.at[1] + (h(2) - 0.5) * 1.6], x: 0, y: 0, z: 0, yaw: h(3) * 6.28, t: h(4) * 5, up: 0, v: [0, 0, 0], shade: 0.55 + h(5) * 0.5 };
  }));
  if (!birds.length) return null;
  const body = mergeGeometries([new THREE.SphereGeometry(0.075, 10, 8).scale(1.55, 0.92, 0.9).translate(0, 0.1, 0), new THREE.SphereGeometry(0.036, 8, 6).translate(0.13, 0.2, 0),
    new THREE.ConeGeometry(0.012, 0.045, 5).rotateZ(-Math.PI / 2).translate(0.18, 0.198, 0), new THREE.ConeGeometry(0.05, 0.16, 4).rotateZ(Math.PI / 2).scale(1, 0.4, 1).translate(-0.18, 0.12, 0),
    new THREE.CylinderGeometry(0.006, 0.006, 0.07, 4).translate(0.01, 0.03, 0.025), new THREE.CylinderGeometry(0.006, 0.006, 0.07, 4).translate(0.01, 0.03, -0.025)]);
  const wing = new THREE.PlaneGeometry(0.17, 0.26).rotateX(-Math.PI / 2).translate(0, 0, 0.13);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  const mb = new THREE.InstancedMesh(body, mat, birds.length);
  const mw = new THREE.InstancedMesh(wing, mat, birds.length * 2);
  for (const mesh of [mb, mw]) {
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  birds.forEach((b, i) => {
    [b.x, b.y] = b.home;
    const c = new THREE.Color(0.62, 0.66, 0.74).multiplyScalar(b.shade);
    mb.setColorAt(i, c);
    mw.setColorAt(i * 2, c.clone().multiplyScalar(0.85));
    mw.setColorAt(i * 2 + 1, c.clone().multiplyScalar(0.85));
  });
  const m = new THREE.Matrix4();
  const w = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  let flown = 0;
  return {
    /** How many flocks went up since asked: the wings' sound. */
    took() {
      const n = flown;
      flown = 0;
      return n;
    },
    step(dt, near) {
      const scared = new Set();
      for (const b of birds) if (!b.up && near.some((f) => Math.hypot(f.x - b.x, f.y - b.y) < SHY * (f.loud ?? 1))) scared.add(b.flock);
      flown += scared.size;
      birds.forEach((b, i) => {
        b.t += dt;
        if (!b.up && scared.has(b.flock)) {
          b.up = 0.01 + hash(i) * 0.18;
          b.wait = b.up;
          const a = Math.PI * (0.25 + hash(i * 3) * 0.5);
          b.v = [Math.cos(a) * (1.5 + hash(i * 5) * 3), Math.sin(a) * 1.6, 2.6 + hash(i * 9) * 1.8];
        }
        let flap = 0;
        let bob = 0;
        if (b.up) {
          b.wait -= dt;
          if (b.wait <= 0) {
            b.up += dt;
            for (const [k, n] of [["x", 0], ["y", 1], ["z", 2]]) b[k] += b.v[n] * dt;
            b.v[2] += 0.6 * dt;
            b.v[0] *= 1 + 0.5 * dt;
            b.yaw = Math.atan2(b.v[1], b.v[0]);
            flap = Math.sin(b.t * 34) * 1.15;
          }
          // far up and off: home again once nobody is about
          if (b.up > 9 && !near.some((f) => Math.hypot(f.x - b.home[0], f.y - b.home[1]) < 14)) Object.assign(b, { up: 0, x: b.home[0], y: b.home[1], z: 0 });
        } else {
          // on the ground: peck, take a step, look about
          bob = Math.max(0, Math.sin(b.t * 5.5 + i)) * (Math.sin(b.t * 0.7 + i) > 0 ? 0.75 : 0);
          if (Math.sin(b.t * 0.9 + i * 2) > 0.93) b.yaw += dt * 5;
          else if (Math.sin(b.t * 0.6 + i) < -0.6) {
            const nx = b.x + Math.cos(b.yaw) * dt * 0.3;
            const ny = b.y + Math.sin(b.yaw) * dt * 0.3;
            if (Math.hypot(nx - b.home[0], ny - b.home[1]) < 1.4) ((b.x = nx), (b.y = ny));
            else b.yaw += dt * 4;
          }
        }
        m.compose(p.set(b.x, b.z, -b.y), q.setFromEuler(e.set(0, b.yaw, b.up ? 0.35 : -bob * 0.7, "YXZ")), one);
        mb.setMatrixAt(i, m);
        for (const s of [0, 1]) {
          w.makeRotationFromEuler(e.set((s ? Math.PI : 0) + (b.up ? flap * (s ? -1 : 1) : s ? -1.35 : 1.35), 0, 0));
          w.setPosition(0, 0.13, s ? -0.04 : 0.04);
          mw.setMatrixAt(i * 2 + s, w.premultiply(m));
        }
      });
      mb.instanceMatrix.needsUpdate = mw.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---- the small gold cat that waves -------------------------------------------------------------------------------------
function cats(scene, rows) {
  const gold = new THREE.MeshStandardMaterial({ color: 0xf0b93a, roughness: 0.28, metalness: 0.75 });
  const coat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.65 });
  const dyed = (geo, hex) => {
    const c = new THREE.Color(hex);
    return geo.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: geo.attributes.position.count }, () => c.toArray()).flat(), 3));
  };
  return rows.map((r, i) => {
    const g = new THREE.Group();
    const still = mergeGeometries([new THREE.SphereGeometry(0.11, 16, 12).scale(1, 1.15, 0.9).translate(0, 0.12, 0), new THREE.SphereGeometry(0.085, 16, 12).translate(0, 0.29, 0.01),
      new THREE.ConeGeometry(0.03, 0.06, 4).translate(-0.05, 0.375, 0), new THREE.ConeGeometry(0.03, 0.06, 4).translate(0.05, 0.375, 0), new THREE.SphereGeometry(0.03, 8, 6).translate(-0.06, 0.03, 0.08), new THREE.SphereGeometry(0.03, 8, 6).translate(0.06, 0.03, 0.08)]);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.12, 4, 8).translate(0, 0.08, 0), gold);
    arm.position.set(0.1, 0.2, 0.02);
    const collar = new THREE.TorusGeometry(0.07, 0.012, 6, 16).rotateX(Math.PI / 2).translate(0, 0.215, 0);
    g.add(new THREE.Mesh(mergeGeometries([dyed(still, 0xf0b93a), dyed(collar, 0xc4261c)]), coat), arm);
    g.position.copy(v3(...r.at));
    g.scale.setScalar(r.scale ?? 1.3);
    g.children[0].castShadow = true; // a cat a foot high: its body's shadow is enough
    scene.add(g);
    return (t, joy) => (arm.rotation.x = Math.sin(t * (2.6 + joy * 9) + i) * 0.62 + 0.25);
  });
}

// ---- shops behind open shutters: a lit picture of the inside, set back so it shifts a little as one walks past ------------
function shops(scene, rows, pics) {
  const loader = new THREE.TextureLoader();
  const maps = new Map();
  for (const r of rows) {
    if (!maps.has(r.pic)) {
      const t = loader.load(pics + r.pic + ".webp");
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      maps.set(r.pic, new THREE.MeshStandardMaterial({ color: 0x1a1613, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.85, roughness: 1 }));
    }
    const [w, h] = r.size ?? [3.5, 2.62];
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), maps.get(r.pic));
    m.position.copy(v3(...r.at));
    scene.add(m);
  }
}

// ---- wall fans ----------------------------------------------------------------------------------------------------------
function fans(scene, rows) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x53585a, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide });
  const blade = mergeGeometries([0, 1, 2, 3].map((k) => new THREE.PlaneGeometry(0.16, 0.36).rotateY(0.5).translate(0, 0.21, 0).rotateZ((k * Math.PI) / 2)));
  const cage = mergeGeometries([new THREE.TorusGeometry(0.44, 0.03, 6, 24), new THREE.TorusGeometry(0.24, 0.01, 5, 20).translate(0, 0, 0.1), new THREE.BoxGeometry(0.86, 0.015, 0.015).translate(0, 0, 0.1), new THREE.BoxGeometry(0.015, 0.86, 0.015).translate(0, 0, 0.1)]);
  if (!rows.length) return [];
  const put = (g, r) => g.clone().translate(r.at[0], r.at[2], -r.at[1]);
  const back = new THREE.CircleGeometry(0.44, 24).translate(0, 0, -0.06);
  scene.add(new THREE.Mesh(mergeGeometries(rows.map((r) => put(cage, r))), mat), new THREE.Mesh(mergeGeometries(rows.map((r) => put(back, r))), new THREE.MeshStandardMaterial({ color: 0x0d0c0b })));
  const spin = new THREE.InstancedMesh(blade, mat, rows.length);
  spin.frustumCulled = false;
  scene.add(spin);
  const m = new THREE.Matrix4();
  let t = 0;
  return [(dt) => {
    t += dt;
    rows.forEach((r, i) => spin.setMatrixAt(i, m.makeRotationZ(-t * (7 + (i % 3) * 4)).setPosition(r.at[0], r.at[2], -r.at[1])));
    spin.instanceMatrix.needsUpdate = true;
  }];
}

// ---- papers along the ground, dust in the light ---------------------------------------------------------------------------
function papers(scene) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.17, 0.12), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.95 }), PAPERS);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  const COLORS = ["#efe4c8", "#d9402c", "#e9d9a8", "#c9792e", "#8a9a4a"];
  const bits = Array.from({ length: PAPERS }, (_, i) => {
    mesh.setColorAt(i, new THREE.Color(COLORS[i % COLORS.length]));
    return { x: hash(i) * 40, y: -4.6 + hash(i * 3) * 8, z: 0.02, vx: 0, vy: 0, vz: 0, r: [0, hash(i) * 6, 0], spin: 0, s: 0.6 + hash(i * 9) * 0.8 };
  });
  scene.add(mesh);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  return {
    gust(at, dir, k) {
      for (const b of bits) {
        const d = Math.hypot(b.x - at[0], b.y - at[1]);
        if (d > 3.6) continue;
        const f = (1 - d / 3.6) * k;
        const a = Math.atan2(b.y - at[1], b.x - at[0]);
        b.vx += (Math.cos(a) + Math.cos(dir)) * 3 * f;
        b.vy += (Math.sin(a) + Math.sin(dir)) * 2 * f;
        b.vz += (2 + Math.random() * 3) * f;
        b.spin = 9 * f;
      }
    },
    step(dt, t, focus, wind) {
      bits.forEach((b, i) => {
        const breeze = Math.max(0, Math.sin(t * 0.5 + b.x * 0.2)) ** 6;
        b.vx += (breeze * 1.6 + wind * 1.2 - b.vx * (b.z > 0.05 ? 0.9 : 3.2)) * dt;
        b.vy -= b.vy * 2.2 * dt;
        b.vz += (b.z > 0.02 ? -3.2 : breeze * 0.8) * dt;
        b.vz *= Math.exp(-1.6 * dt);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z = Math.max(0.02, b.z + b.vz * dt);
        b.spin = Math.max(b.z > 0.05 ? 3 : 0, b.spin - 6 * dt);
        b.r[0] = b.z > 0.05 ? b.r[0] + b.spin * dt : Math.round(b.r[0] / Math.PI) * Math.PI;
        b.r[1] += b.spin * 0.4 * dt;
        if (b.x < focus.x - 20) b.x += 40;
        if (b.x > focus.x + 20) b.x -= 40;
        b.y = Math.max(-5.4, Math.min(4.2, b.y));
        m.compose(v3(b.x, b.y, b.z), q.setFromEuler(e.set(b.r[0] - Math.PI / 2, 0, b.r[1])), new THREE.Vector3(b.s, b.s, b.s));
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Motes of dust that drift, and glitter where a sunbeam crosses them. */
function motes(scene, color) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: MOTES * 3 }, (_, i) => hash(i * 1.7)), 3));
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAt: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(color) }, uPx: { value: 900 } },
    vertexShader: `uniform float uTime; uniform vec3 uAt; uniform float uPx; varying float vA;
      void main() {
        vec3 box = vec3(24.0, 5.5, 12.0);
        vec3 p = position * box + vec3(uTime * (0.10 + position.y * 0.12), sin(uTime * 0.3 + position.x * 40.0) * 0.3, uTime * 0.04);
        p = mod(p - vec3(uAt.x, 0.0, uAt.z), box) - vec3(box.x * 0.5, 0.0, box.z * 0.5) + vec3(uAt.x, 0.1, uAt.z);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = (0.35 + 0.65 * sin(uTime * (0.8 + position.z) + position.x * 90.0)) * smoothstep(0.0, 0.4, p.y);
        gl_PointSize = uPx * (0.008 + position.z * 0.012) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(uColor * max(0.0, vA) * smoothstep(1.0, 0.1, r) * 0.55, 1.0); }` });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  scene.add(pts);
  return (t, focus, px) => ((mat.uniforms.uTime.value = t), mat.uniforms.uAt.value.copy(focus), (mat.uniforms.uPx.value = px));
}

/** Sunbeams that fall slantwise between the roofs: [x, y, width, strength]. dir: the way the light goes (three.js). */
function shafts(scene, rows, dirAt, color) {
  if (!rows.length) return () => {};
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: "attribute float aK; varying vec2 vUv; varying float vK; void main() { vUv = uv; vK = aK; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv; varying float vK;
      void main() {
        float side = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.65, vUv.x);
        float streak = 0.72 + 0.28 * sin(vUv.x * 26.0 + sin(uTime * 0.21) * 2.0) * sin(vUv.x * 11.0 - uTime * 0.13);
        gl_FragColor = vec4(uColor * side * streak * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.75, vUv.y) * vK, 1.0);
      }` });
  const parts = [];
  for (const [i, [x, y, w, k = 1]] of rows.entries()) {
    const foot = v3(x, y, 0);
    const dir = dirAt(x);
    const top = foot.clone().addScaledVector(dir, -9 / -dir.y);
    for (let n = 0; n < 3; n++) {
      const off = (n - 1) * 0.5 + (hash(i * 3 + n) - 0.5) * 0.4;
      const across = new THREE.Vector3(1, 0, 0).multiplyScalar((w / 2) * (0.7 + hash(i + n * 5) * 0.5));
      const f = foot.clone().add(new THREE.Vector3(off * w * 0.4, 0, off * 1.2));
      const t = top.clone().add(new THREE.Vector3(off * w * 0.3, 0, off));
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute([f.clone().sub(across), f.clone().add(across), t.clone().sub(across), t.clone().add(across)].flatMap((p) => p.toArray()), 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
      g.setAttribute("aK", new THREE.Float32BufferAttribute(new Array(4).fill(k * 0.16), 1));
      g.setIndex([0, 1, 2, 1, 3, 2]);
      parts.push(g);
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
  mesh.renderOrder = 3;
  scene.add(mesh);
  return (t) => (mat.uniforms.uTime.value = t);
}

/** Roofs and awnings over the near side, out of the picture: they only throw their shade across the street. */
function shade(scene, rows) {
  if (!rows.length) return;
  const mesh = new THREE.Mesh(mergeGeometries(rows.map(([x0, y0, z0, x1, y1, z1]) =>
    new THREE.BoxGeometry(Math.abs(x1 - x0), Math.max(0.1, z1 - z0), Math.abs(y1 - y0)).translate((x0 + x1) / 2, (z0 + z1) / 2, -(y0 + y1) / 2))),
  new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  mesh.castShadow = true;
  scene.add(mesh);
}

/**
 * @param rows arena.alive  @param opts {dir: the sunlight's way, warm: its colour, shafts, shade, fire(at, k), pop(at)}
 */
export function makeAlive(scene, rows = [], { dir, dirAt = () => dir, warm = 0xffd9a0, beams = [], roofs = [], pics = "./assets/shops/", fire = () => {}, pop = () => {}, height = () => 900 } = {}) {
  const of = (kind) => rows.filter((r) => r.kind === kind);
  const paper = hangLanterns(scene, of("hung"), swinger);
  const hung = [...signs(scene, of("sign")), ...lanterns(scene, of("lanterns")), ...paper.all];
  const cloth = washing(scene, of("washing"));
  const flock = pigeons(scene, of("pigeons"));
  const wave = cats(scene, of("cat"));
  const turning = fans(scene, of("fan"));
  const litter = papers(scene);
  const dust = motes(scene, warm);
  const beam = shafts(scene, beams, dirAt, warm);
  shade(scene, roofs);
  shops(scene, of("shop"), pics);
  const woks = of("wok").map((r, i) => ({ at: r.at, next: 1 + i * 1.3, left: 0 }));
  const strings = of("crackers").map((r) => crackers(scene, r, pop));
  let wind = 0;
  let joy = 0;
  let loud = null;
  return {
    /** Resolves when the lanterns that are models have come. */
    ready: paper.ready,
    /** The wind of a blow at `at` going dir: what hangs near it swings, papers fly, crackers go off. */
    gust(at, way, k) {
      wind += Math.cos(way) * k * 0.6;
      joy = Math.min(1, joy + k * 0.5);
      if (k > 0.5) loud = { x: at[0], y: at[1], loud: 2.4 };
      litter.gust(at, way, k);
      for (const h of hung) {
        const d = Math.hypot(h.at[0] - at[0], h.at[1] - at[1]);
        if (d < 7) h.s.push((1 - d / 7) * k * 5 * (Math.cos(way) >= 0 ? 1 : -1));
      }
      for (const s of strings) if (Math.hypot(s.at[0] - at[0], s.at[1] - at[1]) < 2.6) s.light();
    },
    /** Sounds asked for since the last call: {wings, bang}. */
    heard() {
      return { wings: flock?.took() ?? 0, bang: strings.reduce((n, s) => n + s.bangs(), 0), flare: woks.filter((w) => w.new && !(w.new = false)).length };
    },
    update(dt, t, focus, sim) {
      wind *= Math.exp(-dt * 1.8);
      joy = Math.max(0, joy - dt * 0.25);
      for (const h of hung) if (Math.abs(h.at[0] - focus.x) < 22) h.step(dt, t, wind);
      cloth(dt, t, wind);
      const near = (sim.fighters ?? []).filter((f) => f.state !== "ko" && !f.memory?.asleep).map((f) => ({ x: f.x, y: f.y }));
      if (loud) near.push(loud);
      loud = null;
      flock?.step(dt, near);
      for (const c of wave) c(t, joy);
      for (const f of turning) f(dt);
      litter.step(dt, t, focus, wind);
      dust(t, focus, height());
      beam(t);
      for (const w of woks) {
        w.next -= dt;
        if (w.next <= 0) ((w.left = 0.9 + Math.random() * 0.8), (w.next = 3 + Math.random() * 4), (w.new = Math.abs(w.at[0] - focus.x) < 9));
        if (Math.abs(w.at[0] - focus.x) < 15) fire(w.at, w.left > 0 ? 1 : 0.14, dt);
        w.left -= dt;
      }
      for (const s of strings) s.step(dt);
    },
  };
}

/** A long red string of firecrackers: a blow near it lights it, and it goes off from the bottom up. */
function crackers(scene, r, pop) {
  const n = r.n ?? 26;
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 6), new THREE.MeshStandardMaterial({ color: 0xc81f14, roughness: 0.6 }), n * 2);
  mesh.castShadow = true;
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  const place = () => {
    for (let i = 0; i < n * 2; i++) {
      m.makeRotationFromEuler(e.set(0.5 * (i % 2 ? 1 : -1), i, 0.9 * (i % 2 ? 1 : -1)));
      m.setPosition(r.at[0] + (i % 2 ? 0.045 : -0.045), r.at[2] - Math.floor(i / 2) * 0.075, -r.at[1]);
      mesh.setMatrixAt(i, m);
    }
    mesh.count = n * 2;
    mesh.instanceMatrix.needsUpdate = true;
  };
  place();
  scene.add(mesh);
  let lit = false;
  let next = 0;
  let again = 0;
  let banged = 0;
  return {
    at: r.at,
    light: () => { if (mesh.count) lit = true; },
    bangs: () => { const b = banged; banged = 0; return b; },
    step(dt) {
      if (again > 0 && (again -= dt) <= 0) place();
      if (!lit) return;
      next -= dt;
      if (next > 0) return;
      next = 0.045 + Math.random() * 0.05;
      mesh.count = Math.max(0, mesh.count - 2);
      banged++;
      pop([r.at[0], r.at[1], r.at[2] - (mesh.count / 2) * 0.075]);
      if (!mesh.count) ((lit = false), (again = 40));
    },
  };
}
