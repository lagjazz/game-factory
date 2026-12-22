// Inertialization (Daniel Holden, github.com/orangeduck/Motion-Matching, MIT; after David Bollo's GDC 2016
// talk): switch clips at once, then fade out the jump between the old pose and the new with a spring. Unlike
// a cross-fade it never averages two clips, so feet from two step cycles are never mixed into a skate, and the
// new clip is in charge from its first frame.
import { decayAll, quatToVec, vecToQuat } from "./spring.js";

const HALFLIFE = 0.1; // seconds for half the jump to fade

const mulQ = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const invQ = (q) => [-q[0], -q[1], -q[2], q[3]];

/**
 * One character's inertializer over its bones (THREE.Object3D with .quaternion and .position). Each frame:
 * mix(mixer, dt) (not mixer.update), then apply(dt). Call jump() just before the frame in which the clip changes.
 */
export class Inertia {
  constructor(bones, { halflife = HALFLIFE, moved = [] } = {}) {
    this.bones = bones;
    this.halflife = halflife;
    this.moved = new Set(moved); // bones whose position is animated too (the hips)
    const n = bones.length;
    this.off = Array.from({ length: n }, () => [0, 0, 0]);
    this.vel = Array.from({ length: n }, () => [0, 0, 0]);
    this.offP = Array.from({ length: n }, () => [0, 0, 0]);
    this.velP = Array.from({ length: n }, () => [0, 0, 0]);
    this.shown = null; // the pose shown last frame and the one before: [quats, positions]
    this.before = null;
    this.lastDt = 1 / 60;
    this.pending = false;
    this.clip = null; // each bone as the clip left it last frame, before anything was added on top
  }

  /** mixer.update(dt) for this body: use it in place of calling the mixer. three's mixer writes a bone only when the clip's value changed, so on a screen
   * faster than the game's steps (180 Hz against 60) a bone would keep last frame's drawn pose, offsets, leg turns
   * and foot fixes included, and get them all again on top: bodies flew off and limbs spun. Put the clip's pose back
   * first, so what the mixer leaves alone is the clip's, and only the clip's. */
  mix(mixer, dt) {
    if (this.clip) {
      const [qs, ps] = this.clip;
      this.bones.forEach((b, i) => {
        b.quaternion.fromArray(qs[i]);
        b.position.fromArray(ps[i]);
      });
    }
    mixer.update(dt);
    this.clip = [this.bones.map((b) => b.quaternion.toArray()), this.bones.map((b) => b.position.toArray())];
  }

  /** The clip changes this frame: fade out the difference from what was on screen; halflife: how fast, from now on. */
  jump(halflife = this.halflife) {
    this.halflife = halflife;
    this.pending = true;
  }

  /** The body now faces another way, and bone (its root) turns back by q (THREE.Quaternion, in the bone's parent) to stay
   * where it was: turn what was on screen too, or the fade would spin the body round. */
  turn(bone, q) {
    const i = this.bones.indexOf(bone);
    const by = q.toArray();
    for (const pose of [this.shown, this.before]) {
      if (!pose || i < 0) continue;
      pose[0][i] = mulQ(by, pose[0][i]);
      const [x, y, z] = pose[1][i];
      pose[1][i] = mulQ(mulQ(by, [x, y, z, 0]), invQ(by)).slice(0, 3);
    }
  }

  apply(dt) {
    const { bones } = this;
    dt = Math.max(dt, 1e-4); // two frames at one timestamp: no speed from a zero step
    if (this.pending && this.shown) this.capture(dt);
    this.pending = false;
    const before = this.shown;
    const shown = [[], []];
    bones.forEach((b, i) => {
      decayAll(this.off[i], this.vel[i], this.halflife, dt);
      const q = mulQ(vecToQuat(this.off[i]), b.quaternion.toArray());
      b.quaternion.fromArray(q).normalize();
      shown[0].push(b.quaternion.toArray());
      if (this.moved.has(b)) {
        decayAll(this.offP[i], this.velP[i], this.halflife, dt);
        b.position.set(b.position.x + this.offP[i][0], b.position.y + this.offP[i][1], b.position.z + this.offP[i][2]);
      }
      shown[1].push(b.position.toArray());
    });
    this.before = before;
    this.shown = shown;
    this.lastDt = dt;
  }

  /** New offsets: what was shown, carried on one frame at its own speed, against the new clip's pose. */
  capture(dt) {
    const [q1, p1] = this.shown;
    const [q0, p0] = this.before ?? this.shown;
    this.bones.forEach((b, i) => {
      const w = quatToVec(mulQ(q1[i], invQ(q0[i]))).map((x) => x / this.lastDt);
      const src = mulQ(vecToQuat(w.map((x) => x * dt)), q1[i]);
      this.off[i] = quatToVec(mulQ(src, invQ(b.quaternion.toArray())));
      this.vel[i] = w;
      if (this.moved.has(b)) {
        const v = p1[i].map((x, k) => (x - p0[i][k]) / this.lastDt);
        this.offP[i] = p1[i].map((x, k) => x + v[k] * dt - b.position.getComponent(k));
        this.velP[i] = v;
      }
    });
  }
}
