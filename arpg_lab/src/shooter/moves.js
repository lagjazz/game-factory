// Which clip a soldier plays, from what he is doing: pure, so it can be tested. The body always faces the aim; the
// legs play the clip for the way he moves against it (ahead, back, to a side), as fast as he really goes.

const NATURAL = { walk: 1.4, run: 3.4, crouch: 1.3 }; // metres a second, if the clip has not been measured (gait.js)
const WALKING = 1.9; // slower than this is a walk
const ONCE = new Set(["death", "death_front", "death_crouch", "roll", "grenade", "reload", "hurt"]);

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const WAYS = ["", "_left", "_back", "_right"]; // a quarter turn apart, counter-clockwise from ahead

/**
 * @param {{alive: boolean, crouching: boolean, rolling: boolean, moving: boolean, speed: number, moveYaw: number,
 *   aimYaw: number, reloading: boolean, throwing: boolean, firing: boolean, ready: boolean, hurt: boolean,
 *   fromFront: boolean, natural?: Record<string, number>}} s
 * @returns {{clip: string, rate: number, loop: boolean, warp?: number}} warp: radians to turn the legs (counter-
 *   clockwise seen from above) so the clip walks the way he really goes
 */
export function pickMove(s) {
  const out = (clip, rate = 1) => ({ clip, rate, loop: !ONCE.has(clip) });
  if (!s.alive) return out(s.crouching ? "death_crouch" : s.fromFront ? "death_front" : "death");
  if (s.rolling) return out("roll", 1.3);
  if (s.throwing) return out("grenade", 1.4);
  if (s.moving) {
    const gait = s.crouching ? "crouch" : s.speed < WALKING ? "walk" : "run";
    // the clip of the nearest of four ways (ahead, left, back, right), its legs turned the rest of the way
    // (warp, at most an eighth of a turn; the body above the hips turns back, so the gun still aims): a diagonal
    // walks diagonally instead of a straight clip sliding sideways (orientation warping)
    const rel = wrap(s.moveYaw - s.aimYaw);
    const i = ((Math.round(rel / (Math.PI / 2)) % 4) + 4) % 4;
    const warp = wrap(rel - i * (Math.PI / 2));
    const way = WAYS[i];
    const clip = gait === "crouch" ? (way ? `crouch${way}` : "crouch_walk") : `${gait}${way}`;
    // as fast as he moves over the ground, from what the clip really covers (s.natural, measured on load)
    const natural = s.natural?.[clip] || NATURAL[gait];
    return { ...out(clip, Math.max(0.5, Math.min(2.5, s.speed / natural))), warp };
  }
  if (s.reloading) return out("reload", 1.2);
  if (s.hurt) return out("hurt", 1.6);
  if (s.crouching) return out(s.ready ? "crouch_aim" : "crouch");
  if (s.firing) return out("fire");
  return out(s.ready ? "aim" : "idle");
}
