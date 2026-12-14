// Real soldiers: a scanned, rigged character (gf rigify-mixamo, baked by gf web-char with "hold": "gun") per unit
// that names one in game.json, its clips picked from what it does (moves.js), the gun in its hands swapped for the
// one it carries now. Do not edit: change game.json instead.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { feel } from "./feel.js";
import { pickMove } from "./moves.js";

const FADE = 0.18; // seconds one clip takes to blend into the next
const THROWING = 0.6; // seconds of the throw clip after a grenade leaves the hand

/** The characters and gun models the game names: {kits: {char: gltf}, guns: {weapon: scene}}. */
export async function loadTroops(game, base = "./assets/") {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const chars = [...new Set(Object.values(game.units).map((u) => u.char).filter(Boolean))];
  const kits = Object.fromEntries(await Promise.all(chars.map(async (c) => [c, await loader.loadAsync(`${base}chars/${c}.glb`)])));
  const guns = {};
  for (const [name, w] of Object.entries(game.weapons)) if (w.model) guns[name] = (await loader.loadAsync(base + w.model)).scene;
  return { kits, guns };
}

/** One soldier on the field. u: the sim's unit. */
const TIPS = new WeakMap(); // a gun model -> its muzzle, in the model's own frame
/** The muzzle of a gun model held with its barrel along +Y (gf gun-prep): the middle of its farthest few centimetres. */
export function tipOf(gun) {
  const key = gun.userData.tipOf ?? gun;
  if (TIPS.has(key)) return TIPS.get(key);
  const pts = [];
  const p = new THREE.Vector3();
  gun.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(gun.matrixWorld).invert();
  gun.traverse((o) => {
    const pos = o.isMesh && o.geometry.attributes.position;
    if (!pos) return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < pos.count; i += 1) pts.push(p.fromBufferAttribute(pos, i).applyMatrix4(m).toArray());
  });
  const far = Math.max(...pts.map((q) => q[1]), 0);
  const near = pts.filter((q) => q[1] > far - 0.03);
  const tip = near.length ? new THREE.Vector3(near.reduce((a, q) => a + q[0], 0) / near.length, far, near.reduce((a, q) => a + q[2], 0) / near.length) : new THREE.Vector3(0, 0.5, 0);
  TIPS.set(key, tip);
  return tip;
}

export function makeTroop(scene, kit, guns, u) {
  const g = new THREE.Group();
  const body = clone(kit.scene);
  body.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false; // a skinned body's box is its rest pose: it would vanish while it lies dead
    }
  });
  g.add(body);
  scene.add(g);
  const mixer = new THREE.AnimationMixer(body);
  const actions = Object.fromEntries(kit.animations.map((c) => [c.name, mixer.clipAction(c)]));
  // the gun: a holder where the baked one is, holding the baked one or the model of the gun carried now
  const baked = body.getObjectByName("weapon");
  const holder = new THREE.Group();
  if (baked) {
    holder.position.copy(baked.position);
    holder.quaternion.copy(baked.quaternion);
    baked.parent.add(holder);
    baked.position.set(0, 0, 0);
    baked.quaternion.identity();
    holder.add(baked);
  }
  const rest = holder.position.clone();
  let held = null;
  let now = null;
  let fell = 0;

  function play(move) {
    const a = actions[move.clip] ?? actions.idle;
    if (!a) return;
    a.timeScale = move.rate;
    if (a === now) return;
    a.reset();
    a.setLoop(move.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !move.loop;
    a.play();
    if (now) a.crossFadeFrom(now, FADE, false);
    now = a;
  }

  function hold(name) {
    if (!baked || name === held) return;
    held = name;
    holder.clear();
    const model = guns[name] ? guns[name].clone() : baked;
    if (guns[name]) model.userData.tipOf = guns[name]; // every copy of a gun shares one muzzle
    holder.add(model);
  }

  return {
    g,
    /** Where the bullets leave the gun in its hands, in the world: into out. Null without a gun. */
    muzzle(out) {
      const gun = holder.children[0];
      if (!gun) return null;
      holder.updateWorldMatrix(true, false);
      return holder.localToWorld(out.copy(tipOf(gun)));
    },
    draw(sim, dt, lift) {
      const st = sim.stance(u);
      const speed = Math.hypot(u.vx, u.vy);
      const gun = u.guns?.[u.gun];
      hold(gun?.name);
      const facing = u.alive ? u.aimYaw : u.fallYaw + Math.PI; // dead: faced the shot, falls away from it
      play(pickMove({
        alive: u.alive, crouching: st === "crouch", rolling: u.roll > 0, moving: u.moving, speed,
        moveYaw: Math.atan2(u.vy, u.vx), aimYaw: u.aimYaw, reloading: u.reload > 0,
        throwing: (u.throwCool ?? 0) > 1 - THROWING, firing: sim.time - u.firedAt < 0.35,
        ready: u.side === "us" || u.alert || u.aware > 0.35, hurt: u.flinch > 0, fromFront: false,
      }));
      mixer.update(dt);
      g.position.set(u.x, lift(u.x, u.y), -u.y);
      g.rotation.y = facing + Math.PI / 2; // the model looks down +Z; the game's yaw 0 is +x
      if (!u.alive) {
        fell = Math.min(1, fell + dt * 3);
        const slide = Math.sin(fell * Math.PI * 0.5) * 0.7; // thrown back the way the killing shot pushed
        g.position.x += Math.cos(u.fallYaw) * slide;
        g.position.z -= Math.sin(u.fallYaw) * slide;
      } else fell = 0;
      g.scale.setScalar(sim.time - u.hurtAt < 0.07 ? 1.05 : 1);
      // each shot slides the gun back along the barrel (+Y in the hand's frame, as glTF has it)
      if (gun) {
        const handle = feel(gun.w);
        const k = Math.max(0, 1 - (sim.time - u.firedAt) * (handle.back > 0.09 ? 6 : 14));
        holder.position.copy(rest);
        holder.translateY(-k * handle.back);
      }
    },
    remove() {
      scene.remove(g);
      mixer.stopAllAction();
    },
  };
}
