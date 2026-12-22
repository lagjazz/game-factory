// Where a fighter is drawn between simulation steps (main.js passes how far the clock is into the next step, 0..1).
// sim.step keeps each fighter's place before the step in f.was.

const JUMP = 1.5; // metres in one step: further than anyone moves, so a teleport (a checkpoint, a spawn), not a blend

/** [x, y, z] of fighter f at fraction k (0..1) of the way from its last step to this one. */
export function drawnAt(f, k) {
  const w = f.was;
  if (!w || Math.hypot(f.x - w[0], f.y - w[1], f.z - w[2]) > JUMP) return [f.x, f.y, f.z];
  return [w[0] + (f.x - w[0]) * k, w[1] + (f.y - w[1]) * k, w[2] + (f.z - w[2]) * k];
}

const TURN = Math.PI * 2;

/** How far into its clip fighter f is drawn at fraction k of the step. The pose has to flow with the place: moved 180
 *  times a second but posed 60 times, a body glides while its limbs jerk. step: seconds a step lasts. */
export function clipTimeAt(f, k, step = 1 / 60) {
  if (k >= 1) return f.t;
  const ran = f.wasClip === f.clip && f.t >= f.wasT ? f.t - f.wasT : Math.min(f.t, step); // a new clip, or a loop begun again
  return f.t - (1 - k) * ran;
}

/** Which way f faces, likewise: the short way round. */
export function yawAt(f, k) {
  if (k >= 1 || f.wasYaw == null) return f.yaw;
  const d = f.yaw - f.wasYaw;
  return f.yaw - (1 - k) * (d - TURN * Math.round(d / TURN));
}
