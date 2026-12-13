// How a gun feels in the hand, worked out from what it does (game.json needs no new keys): how hard it kicks the
// camera and the gun, how big its flash is, what case it throws out, and whether the action is worked after
// each shot. Also the flight of a spent case: out to the right, a bounce or two, then still on the ground.
// Pure: no three.js, so it can be tested.

const GRAVITY = 9.8;

/** @param {{damage?: number, pellets?: number, rate?: number, splash?: number}} w */
export function feel(w) {
  const punch = (w.damage ?? 10) * (w.pellets ?? 1); // the whole shot
  if (w.splash) return { kick: 0.45, back: 0.12, flash: 1.6, casing: null, action: 0 };
  const shell = (w.pellets ?? 1) > 1;
  const big = !shell && (w.damage ?? 0) >= 60;
  return {
    kick: Math.min(0.6, 0.015 + punch * 0.0045), // metres the camera is pushed back
    back: Math.min(0.16, 0.03 + punch * 0.0011), // metres the gun slides back in the hands
    flash: Math.min(2, 0.7 + punch * 0.009),
    casing: shell ? "shell" : big ? "big" : "brass",
    action: shell ? 0.32 : big ? 0.45 : 0, // seconds after the shot that the pump or bolt is worked
  };
}

/**
 * A case leaving the gun at `at` ([x, y, height]: height counts from zero, as the ground does), aimed along yaw.
 * It goes out to the right, a little back and up.
 */
export function eject([x, y, z], yaw, kind, rnd = Math.random) {
  const right = yaw - Math.PI / 2;
  const out = (kind === "shell" ? 1.6 : 2.4) + rnd() * 0.8;
  const back = 0.3 + rnd() * 0.5;
  return {
    kind,
    x,
    y,
    z,
    vx: Math.cos(right) * out - Math.cos(yaw) * back,
    vy: Math.sin(right) * out - Math.sin(yaw) * back,
    vz: 1.6 + rnd() * 1.2,
    spin: 14 + rnd() * 14,
    turn: rnd() * Math.PI * 2,
    yaw: yaw + (rnd() - 0.5),
    rest: false,
    bounced: false,
    bounces: 0,
  };
}

/** One step of a flying case; a new case is returned. groundAt(x, y) is the height of the ground. */
export function flyCasing(c, dt, groundAt) {
  if (c.rest) return { ...c, bounced: false };
  let { x, y, z, vx, vy, vz, turn, spin, bounces } = c;
  vz -= GRAVITY * dt;
  x += vx * dt;
  y += vy * dt;
  z += vz * dt;
  turn += spin * dt;
  const floor = groundAt(x, y);
  if (z > floor) return { ...c, x, y, z, vx, vy, vz, turn, bounced: false };
  if (vz < -1.2 && bounces < 3) {
    // it rings off the ground and hops on, slower
    return { ...c, x, y, z: floor, vx: vx * 0.45, vy: vy * 0.45, vz: -vz * 0.32, spin: spin * 0.5, turn, bounced: true, bounces: bounces + 1 };
  }
  return { ...c, x, y, z: floor, vx: 0, vy: 0, vz: 0, spin: 0, turn: Math.round(turn / Math.PI) * Math.PI, rest: true, bounced: false };
}
