// Everybody on the field: skinned models moved by the fight, blended between its 60 steps a second.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { makeBody } from "../../../three/fighters.js";
import { readable } from "../people.js";
import { height } from "../yard.js";
import { STEP } from "./fight.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const DIR = "./assets/chars/";
export async function loadCast(names) {
  const chars = {}, files = {};
  await Promise.all(names.map(async (n) => { chars[n] = await (await fetch(`${DIR}${n}.json`)).json(); files[n] = await loader.loadAsync(`${DIR}${n}.glb`); }));
  return { chars, files };
}
const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export function buildBodies(scene, files) {
  const all = new Map();
  function body(f) {
    let b = all.get(f.id);
    if (b) return b;
    b = makeBody(files[f.char.name], f, scene);
    b.mats = [];
    b.group.traverse((o) => { if (o.isMesh) { readable(o.material, f.team === "player" ? 2.7 : f.def.lift ?? (f.def.tint ? 3 : 2.6)); b.mats.push(o.material); } });
    b.was = { x: f.x, y: f.y, t: f.t, yaw: f.yaw, clip: f.clip };
    all.set(f.id, b);
    return b;
  }
  return {
    body,
    /** Before a step of the fight: where everybody is now. */
    note(sim) { for (const f of sim.fighters) { const b = body(f); b.was = { x: f.x, y: f.y, t: f.t, yaw: f.yaw, clip: f.clip }; } },
    /** k: how far between the last step and the next, 0 to 1. */
    draw(sim, dt, k) {
      const live = new Set();
      for (const f of sim.fighters) {
        live.add(f.id);
        const b = body(f), w = b.was, x = w.x + (f.x - w.x) * k, y = w.y + (f.y - w.y) * k;
        // the dead sink away; what has no way to climb out of the ground comes up through it
        const sink = f.state === "dead" ? Math.max(0, f.t - f.char.clips[f.clip].duration - 0.6) * 0.5 : 0;
        b.group.position.set(x, height(x, -y) - sink, -y);
        const same = w.clip === f.clip && f.t >= w.t;
        b.draw(dt, { t: same ? w.t + (f.t - w.t) * k : f.t, yaw: turn(w.yaw, f.yaw, k) });
        const cold = f.slow > 0 ? 1 : 0, sick = f.venom > 0 ? 1 : 0;
        for (const m of b.mats) m.emissiveIntensity *= 0.3;                 // the flash of a blow, meant for a daylight scene
        for (const m of b.mats) if (m.emissiveIntensity < 0.12 && (cold || sick)) { m.emissive.setRGB(sick && !cold ? 0.25 : 0.2, cold ? 0.42 : 0.7, cold ? 0.85 : 0.12); m.emissiveIntensity = 0.07; } else m.emissive.setRGB(1, 1, 1);
      }
      for (const [id, b] of all) if (!live.has(id)) { b.remove(); b.group.traverse((o) => o.skeleton?.dispose()); all.delete(id); }      // materials stay: letting go of the last one would unmake its shader
    },
    clear() { for (const b of all.values()) b.remove(); all.clear(); },
    STEP,
  };
}
