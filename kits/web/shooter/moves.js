// Which clip a soldier plays, from what he is doing: pure, so it can be tested. The body always faces the aim; the
// legs play the clip for the way he moves against it (ahead, back, to a side), as fast as he really goes.

const NATURAL = { walk: 1.4, run: 3.4, crouch: 1.3 }; // metres a second each clip walks in place
const WALKING = 1.9; // slower than this is a walk
const ONCE = new Set(["death", "death_front", "death_crouch", "roll", "grenade", "reload", "hurt"]);

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * @param {{alive: boolean, crouching: boolean, rolling: boolean, moving: boolean, speed: number, moveYaw: number,
 *   aimYaw: number, reloading: boolean, throwing: boolean, firing: boolean, ready: boolean, hurt: boolean,
 *   fromFront: boolean}} s
 * @returns {{clip: string, rate: number, loop: boolean}}
 */
export function pickMove(s) {
  const out = (clip, rate = 1) => ({ clip, rate, loop: !ONCE.has(clip) });
  if (!s.alive) return out(s.crouching ? "death_crouch" : s.fromFront ? "death_front" : "death");
  if (s.rolling) return out("roll", 1.3);
  if (s.throwing) return out("grenade", 1.4);
  if (s.moving) {
    const rel = wrap(s.moveYaw - s.aimYaw);
    const way = Math.abs(rel) < Math.PI / 4 ? "" : Math.abs(rel) > (3 * Math.PI) / 4 ? "_back" : rel > 0 ? "_left" : "_right";
    const gait = s.crouching ? "crouch" : s.speed < WALKING ? "walk" : "run";
    const clip = gait === "crouch" ? (way ? `crouch${way}` : "crouch_walk") : `${gait}${way}`;
    return out(clip, Math.max(0.6, Math.min(1.6, s.speed / NATURAL[gait])));
  }
  if (s.reloading) return out("reload", 1.2);
  if (s.hurt) return out("hurt", 1.6);
  if (s.crouching) return out(s.ready ? "crouch_aim" : "crouch");
  if (s.firing) return out("fire");
  return out(s.ready ? "aim" : "idle");
}
