// Bigger blows (a fighting game's poses, not mocap's): each bone's turn away from the standing pose is scaled up,
// so a punch reaches further and a kick swings higher than the capture did. Quaternions as [x, y, z, w].

const mulQ = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const invQ = (q) => [-q[0], -q[1], -q[2], q[3]];
const MOST = (170 * Math.PI) / 180; // never turned past this from the stance: no limb wrapped round itself

/** The pose q pushed k times as far from rest as it is (rest -> q is turned k times the angle, about the same axis,
 * at most MOST). k = 1 gives q back. */
export function exaggerate(rest, q, k) {
  let d = mulQ(invQ(rest), q); // rest -> q, in the bone's parent frame after rest
  if (d[3] < 0) d = d.map((x) => -x); // the short way round
  const s = Math.hypot(d[0], d[1], d[2]);
  if (s < 1e-6) return q.slice();
  const angle = 2 * Math.atan2(s, d[3]);
  const want = Math.min(MOST, angle * k);
  const h = want / 2;
  const f = Math.sin(h) / s;
  return mulQ(rest, [d[0] * f, d[1] * f, d[2] * f, Math.cos(h)]);
}

/** Bones a blow is thrown with: the back, shoulders, arms and legs (not hips, hands, feet or head). */
export const SWING = /(Spine|Spine1|Spine2|Shoulder|Arm|ForeArm|UpLeg|Leg)$/;

/** How much bigger by the blow's tier. */
export const BIGGER = { light: 1.15, medium: 1.3, heavy: 1.4, crit_finisher: 1.45 };
