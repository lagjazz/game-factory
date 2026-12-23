// The rigged machines (game.mechs, gf mech) on the field: striders, diggers, winged guards, walking guns, drones. Each unit
// whose def names a "mech" is a copy of one, its clip chosen by what it does. Do not edit: change game.json instead.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { unitsIn } from "./roster.js";

const FAR = 40; // metres from the player: no farther are they animated
const FADE = 0.22;
const FULL = { strider: 4.2, burrower: 2.7, goliath: 5.6, warden: 4.2, smelter: 1.5, drone: 0.75, tracks: 2.3 }; // metres tall as baked
const STEP = { strider: 3.2, burrower: 3.4, goliath: 2.6, warden: 3.0, smelter: 1.0 }; // metres a second its walk clip covers

export async function loadMechs(game, base = "./assets/mechs/") {
  const names = new Set([...unitsIn(game)].map((n) => game.units[n].mech).filter(Boolean));
  for (const s of game.scenes ?? []) for (const a of s.actors ?? []) if (a.mech) names.add(a.mech);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return Object.fromEntries(await Promise.all([...names].map(async (n) => [n, await loader.loadAsync(`${base}${n}.glb`)])));
}

/** One machine: a copy of its model with its clips; play(name, rate, once). */
export function makeMech(kit, { tint = null, scale = 1 } = {}) {
  const g = new THREE.Group();
  const body = clone(kit.scene);
  body.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    if (tint) {
      o.material = o.material.clone();
      o.material.color.setRGB(...tint);
    }
  });
  body.scale.multiplyScalar(scale);
  g.add(body);
  const mixer = new THREE.AnimationMixer(body);
  const actions = Object.fromEntries(kit.animations.map((c) => [c.name, mixer.clipAction(c)]));
  let now = null;
  return {
    g, body, mixer, actions,
    has: (name) => Boolean(actions[name]),
    play(name, rate = 1, once = false) {
      const a = actions[name] ?? actions.idle;
      if (!a) return;
      a.timeScale = rate;
      if (a === now) return;
      a.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = once;
      a.fadeIn(FADE).play();
      now?.fadeOut(FADE);
      now = a;
    },
  };
}

/** The clip for what u does now: [name, rate, once]. */
export function moveOf(u, time, has) {
  if (!u.alive) return ["die", 1, true];
  if (u.stun > 0) return [has("off") ? "off" : "idle", 0.15];
  if (time - (u.stompAt ?? -9) < 1.2) return [has("hit") ? "hit" : has("jump") ? "jump" : "idle", has("hit") ? 1.6 : 0.8, true];
  if (has("up") && time - (u.upAt ?? -9) < 0.35) return ["up", 1, true];
  const speed = Math.hypot(u.vx, u.vy);
  if (speed > 0.3) {
    const off = Math.atan2(Math.sin(Math.atan2(u.vy, u.vx) - u.aimYaw), Math.cos(Math.atan2(u.vy, u.vx) - u.aimYaw));
    const rate = Math.max(0.5, Math.min(2.2, speed / ((STEP[u.def.mech] ?? 2.5) * (u.def.scale ?? 1))));
    if (Math.abs(off) > 2.3 && has("back")) return ["back", rate];
    if (off > 0.8 && has("left")) return ["left", rate];
    if (off < -0.8 && has("right")) return ["right", rate];
    return ["walk", rate];
  }
  if (has("cast") && u.arts && time - u.firedAt > 1 && u.brain?.lockedAt != null) return ["cast", 1];
  return ["idle", 1];
}

/** A garden has taken it: glowing caps along its back. */
function overgrow(m, tall) {
  const cap = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const paints = [[0.4, 3.2, 1.8], [3.0, 0.9, 2.6], [0.7, 1.8, 4.0]].map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), toneMapped: false }));
  for (let i = 0; i < 14; i++) {
    const [a, r, s] = [i * 2.4, 0.25 + (i % 5) * 0.2, 0.1 + ((i * 7) % 5) * 0.05];
    const o = new THREE.Mesh(cap, paints[i % 3]);
    o.position.set(Math.cos(a) * r, tall * 0.42 + ((i * 3) % 4) * 0.07, Math.sin(a) * r);
    o.scale.set(s, s * 0.7, s);
    m.g.add(o);
  }
}

