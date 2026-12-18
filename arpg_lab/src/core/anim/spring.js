// Critically damped springs, after Daniel Holden's spring.h (github.com/orangeduck/Motion-Matching, MIT):
// exact for any time step, so a slow frame never makes them overshoot. Pure, so they can be tested.

const LN2 = Math.LN2;

/** A fast, close stand-in for Math.exp(-x) for x >= 0. */
export const negexp = (x) => 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

/** The damping of a spring that closes half its gap every `halflife` seconds. */
export const damping = (halflife) => (4 * LN2) / (halflife + 1e-5);

/** Move x toward goal, closing half the gap every halflife seconds. */
export const damper = (x, goal, halflife, dt) => x + (goal - x) * (1 - negexp((LN2 * dt) / (halflife + 1e-5)));

/**
 * One step of a spring that pulls an offset x (moving at v) back to 0 and stops there without overshooting.
 * Works per number; call it once per component. Returns [x, v].
 */
export function decay(x, v, halflife, dt) {
  const y = damping(halflife) / 2;
  const j1 = v + x * y;
  const e = negexp(y * dt);
  return [e * (x + j1 * dt), e * (v - j1 * y * dt)];
}

/** decay() for every component of a vector (an array), in place. */
export function decayAll(x, v, halflife, dt) {
  for (let i = 0; i < x.length; i += 1) [x[i], v[i]] = decay(x[i], v[i], halflife, dt);
}

/** A unit quaternion [x, y, z, w] as a rotation vector (axis * angle), taking the short way round. */
export function quatToVec([x, y, z, w]) {
  if (w < 0) [x, y, z, w] = [-x, -y, -z, -w];
  const s = Math.hypot(x, y, z);
  if (s < 1e-8) return [2 * x, 2 * y, 2 * z];
  const angle = 2 * Math.atan2(s, w);
  return [(x / s) * angle, (y / s) * angle, (z / s) * angle];
}

/** A rotation vector back to a unit quaternion [x, y, z, w]. */
export function vecToQuat([x, y, z]) {
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-8) return [x / 2, y / 2, z / 2, 1];
  const s = Math.sin(angle / 2) / angle;
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
}
