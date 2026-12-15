// Which buildings are cut open, and how far: a whole house (or a lone high wall) at once, never a wave along a
// wall. levels[2i] is the ground floor's cut (1: walls down to waist height, the room seen from above),
// levels[2i+1] the upper storey's (1: gone). view.js feeds the numbers to the wall shaders (townview.js).
// Do not edit: change game.json instead.

const EASE = 10; // a cut opens or closes in a tenth of a second
const HOLD = 0.6; // seconds a cut stays after its reason goes, so walking along a wall does not flicker
const UPPER_NEAR = 12; // metres: closer than this an upper storey is not drawn, the rooms below are what matters
const FOE_NEAR = 24; // metres: a foe this close inside a house opens it
const PAD = 0.4;
const BODY = [0.3, 1.1, 1.8]; // the points of a body that must not be hidden: feet, chest, head

/** occluders: [{box: [x0, y0, x1, y1], low: wall height, high: upper storey top or null}] in map metres. */
export class CutPlan {
  constructor(occluders) {
    this.occluders = occluders;
    this.levels = new Float32Array(occluders.length * 2);
    this.held = new Float32Array(occluders.length * 2);
  }

  /** [ground, upper] of occluder i. */
  level(i) {
    return this.levels.subarray(i * 2, i * 2 + 2);
  }

  /** world: {camera: {x, y, z}, player: {x, y}, foes: [{x, y}]}, all map coordinates, heights above the ground. */
  step(dt, { camera, player, foes }) {
    this.occluders.forEach((o, i) => {
      const [down, up] = want(o, camera, player, foes);
      for (const [k, on] of [[i * 2, down], [i * 2 + 1, up || down]]) {
        this.held[k] = on ? HOLD : Math.max(0, this.held[k] - dt);
        const target = this.held[k] > 0 ? 1 : 0;
        const l = this.levels[k];
        // towards the target and no further: at the target it stays put (easing "down" from 1 made walls bob)
        this.levels[k] = target > l ? Math.min(target, l + EASE * dt) : Math.max(target, l - EASE * dt);
      }
    });
  }
}

function want(o, camera, player, foes) {
  const [x0, y0, x1, y1] = o.box;
  if (inside(o.box, player.x, player.y, 0.2)) return [true, true];
  const hides = (p, h) => BODY.some((z) => crosses(camera, { x: p.x, y: p.y, z }, o.box, h));
  let down = hides(player, o.low);
  let up = o.high !== null && hides(player, o.high);
  for (const f of foes) {
    if (Math.hypot(f.x - player.x, f.y - player.y) > FOE_NEAR) continue;
    if (inside(o.box, f.x, f.y, 0)) down = true;
    else if (hides(f, o.low)) down = true;
    else if (o.high !== null && hides(f, o.high)) up = true;
  }
  const dx = Math.max(x0 - player.x, 0, player.x - x1);
  const dy = Math.max(y0 - player.y, 0, player.y - y1);
  if (o.high !== null && Math.hypot(dx, dy) < UPPER_NEAR) up = true;
  return [down, up];
}

const inside = ([x0, y0, x1, y1], x, y, pad) => x > x0 - pad && x < x1 + pad && y > y0 - pad && y < y1 + pad;

/** Does the segment a-b pass through the box (padded) from the ground to height h, short of b? */
function crosses(a, b, [x0, y0, x1, y1], h) {
  let [lo, hi] = [0, 0.97];
  for (const [p, q, min, max] of [[a.x, b.x, x0 - PAD, x1 + PAD], [a.y, b.y, y0 - PAD, y1 + PAD], [a.z, b.z, 0, h]]) {
    const d = q - p;
    if (Math.abs(d) < 1e-9) {
      if (p < min || p > max) return false;
      continue;
    }
    let [t0, t1] = [(min - p) / d, (max - p) / d];
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0);
    hi = Math.min(hi, t1);
    if (lo > hi) return false;
  }
  return true;
}
