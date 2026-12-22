// The street's people drawn (crowdplan.js says what they do): low models on one skeleton per kind, motions shared.
// Only the nearest MOST to the camera's focus are shown and animated.
import * as THREE from "three";
import { lift } from "./ground.js";

import { clone } from "three/addons/utils/SkeletonUtils.js";
import { gltf } from "../three/environment.js";
import { makePeople, setOf, stepPeople } from "./crowdplan.js";

const FAR_SIDE = 9.5; // metres across: people beyond a canal cast no shadow of their own

const DIR = "./assets/crowd/";
const MOST = 18; // unless the arena says (seen)
const SHADED = 6.5; // metres from the middle of the picture within which people throw a shadow
const FAR = 21; // metres along the street beyond which nobody is drawn
const FADE = 0.25;

const CM = 100; // the motions' root is in metres, the models' in centimetres under a node scaled to match

/** A clip that walks off comes back to where it began: the drift between its first and last frame is taken out. */
function inPlace(clip) {
  const c = clip.clone();
  c.tracks = c.tracks.filter((t) => !t.name.endsWith(".scale") && !/Footsteps/.test(t.name));
  for (const t of c.tracks) {
    if (!t.name.endsWith(".position")) continue;
    const n = t.times.length;
    const v = t.values;
    if (/^Bip01\.position$/.test(t.name)) for (let i = 0; i < v.length; i++) v[i] *= CM;
    const drift = [0, 1, 2].map((k) => v[(n - 1) * 3 + k] - v[k]);
    if (Math.hypot(...drift) < 1e-4) continue;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] -= drift[k] * (t.times[i] / t.times[n - 1]);
  }
  return c;
}

export async function makeCrowd(scene, rows, { mobile = false, most: seen = MOST } = {}) {
  if (!rows?.length) return null;
  const names = [...new Set(rows.map((r) => r.who))];
  const sets = [...new Set(names.map(setOf))];
  const models = {};
  const clips = {};
  await Promise.all([
    ...names.map(async (n) => (models[n] = (await gltf.loadAsync(`${DIR}${n}.glb`)).scene)),
    ...sets.map(async (s) => (clips[s] = Object.fromEntries((await gltf.loadAsync(`${DIR}clips_${s}.glb`)).animations.map((a) => [a.name, inPlace(a)])))),
  ]);
  const people = makePeople(rows);
  const most = mobile ? 10 : seen;
  const bodies = people.map((p) => {
    const group = new THREE.Group();
    const model = clone(models[p.who]);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      o.material.envMapIntensity = 0.9;
    });
    group.add(model);
    group.scale.setScalar(0.94 + ((p.i * 37) % 13) / 100); // no two quite the same height
    group.visible = false;
    scene.add(group);
    const mixer = new THREE.AnimationMixer(model);
    const skins = [];
    model.traverse((o) => o.isMesh && skins.push(o));
    return { group, skins, mixer, playing: null, name: null, late: 0 };
  });
  const play = (p, b) => {
    const clip = clips[p.set][p.clip] ?? clips[p.set].idle1;
    if (b.name === p.clip) return;
    const next = b.mixer.clipAction(clip);
    next.reset().play();
    next.time = (p.i * 0.37) % clip.duration;
    if (b.playing) next.crossFadeFrom(b.playing, FADE, false);
    b.playing = next;
    b.name = p.clip;
  };
  let cheer = 0;
  let tick = 0;
  return {
    people,
    bodies,
    /** A blow worth a shout: 0..1. */
    cheer(k) {
      cheer = Math.max(cheer, k);
    },
    draw(dt, focus, sim) {
      tick++;
      const p = sim.player;
      const foes = sim.fighters.filter((f) => f.team === "enemy" && f.state !== "ko" && !f.memory?.asleep);
      const fight = p && foes.length ? { x: p.x, y: p.y, fighters: [p, ...foes] } : null;
      stepPeople(people, { fight, scene: !!sim.scene, cheer }, dt);
      cheer = 0;
      const shown = people.map((q) => [Math.abs(q.x - focus.x), q]).filter(([d]) => d < FAR).sort((a, b) => a[0] - b[0]).slice(0, most);
      const on = new Set(shown.map(([, q]) => q.i));
      for (const q of people) {
        const b = bodies[q.i];
        b.group.visible = on.has(q.i);
        // out of sight, out of the scene: two hundred skeletons would be worked out every frame for nobody
        if (!b.group.visible) {
          if (b.group.parent) scene.remove(b.group);
          continue;
        }
        if (!b.group.parent) scene.add(b.group);
        b.group.position.set(q.x, lift(q.x, q.y), -q.y);
        b.group.rotation.y = q.yaw; // the models look along +x at rest
        for (const m of b.skins) m.castShadow = Math.abs(q.x - focus.x) < SHADED && Math.abs(q.y + focus.z) < FAR_SIDE;
        play(q, b);
        b.late += dt;
        if (Math.abs(q.x - focus.x) > 11 && (tick + q.i) % 2) continue; // the far ones move at half the rate
        b.mixer.update(b.late);
        b.late = 0;
      }
    },
    /** Everyone on screen for the shader warm-up; returns what puts them back. */
    stand() {
      const was = bodies.map((b) => b.group.visible);
      bodies.forEach((b, i) => {
        b.group.visible = i < 3;
        if (i < 3) scene.add(b.group);
      });
      return () => bodies.forEach((b, i) => (b.group.visible = was[i]));
    },
  };
}
