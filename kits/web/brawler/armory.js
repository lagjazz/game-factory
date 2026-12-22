// The things of arms.js in the picture: lying on the street, or in the right fist of whoever took them. A few copies of
// each kind stand ready, so nothing is loaded or built mid-fight. A model lies along +z, the fist at its origin.
import * as THREE from "three";
import { ARMS, aimed, setOf } from "./arms.js";
import { stand } from "./ground.js";
import { up } from "./umbrella.js";
import { gltf } from "../three/environment.js";

const COPIES = 6;
const SEEN = 22; // metres from the hero within which one lying about is drawn
const REST = { bench: 0.17, umbrella: 0.06 }; // metres its middle lies above the street
const Z = new THREE.Vector3(0, 0, 1);

/** The right or left hand of a body, the root of its middle finger, and the turn that lays +z along the closed fist, tip toward
 *  the thumb. The models rest in a T-pose, palms down, facing +z: there the thumb points where the body faces. */
function gripOf(group, side) {
  let hand = null;
  let skin = null;
  group.traverse((o) => {
    if (o.isBone && o.name.endsWith(`${side}Hand`)) hand ??= o;
    if (o.isSkinnedMesh) skin ??= o;
  });
  if (!hand || !skin) return null;
  const rest = skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(hand)];
  const turn = new THREE.Quaternion();
  if (rest) turn.setFromUnitVectors(Z, Z.clone().transformDirection(rest));
  return { hand, finger: hand.children.find((b) => /Middle1$/.test(b.name)) ?? hand, turn };
}

/** Only a weapon in someone's hands throws a shadow: one lying flat is on it. */
function shade(g, on) {
  if (g.userData.shade === on) return;
  g.userData.shade = on;
  g.traverse((o) => o.isMesh && (o.castShadow = on));
}

export async function makeArmory(scene, models) {
  const pools = {};
  await Promise.all(Object.entries(models ?? {}).map(async ([kind, url]) => {
    const root = (await gltf.loadAsync(url)).scene;
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.receiveShadow = true;
      o.material.side = THREE.FrontSide; // closed shapes; two-sided ones want a shadow shader of their own, built mid-fight
    });
    pools[kind] = Array.from({ length: COPIES }, () => {
      const g = new THREE.Group();
      g.add(root.clone(true));
      g.visible = false;
      shade(g, true); // so the warm-up builds what a held one needs
      scene.add(g);
      return g;
    });
  }));
  const grips = new Map(); // body group -> its grip
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const ahead = new THREE.Quaternion();
  return {
    pools,
    /** After the bodies are posed: every weapon where it is now. */
    draw(sim, bodies) {
      const used = {};
      const next = (of) => {
        const kind = ARMS[of]?.looks ?? of;
        return pools[kind]?.[(used[kind] = (used[kind] ?? -1) + 1)];
      };
      const hero = sim.player;
      const far = (it) => (hero ? Math.abs(it.x - hero.x) : 0);
      // those in hands first: they must never go without; then what lies nearest
      this.held(sim, bodies, next);
      for (const it of [...(sim.arms ?? [])].filter((it) => far(it) < SEEN).sort((p, q) => far(p) - far(q))) {
        const g = next(it.kind);
        if (!g) continue;
        g.visible = true;
        shade(g, false);
        g.position.copy(stand(it.x, it.y, REST[it.kind] ?? 0.035));
        g.quaternion.setFromUnitVectors(Z, b.set(Math.cos(it.yaw), 0, -Math.sin(it.yaw)));
      }
      for (const [kind, pool] of Object.entries(pools)) for (let i = (used[kind] ?? -1) + 1; i < pool.length; i++) pool[i].visible = false;
    },
    held(sim, bodies, next) {
      for (const f of sim.fighters) {
        const open = ARMS[f.arm?.kind]?.shield && (up(f) || f.gliding); // ironbrella.js draws it open
        const body = f.arm && !f.drowned && !open ? bodies.get(f.id) : null;
        if (!body) continue;
        if (!grips.has(body.group)) grips.set(body.group, ["Right", "Left"].map((side) => gripOf(body.group, side)));
        body.group.updateMatrixWorld(true);
        for (const grip of grips.get(body.group).slice(0, ARMS[f.arm.kind].pair && setOf(f, f.arm.kind) !== "arm" ? 2 : 1)) {
          const g = grip && next(f.arm.kind);
          if (!g) continue;
          g.visible = true;
          shade(g, true);
          grip.hand.getWorldPosition(a);
          g.position.copy(grip.finger.getWorldPosition(b)).lerp(a, 0.4);
          grip.hand.getWorldQuaternion(g.quaternion).multiply(grip.turn);
          const level = aimed(f);
          if (level) g.quaternion.slerp(ahead.setFromUnitVectors(Z, b.set(Math.cos(f.yaw), 0.04, -Math.sin(f.yaw)).normalize()), level);
        }
      }
    },
    /** For the warm-up: one of each as if held, so its shadow's shader is built too. */
    stand() {
      for (const pool of Object.values(pools)) shade(pool[0], true);
    },
    drop(group) {
      grips.delete(group);
    },
  };
}
