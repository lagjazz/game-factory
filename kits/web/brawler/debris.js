// What a broken prop leaves on screen (breakables.js): splinters that fly, bounce and settle, then sink away; and the
// buns it held, steaming on the ground until the hero eats one. One instanced mesh each: a smashed stall is one draw.
import * as THREE from "three";
import { lift, stand, under } from "./ground.js";

const PIECES = 160; // splinters alive at once; the oldest give way
const LIFE = 2.6; // seconds a splinter lies before it is gone
const GRAVITY = 14;
const v3 = stand;

/** Splinters: burst(at, dir, color, n) throws n of them out of at, mostly along dir (radians on the ground). */
export function makeDebris(scene) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.85 }), PIECES);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < PIECES; i++) {
    mesh.setMatrixAt(i, zero);
    mesh.setColorAt(i, new THREE.Color(1, 1, 1));
  }
  scene.add(mesh);
  const bits = [];
  let next = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const size = new THREE.Vector3();
  return {
    burst([x, y, z], dir = 0, color = 0x8a6a45, n = 14, scale = 1) {
      const base = new THREE.Color(color);
      for (let k = 0; k < n; k++) {
        const a = dir + (Math.random() - 0.5) * 2.6;
        const speed = (2 + Math.random() * 4) * scale;
        const i = next;
        next = (next + 1) % PIECES;
        const bit = { i, p: v3(x + (Math.random() - 0.5) * 0.4, y + (Math.random() - 0.5) * 0.4, z * (0.4 + Math.random() * 0.6)),
          v: new THREE.Vector3(Math.cos(a) * speed, 2 + Math.random() * 4, -Math.sin(a) * speed),
          spin: new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14), rot: new THREE.Vector3(),
          size: new THREE.Vector3(0.05 + Math.random() * 0.25, 0.02 + Math.random() * 0.05, 0.04 + Math.random() * 0.1).multiplyScalar(scale),
          t: 0 };
        const old = bits.findIndex((b) => b.i === i);
        if (old >= 0) bits.splice(old, 1);
        bits.push(bit);
        mesh.setColorAt(i, base.clone().multiplyScalar(0.7 + Math.random() * 0.5));
      }
      mesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      for (let k = bits.length - 1; k >= 0; k--) {
        const b = bits[k];
        b.t += dt;
        const floor = under(b.p) + b.size.y / 2;
        const resting = b.p.y <= floor + 0.001 && Math.abs(b.v.y) < 0.5;
        if (!resting) {
          b.v.y -= GRAVITY * dt;
          b.p.addScaledVector(b.v, dt);
          b.rot.addScaledVector(b.spin, dt);
          if (b.p.y < floor) {
            // the street: a dull bounce, most of the run lost
            b.p.y = floor;
            b.v.set(b.v.x * 0.45, -b.v.y * 0.3, b.v.z * 0.45);
            b.spin.multiplyScalar(0.5);
          }
        }
        const fade = Math.min(1, Math.max(0, (LIFE - b.t) / 0.5));
        q.setFromEuler(e.set(b.rot.x, b.rot.y, b.rot.z));
        size.copy(b.size).multiplyScalar(fade);
        if (fade > 0) mesh.setMatrixAt(b.i, m.compose(b.p, q, size));
        else {
          mesh.setMatrixAt(b.i, zero);
          bits.splice(k, 1);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    reset() {
      for (const b of bits) mesh.setMatrixAt(b.i, zero);
      bits.length = 0;
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** The buns on the ground: draw(items, time) puts one on each item, white and soft, bobbing a little. */
export function makeBuns(scene) {
  const MAX = 12;
  const bun = new THREE.SphereGeometry(0.13, 18, 12);
  bun.scale(1, 0.72, 1);
  const mesh = new THREE.InstancedMesh(bun, new THREE.MeshStandardMaterial({ color: 0xfff3dc, roughness: 0.7, emissive: 0x3a2a12 }), MAX);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const m = new THREE.Matrix4();
  return {
    draw(items, time) {
      mesh.count = Math.min(MAX, items.length);
      for (let i = 0; i < mesh.count; i++) {
        const it = items[i];
        m.makeTranslation(it.x, 0.12 + lift(it.x, it.y) + Math.sin(time * 3 + i) * 0.03, -it.y);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
