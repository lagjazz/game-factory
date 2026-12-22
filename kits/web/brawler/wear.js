// What a fighter wears over his own model (fighter "wear"): a carved Nuo mask, or the lion: its head on his, its cloth
// trailing back over a second dancer who treads in his steps. Models: game.wear {name: url}, facing +z, a metre or so.
import * as THREE from "three";
import { gltf } from "../three/environment.js";
import { makeBody } from "../three/fighters.js";
import { lift } from "./ground.js";

// h: metres high; at: from the head bone, as the body stands at rest: right, up, forward
const WEARS = {
  mask_red: { h: 0.33, at: [0, 0.02, 0.1] },
  mask_black: { h: 0.32, at: [0, 0.02, 0.1] },
  mask_gold: { h: 0.46, at: [0, 0, 0.1] },
  lion: { h: 0.86, at: [0, 0.16, 0.2], lion: true },
};
const BEHIND = 1.55; // metres the second dancer treads behind the first
const STOOP = 0.8; // he goes bent under the cloth: his head may not show
const RINGS = 16;
const ROUND = 14;

/** The lion's back: gold scales on red in bands, a white fringe at the hem. Drawn once. */
function hide() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#a81a12";
  g.fillRect(0, 0, 512, 512);
  for (let j = 0; j < 17; j++) {
    for (let i = -1; i < 17; i++) {
      const x = i * 32 + (j % 2) * 16;
      const y = j * 30;
      g.beginPath();
      g.arc(x + 16, y, 17, 0, Math.PI);
      g.fillStyle = (j + (i & 1)) % 4 === 0 ? "#e9b53a" : j % 3 === 0 ? "#2f7d57" : "#c62a1b";
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = "#f2cf6a";
      g.stroke();
    }
  }
  for (const y of [0, 452]) {
    for (let x = 0; x < 512; x += 3) {
      const v = 215 + Math.random() * 40;
      g.strokeStyle = `rgb(${v},${v},${v * 0.95})`;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 9, y + 60);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(1.6, 1);
  return t;
}

/** The cloth over the two dancers, a tube open below, set anew each frame from ring centres and widths. */
function makeCloth(scene, map) {
  const geo = new THREE.BufferGeometry();
  const n = RINGS * ROUND;
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, k) => [Math.floor(k / ROUND) / (RINGS - 1), (k % ROUND) / (ROUND - 1)]).flat(), 2));
  const index = [];
  for (let i = 0; i + 1 < RINGS; i++) for (let j = 0; j + 1 < ROUND; j++) {
    const a = i * ROUND + j;
    index.push(a, a + 1, a + ROUND, a + 1, a + ROUND + 1, a + ROUND);
  }
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.75, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

