// Node only, for check.mjs: how fast each character's planted feet slide over the ground as it walks and runs
// every way, through the game's own troops.js (gait.js, inertia.js, footlock.js at work). Centimetres a second;
// near 0 is right, tens of centimetres is a soldier skating.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { boneOf } from "./gait.js";
import { loadKit, makeTroop } from "./troops.js";

const GROUND = 0.16; // metres: a foot lower than this in the world is standing, not swinging
export const WAYS = [
  ["walk ahead", 0, 1.5], ["walk back", Math.PI, 1.5], ["walk side", Math.PI / 2, 1.5], ["walk diagonal", Math.PI / 4, 1.5],
  ["run ahead", 0, 4], ["run back", Math.PI, 3.5], ["run side", -Math.PI / 2, 4], ["run diagonal", (3 * Math.PI) / 4, 3.5],
  ["crouch ahead", 0, 1.4],
];

/** The same GLB with its pictures left out: node has no image decoder, and feet need none. */
function withoutTextures(buf) {
  const len = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + len).toString());
  delete json.textures;
  delete json.images;
  delete json.samplers;
  for (const m of json.materials ?? []) {
    const p = m.pbrMetallicRoughness ?? {};
    delete p.baseColorTexture;
    delete p.metallicRoughnessTexture;
    delete m.normalTexture;
    delete m.occlusionTexture;
    delete m.emissiveTexture;
  }
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const rest = buf.subarray(20 + len);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + js.length + rest.length, 8);
  head.writeUInt32LE(js.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, js, rest]);
}

/** {way: cm/s} for one character GLB. */
export async function footSlide(glbPath) {
  const data = withoutTextures(readFileSync(glbPath));
  const quiet = console.error;
  console.error = () => {}; // three complains about the missing pictures
  const kit = loadKit(await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), ""));
  console.error = quiet;
  const out = {};
  for (const [name, dir, speed] of WAYS) {
    const u = { x: 0, y: 0, vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, alive: true, aimYaw: 0, moving: true, roll: 0, reload: 0, throwCool: 0, firedAt: -9, side: "us", alert: true, aware: 1, flinch: 0, hurtAt: -9, guns: [], gun: 0 };
    const sim = { time: 0, stance: () => (name.startsWith("crouch") ? "crouch" : "stand") };
    const troop = makeTroop(new THREE.Scene(), kit, {}, u);
    const feet = ["LeftFoot", "RightFoot"].map((f) => boneOf(troop.g, f));
    const dt = 1 / 60;
    const prev = [null, null];
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 300; i += 1) {
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      sim.time += dt;
      troop.draw(sim, dt, () => 0);
      troop.g.updateMatrixWorld(true);
      feet.forEach((f, k) => {
        const p = f.getWorldPosition(new THREE.Vector3());
        if (i > 30 && prev[k] && p.y < GROUND && prev[k].y < GROUND) {
          sum += Math.hypot(p.x - prev[k].x, p.z - prev[k].z) / dt;
          n += 1;
        }
        prev[k] = p;
      });
    }
    out[name] = n ? Math.round((sum / n) * 100) : 0;
  }
  return out;
}
