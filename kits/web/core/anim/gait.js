// What a walk or run clip really does with its feet, measured from the clip itself when a character loads:
// which frames each foot is planted, how fast the clip carries the body over the ground, and where its step
// cycle starts. Replaces guessed speeds, so the legs play exactly as fast as the soldier moves, and lets the
// game switch clips in step and pin planted feet (footlock.js). After Daniel Holden's Motion-Matching demo
// (github.com/orangeduck/Motion-Matching, MIT): contacts from the data, not hand-marked.
import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";

export const FEET = ["LeftFoot", "RightFoot"];
const RATE = 60; // samples a second
const BAND = 0.035; // metres above its lowest a foot may be and still count as planted

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
};

/** The bone whose name ends with `name` (Mixamo rigs may prefix "mixamorig:"). */
export function boneOf(root, name) {
  let found = null;
  root.traverse((o) => {
    if (!found && o.isBone && (o.name === name || o.name.endsWith(name) || o.name.endsWith(`:${name}`))) found = o;
  });
  return found;
}

/**
 * Pure: a clip's samples -> its gait. tracks: {dt, hips: [[x,y,z]], feet: [[[x,y,z]] per foot]}, y up, in the
 * model's frame. Returns {contacts: [bool[] per foot], speed: m/s over the ground, dir: [x, z] unit way of
 * travel in the model's frame, start: seconds into the clip where the first foot (FEET[0]) plants}.
 */
export function analyseGait(tracks) {
  const { dt, hips, feet } = tracks;
  const n = hips.length;
  let contacts = feet.map((f) => {
    const low = Math.min(...f.map((p) => p[1]));
    return f.map((p) => p[1] < low + BAND);
  });
  let way = travel(hips, feet, contacts, dt);
  // a foot can stay low and still be swinging (a limp drags it): planted means low AND still on the ground,
  // where its motion against the hips is the body's motion over the ground, backwards
  if (way.speed > 0) {
    const most = Math.max(0.35, 0.4 * way.speed); // m/s a planted foot may seem to move over the ground
    const ground = (f, i) => {
      const j = (i + 1) % n;
      const a = j === 0 ? i - 1 : i; // the wrap may jump: use the frame before instead
      const b = a + 1;
      return Math.hypot(
        (f[b][0] - f[a][0] - (hips[b][0] - hips[a][0])) / dt + way.speed * way.dir[0],
        (f[b][2] - f[a][2] - (hips[b][2] - hips[a][2])) / dt + way.speed * way.dir[1],
      );
    };
    const still = contacts.map((c, k) => c.map((on, i) => on && ground(feet[k], i) < most));
    if (still.every((c) => c.some(Boolean))) {
      contacts = still;
      way = travel(hips, feet, contacts, dt);
    }
  }
  const { speed, dir } = way;
  const first = contacts[0];
  let start = 0;
  for (let i = 0; i < n; i += 1) {
    if (first[i] && !first[(i - 1 + n) % n]) {
      start = i * dt;
      break;
    }
  }
  return { contacts, speed, dir, start, duration: n * dt };
}

// How fast and which way the body goes over the ground while feet are planted: the hips' motion less the planted
// foot's (an in-place clip slides the planted foot back; a root-motion clip moves the hips on)
function travel(hips, feet, contacts, dt) {
  const n = hips.length;
  const vs = [];
  for (let i = 0; i + 1 < n; i += 1) {
    const j = i + 1;
    feet.forEach((f, k) => {
      if (!contacts[k][i] || !contacts[k][j]) return;
      vs.push([(hips[j][0] - hips[i][0] - (f[j][0] - f[i][0])) / dt, (hips[j][2] - hips[i][2] - (f[j][2] - f[i][2])) / dt]);
    });
  }
  const sx = vs.reduce((a, v) => a + v[0], 0);
  const sz = vs.reduce((a, v) => a + v[1], 0);
  const len = Math.hypot(sx, sz) || 1;
  return { speed: median(vs.map(([x, z]) => Math.hypot(x, z))), dir: [sx / len, sz / len] };
}

/** Whether each foot is planted at time t of a clip with this gait. */
export function plantedAt(gait, t) {
  const n = gait.contacts[0].length;
  const i = Math.floor((((t % gait.duration) + gait.duration) % gait.duration) / (gait.duration / n)) % n;
  return gait.contacts.map((c) => c[i]);
}

/** How far through its step cycle (0..1) a clip is at time t, counted from its first plant. */
export const phaseAt = (gait, t) => ((((t - gait.start) / gait.duration) % 1) + 1) % 1;

/** The time in a clip that is at this phase of its step cycle. */
export const timeAt = (gait, phase) => (gait.start + phase * gait.duration) % gait.duration;

/** Sample a clip on a private copy of the character: its hips and feet, in the model's frame. */
export function trackClip(scene, clip) {
  const body = clone(scene);
  body.position.set(0, 0, 0);
  body.quaternion.identity();
  body.scale.setScalar(1);
  const hips = boneOf(body, "Hips");
  const feet = FEET.map((f) => boneOf(body, f));
  if (!hips || feet.some((f) => !f)) return null;
  const mixer = new THREE.AnimationMixer(body);
  mixer.clipAction(clip).play();
  const n = Math.max(8, Math.round(clip.duration * RATE));
  const dt = clip.duration / n;
  const at = (o) => o.getWorldPosition(new THREE.Vector3()).toArray();
  const out = { dt, hips: [], feet: feet.map(() => []) };
  for (let i = 0; i < n; i += 1) {
    mixer.setTime(i * dt);
    body.updateMatrixWorld(true);
    out.hips.push(at(hips));
    feet.forEach((f, k) => out.feet[k].push(at(f)));
  }
  mixer.stopAllAction();
  return out;
}

const STEPS = /^(arm_|dual_)?(walk|run|crouch_walk|crouch_back|crouch_left|crouch_right)/;

/** The gait of every clip of a character that walks: {clip name: gait}. */
export function gaitsOf(kit) {
  const out = {};
  for (const clip of kit.animations) {
    if (!STEPS.test(clip.name)) continue;
    const tracks = trackClip(kit.scene, clip);
    if (tracks) out[clip.name] = analyseGait(tracks);
  }
  return out;
}