export async function makeWear(scene, models, files) {
  const loaded = {};
  await Promise.all(Object.entries(models ?? {}).map(async ([name, url]) => {
    const root = (await gltf.loadAsync(url)).scene;
    const box = new THREE.Box3().setFromObject(root);
    const k = WEARS[name].h / (box.max.y - box.min.y);
    const g = new THREE.Group();
    root.position.copy(box.getCenter(new THREE.Vector3())).negate();
    g.add(root);
    g.scale.setScalar(k);
    root.traverse((o) => o.isMesh && ((o.castShadow = true), (o.material.side = THREE.FrontSide)));
    loaded[name] = g;
  }));
  const map = loaded.lion ? hide() : null;
  const on = new Map(); // fighter id -> {group, hang, cloth, tail, path}
  const v = new THREE.Vector3();

  function dress(f, body) {
    const spec = WEARS[f.def.wear];
    let head = null;
    let skin = null;
    body.group.traverse((o) => {
      if (o.isBone && /Head$/.test(o.name)) head ??= o;
      if (o.isSkinnedMesh) skin ??= o;
    });
    if (!head || !loaded[f.def.wear]) return { body };
    const rest = skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(head)]; // the resting body's space -> the bone's
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(rest));
    const size = new THREE.Vector3().setFromMatrixScale(rest).x;
    const hang = new THREE.Group();
    hang.quaternion.copy(turn);
    hang.position.set(...spec.at).multiplyScalar(size).applyQuaternion(turn);
    hang.scale.setScalar(size);
    hang.add(loaded[f.def.wear].clone());
    head.add(hang);
    if (!spec.lion) return { body, hang };
    const second = { ...f, def: { ...f.def, wear: null }, arm: null, flash: 0, hitstop: 0, clip: "idle", t: 0, onGround: true };
    const tail = makeBody(files[f.char.name], second, scene);
    tail.group.scale.multiplyScalar(STOOP);
    return { body, hang, cloth: makeCloth(scene, map), second, tail, path: [] };
  }

  /** The second dancer steps where the first stood BEHIND metres ago, and the cloth is hung over both. */
  function follow(o, f, dt) {
    const at = o.body.group.position;
    if (!o.path.length || Math.hypot(o.path[0].x - at.x, o.path[0].z - at.z) > 0.04) o.path.unshift(at.clone());
    if (o.path.length > 90) o.path.length = 90;
    let left = BEHIND;
    let p = at.clone();
    for (const q of o.path) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d >= left) {
        p.lerp(q, left / Math.max(d, 1e-6));
        left = 0;
        break;
      }
      left -= d;
      p.copy(q);
    }
    // not walked far enough yet: straight behind him
    if (left > 0) p.add(v.set(-Math.cos(f.yaw) * left, 0, Math.sin(f.yaw) * left));
    const t = o.tail.group.position;
    const gap = Math.hypot(p.x - t.x, p.z - t.z);
    const go = Math.min(1, dt * (gap > 3 ? 99 : 9));
    t.set(t.x + (p.x - t.x) * go, 0, t.z + (p.z - t.z) * go);
    t.y = lift(t.x, -t.z);
    const s = o.second;
    const down = ["ko", "knockdown"].includes(f.state);
    s.yaw = Math.atan2(-(at.z - t.z), at.x - t.x);
    const clip = down ? f.clip : gap * go / Math.max(dt, 1e-3) > 0.6 ? "walk" : "idle";
    if (clip !== s.clip) ((s.clip = clip), (s.t = 0));
    s.t = clip === "idle" ? (s.t + dt) % s.char.clips.idle.duration : Math.min(s.t + dt, (s.char.clips[clip]?.duration ?? 1) - 0.01);
    o.tail.draw(dt);
    o.low = (o.low ?? 0) + ((down ? 1 : 0) - (o.low ?? 0)) * Math.min(1, dt * 6);
    drape(o, f);
  }

  function drape(o, f) {
    const geo = o.cloth.geometry;
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const a = o.hang.getWorldPosition(new THREE.Vector3());
    const b = o.tail.group.position;
    const way = v.set(b.x - a.x, 0, b.z - a.z);
    const long = Math.max(0.4, way.length()) + 0.45;
    way.normalize();
    const [sx, sz] = [-way.z, way.x];
    const beat = performance.now() / 1000;
    for (let i = 0; i < RINGS; i++) {
      const k = i / (RINGS - 1);
      const ease = 1 - (1 - k) ** 3;
      const [cx, cz] = [a.x + way.x * long * k, a.z + way.z * long * k];
      const floor = b.y;
      const back = floor + (1.52 - 0.12 * k - 0.3 * k ** 8) * (1 - 0.72 * o.low) + Math.sin(beat * 5 + k * 6) * 0.025; // the ridge of its back
      const top = a.y + 0.1 + (back - a.y - 0.1) * ease;
      const hem = floor + 0.52 * (1 - 0.8 * o.low) + (a.y - 0.32 - floor - 0.52) * (1 - ease) + Math.sin(beat * 7 + k * 11) * 0.03;
      const w = (0.34 + 0.17 * Math.sin(Math.PI * Math.min(1, k * 1.25)) - 0.12 * k ** 6) * (1 + 0.35 * o.low);
      for (let j = 0; j < ROUND; j++) {
        const s = (j / (ROUND - 1)) * 2 - 1; // hem, over the back, hem
        const ang = s * 1.32;
        const out = Math.sin(ang) * w * (1 + 0.12 * Math.abs(s) ** 3);
        const y = hem + (top - hem) * Math.cos((s * Math.PI) / 2) ** 0.55;
        pos.setXYZ(i * ROUND + j, cx + sx * out, y, cz + sz * out);
        nor.setXYZ(i * ROUND + j, sx * Math.sin(ang), Math.cos(ang), sz * Math.sin(ang));
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
  }

  const off = (id, o) => {
    o.hang?.removeFromParent();
    o.tail?.remove();
    if (o.cloth) (scene.remove(o.cloth), o.cloth.geometry.dispose());
    on.delete(id);
  };
  return {
    draw(sim, bodies, dt) {
      for (const f of sim.fighters) {
        const body = f.def.wear ? bodies.get(f.id) : null;
        if (!body) continue;
        if (on.get(f.id)?.body !== body) {
          if (on.has(f.id)) off(f.id, on.get(f.id));
          on.set(f.id, dress(f, body));
        }
        const o = on.get(f.id);
        if (o.tail) follow(o, f, dt);
      }
      for (const [id, o] of on) if (!sim.fighters.some((f) => f.id === id)) off(id, o);
    },
  };
}
