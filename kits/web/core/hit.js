// A hit happens only when the swept blade touches a body. No distance-and-angle shortcuts.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Closest distance between segments p0-p1 and q0-q1, and the point on the first.
export function segmentDistance(p0, p1, q0, q1) {
  const d1 = sub(p1, p0);
  const d2 = sub(q1, q0);
  const r = sub(p0, q0);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;
  if (a > 1e-9 && e > 1e-9) {
    const c = dot(d1, r);
    const b = dot(d1, d2);
    const den = a * e - b * b;
    s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
    t = (b * s + f) / e;
    if (t < 0) {
      t = 0;
      s = Math.min(1, Math.max(0, -c / a));
    } else if (t > 1) {
      t = 1;
      s = Math.min(1, Math.max(0, (b - c) / a));
    }
  } else if (e > 1e-9) {
    t = Math.min(1, Math.max(0, f / e));
  } else if (a > 1e-9) {
    s = Math.min(1, Math.max(0, -dot(d1, r) / a));
  }
  const p = mix(p0, p1, s);
  const q = mix(q0, q1, t);
  const gap = sub(p, q);
  return { distance: Math.sqrt(dot(gap, gap)), point: p };
}

function at(list, i) {
  const k = Math.max(0, Math.min(list.length - 1, i));
  const a = Math.floor(k);
  return mix(list[a], list[Math.min(a + 1, list.length - 1)], k - a);
}

// Blade segment in the world. `flat` squashes the depth axis, for side view.
export function bladeAt(fighter, clip, time, flat) {
  const i = time * clip.fps;
  const c = Math.cos(fighter.yaw);
  const s = Math.sin(fighter.yaw);
  const place = ([x, y, z]) => {
    const wx = fighter.x + x * c - y * s;
    const wy = fighter.y + x * s + y * c;
    return [wx, flat ? 0 : wy, fighter.z + z];
  };
  return { base: place(at(clip.base, i)), tip: place(at(clip.tip, i)) };
}

export function sweepHits(from, to, target, bladeRadius = 0.08, steps = 5) {
  const foot = [target.x, target.y, target.z + target.radius];
  const head = [target.x, target.y, target.z + target.height - target.radius];
  for (let k = 1; k <= steps; k++) {
    const u = k / steps;
    const hit = segmentDistance(mix(from.base, to.base, u), mix(from.tip, to.tip, u), foot, head);
    if (hit.distance <= target.radius + bladeRadius) return hit.point;
  }
  return null;
}
