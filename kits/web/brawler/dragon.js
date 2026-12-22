// The dragon lantern without eyes: a head of gilded paper and a body of lit drums strung behind it, that follows
// wherever the head goes. It winds in the dusk over the water while its mistress fights; when she calls it (sim event
// "dragon_warn") it rears back, comes down the lane, and climbs away. Below half her health it burns.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { gltf } from "../three/environment.js";
import { lift } from "./ground.js";
import { dragonAt } from "./umbrella.js";

const LINKS = 30;
const GAP = 0.4; // metres between two drums
const HEAD = 1.75; // metres high
const TRAIL = 0.05;

/** Oiled paper, ribs and painted scales. */
function paper() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#f0b23c";
  g.fillRect(0, 0, 256, 64);
  for (let j = 0; j < 4; j++) for (let i = -1; i < 16; i++) {
    g.beginPath();
    g.arc(i * 16 + 8 + (j % 2) * 8, j * 16 + 2, 9, 0, Math.PI);
    g.fillStyle = j % 2 ? "#e8902a" : "#f6c65a";
    g.fill();
    g.strokeStyle = "#a4511a";
    g.lineWidth = 1.6;
    g.stroke();
  }
  g.fillStyle = "#c8321c";
  g.fillRect(0, 0, 256, 4);
  g.fillRect(0, 60, 256, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One drum of the body, axis along z, a fin of paper flame on its back and tassels under it. */
function link() {
  const drum = new THREE.CylinderGeometry(0.33, 0.33, GAP * 0.86, 18, 1, true).rotateX(Math.PI / 2);
  const fin = new THREE.BufferGeometry();
  fin.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.3, 0.2, 0, 0.3, -0.2, 0, 0.62, -0.26, 0, 0.62, -0.26, 0, 0.3, -0.2, 0, 0.3, 0.2], 3));
  fin.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 0.1, 0, 0.1, 0.05, 0.1, 0.05, 0.1, 0, 0, 0], 2));
  fin.computeVertexNormals();
  return mergeGeometries([drum.toNonIndexed(), fin]);
}

export async function makeDragon(scene, url, { fire = () => {}, home = [0, 10, 3.4], from = -Infinity }) {
  const root = (await gltf.loadAsync(url)).scene;
  const box = new THREE.Box3().setFromObject(root);
  const k = HEAD / (box.max.y - box.min.y);
  const head = new THREE.Group();
  root.position.copy(box.getCenter(new THREE.Vector3())).negate().add(new THREE.Vector3(0, 0, (box.max.z - box.min.z) * 0.3));
  const inner = new THREE.Group();
  inner.add(root);
  inner.scale.setScalar(k);
  head.add(inner);
  const skin = paper();
  root.traverse((o) => {
    if (!o.isMesh) return;
    Object.assign(o.material, { emissive: new THREE.Color(0xffffff), emissiveMap: o.material.map, emissiveIntensity: 0.55 });
  });
  const mat = new THREE.MeshStandardMaterial({ map: skin, emissive: 0xffa23a, emissiveMap: skin, emissiveIntensity: 1.15, roughness: 0.7, side: THREE.DoubleSide });
  const body = new THREE.InstancedMesh(link(), mat, LINKS);
  body.frustumCulled = false;
  body.castShadow = true;
  scene.add(head, body);
  const lamp = new THREE.PointLight(0xffa040, 0, 9, 1.8);
  scene.add(lamp);
  const at = new THREE.Vector3(home[0] - 6, home[2], -home[1]);
  const trail = [];
  for (let i = 0; i < (LINKS * GAP) / TRAIL + 40; i++) trail.push(at.clone().add(new THREE.Vector3(-i * TRAIL, 0, 0)));
  const want = new THREE.Vector3();
  const look = new THREE.Vector3(1, 0, 0);
  const m = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const [a, b, size, side] = [0, 0, 0, 0].map(() => new THREE.Vector3());
  let burn = 0;
  let owed = 0;
  const face = (way) => q.setFromRotationMatrix(m.lookAt(way, side.set(0, 0, 0), up)); // +z along way
  return {
    head,
    update(dt, t, sim, focus) {
      const near = focus.x > from - 25;
      head.visible = body.visible = near;
      if (!near) return void (lamp.intensity = 0);
      const boss = sim.fighters.find((f) => f.def.phases?.some((p) => p.hazard?.kind === "dragon"));
      const h = sim.hazards?.find((z) => z.dragon);
      burn += ((boss?.phase >= 2 ? 1 : 0) - burn) * Math.min(1, dt * 0.8);
      // where the head wants to be: winding above the water, drawn back before a pass, down the lane, up and away
      const cx = Math.max(home[0], Math.min(home[0] + 40, focus.x));
      want.set(cx + Math.sin(t * 0.42) * 6.5, home[2] + Math.sin(t * 0.9) * 0.7, -home[1] + Math.cos(t * 0.61) * 1.5);
      let speed = 5.5;
      if (h) {
        const x = dragonAt(h, sim.frame);
        const wait = h.start - sim.frame;
        speed = 26;
        if (x != null) {
          want.set(x, 1.0 + lift(x, h.y), -h.y);
          at.copy(want);
        } else if (wait < 40) want.set(h.from - h.dir * wait * 0.16, 1.0 + wait * 0.09, -h.y - wait * 0.05);
        else want.set(h.from - h.dir * 7, 4.6, -h.y - 3);
      }
      const d = a.copy(want).sub(at);
      const far = d.length();
      if (far > 1e-4) at.addScaledVector(d, Math.min(1, (speed * dt) / far, 0.35));
      while (trail[0].distanceTo(at) > TRAIL) trail.unshift(trail[0].clone().add(a.copy(at).sub(trail[0]).setLength(TRAIL)));
      trail.length = Math.min(trail.length, Math.ceil((LINKS * GAP) / TRAIL) + 60);
      a.copy(trail[0]).sub(trail[8]).normalize();
      look.lerp(a, Math.min(1, dt * 10)).normalize();
      head.position.copy(at);
      head.quaternion.copy(face(look));
      for (let i = 0; i < LINKS; i++) {
        const n = Math.round(((i + 1.2) * GAP) / TRAIL);
        const p = trail[Math.min(n, trail.length - 5)];
        b.copy(trail[Math.min(n, trail.length - 5) - 3]).sub(trail[Math.min(n + 4, trail.length - 1)]);
        const taper = i < 3 ? 0.8 + i * 0.1 : i > LINKS - 9 ? 0.18 + 0.82 * ((LINKS - i) / 9) : 1.1;
        const wave = Math.sin(t * 2.2 - i * 0.42) * 0.16 * Math.min(1, i / 4);
        body.setMatrixAt(i, m.compose(a.copy(p).setY(p.y + wave), face(b.lengthSq() > 1e-8 ? b.normalize() : look), size.set(taper, taper, 1)));
      }
      body.instanceMatrix.needsUpdate = true;
      mat.emissiveIntensity = 1.15 + burn * (0.6 + 0.3 * Math.sin(t * 23)) + 0.08 * Math.sin(t * 5);
      lamp.position.copy(at).setY(at.y - 0.2);
      lamp.intensity = 26 + burn * 24;
      if (burn > 0.2) {
        owed += dt * 26 * burn;
        for (; owed >= 1; owed--) {
          const p = trail[Math.floor(Math.random() * LINKS * (GAP / TRAIL))];
          fire([p.x, -p.z, p.y + 0.2], 0.7, dt);
        }
      }
    },
  };
}