export function makeMechView(scene, kits, { lift, fx }) {
  const bodies = new Map(); // unit id -> machine
  const rides = new Map();
  let owed = 0;
  const make = (def) => {
    const m = makeMech(kits[def.mech], { tint: def.tint, scale: def.scale ?? 1 });
    m.tall = FULL[def.mech] * (def.scale ?? 1);
    if (def.grown) overgrow(m, m.tall);
    scene.add(m.g);
    return m;
  };
  return {
    bodies,
    /** Every kind once in the scene, for the warm-up (core/warm.js); returns what undoes it. */
    rehearse(game) {
      const all = [...unitsIn(game)].map((n) => game.units[n]).filter((d) => kits[d.mech]).map(make);
      return () => all.forEach((m) => scene.remove(m.g));
    },
    draw(sim, dt, shown, p = sim.player) {
      owed += dt;
      const puff = owed > 0.12;
      if (puff) owed = 0;
      const seen = new Set();
      for (const u of sim.units) {
        if (!kits[u.def.mech]) continue;
        seen.add(u.id);
        let m = bodies.get(u.id);
        if (m && m.of !== u.def.mech) (scene.remove(m.g), (m = null)); // the player has climbed out of one into another
        if (!m) bodies.set(u.id, (m = Object.assign(make(u.def), { of: u.def.mech })));
        const on = shown(u) && !u.dived && !u.spent;
        m.g.visible = on;
        if (!on) continue;
        const gone = u.alive ? 0 : sim.time - u.diedAt;
        const still = m.has("die");
        const fall = u.alive || still ? 0 : Math.min(1, gone * 1.4);
        const high = (u.def.fly ?? 0) * (1 - Math.min(1, gone * 1.3) ** 2) + (u.def.fly && u.alive ? Math.sin(sim.time * 2.1 + u.id) * 0.14 : 0);
        m.g.position.set(u.x, lift(u.x, u.y) + high, -u.y);
        m.g.rotation.set(0, u.aimYaw + Math.PI / 2, 0);
        // felled: over backwards, away from the shot; hit: a jolt; stunned: it shivers
        if (fall && !u.def.fly) m.g.rotateX(-1.35 * fall * fall);
        if (u.def.fly) (m.g.rotateX(u.moving ? 0.16 : 0), m.g.rotateZ(gone * 5));
        const jolt = Math.max(0, 1 - (sim.time - u.hurtAt) * 9) * 0.02;
        m.body.position.set(u.stun > 0 ? (Math.random() - 0.5) * 0.05 : 0, 0, 0);
        m.body.rotation.x = jolt;
        const kick = Math.max(0, 1 - (sim.time - u.firedAt) * 8);
        m.body.position.z = -kick * 0.03 * (u.def.scale ?? 1);
        if (Math.hypot(u.x - p.x, u.y - p.y) < FAR) {
          m.play(...moveOf(u, sim.time, m.has));
          m.mixer.update(dt);
        }
        if (puff && !u.alive && gone < 6) fx.burn(u.x + (Math.random() - 0.5) * u.r, u.y + (Math.random() - 0.5) * u.r, 0.5, 0.5 + u.r * 0.4);
        if (puff && u.stun > 0) fx.hit([u.x + (Math.random() - 0.5) * u.r, u.y + (Math.random() - 0.5) * u.r, m.tall * 0.5], "vehicle");
      }
      for (const [id, m] of bodies) if (!seen.has(id)) (scene.remove(m.g), bodies.delete(id));
      // machines standing empty, waiting for someone to climb in
      for (const r of sim.rides) {
        const def = sim.unitDef(r.unit);
        if (!kits[def.mech]) continue;
        if (!rides.has(r)) rides.set(r, make(def));
        const m = rides.get(r);
        m.g.visible = !r.by && !r.gone;
        m.g.position.set(r.x, lift(r.x, r.y), -r.y);
        m.g.rotation.y = r.yaw + Math.PI / 2;
        m.play(m.has("off") ? "off" : "idle", 0.5);
        if (m.g.visible && Math.hypot(r.x - p.x, r.y - p.y) < FAR) m.mixer.update(dt);
      }
      for (const [r, m] of rides) if (!sim.rides.includes(r)) (scene.remove(m.g), rides.delete(r));
    },
    clear() {
      for (const m of [...bodies.values(), ...rides.values()]) scene.remove(m.g);
      bodies.clear();
      rides.clear();
    },
  };
}
