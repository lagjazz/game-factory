/**
 * Game Factory Universal 3-Layer Combat Collision & Contact System for Three.js
 * Implements schemas/combat_collision.schema.json:
 *   Layer 1: Body-vs-Body & Body-vs-Prop capsule separation (zero pass-through)
 *   Layer 2: Multi-substep swept weapon-vs-body contact + Hitstop + Knockback
 *   Layer 3: Exact 3D segment-to-segment weapon-vs-weapon Parry/Clash + Mutual Recoil
 */

export function segmentSegmentClosestPoints(p1, q1, p2, q2) {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
  const d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
  const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  const eps = 1e-9;
  let s = 0, t = 0;
  if (a <= eps && e <= eps) {
    s = 0; t = 0;
  } else if (a <= eps) {
    s = 0; t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= eps) {
      t = 0; s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > eps ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0; s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1; s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }

  const c1 = { x: p1.x + d1x * s, y: p1.y + d1y * s, z: p1.z + d1z * s };
  const c2 = { x: p2.x + d2x * t, y: p2.y + d2y * t, z: p2.z + d2z * t };
  const dx = c1.x - c2.x, dy = c1.y - c2.y, dz = c1.z - c2.z;
  return {
    distance: Math.sqrt(dx * dx + dy * dy + dz * dz),
    pointA: c1,
    pointB: c2,
    midpoint: { x: 0.5 * (c1.x + c2.x), y: 0.5 * (c1.y + c2.y), z: 0.5 * (c1.z + c2.z) },
  };
}

/** Layer 1: Enforce hard XZ capsule separation between two characters or a character and a prop cylinder. */
export function resolveCapsuleSeparation(posA, posB, radiusA = 0.38, radiusB = 0.38, bIsStatic = false) {
  const dx = posA.x - posB.x;
  const dz = posA.z - posB.z;
  const dist = Math.hypot(dx, dz);
  const minDist = radiusA + radiusB;
  if (dist >= minDist || dist < 1e-6) return false;
  const push = minDist - dist;
  const nx = dx / dist, nz = dz / dist;
  if (bIsStatic) {
    posA.x += nx * push;
    posA.z += nz * push;
  } else {
    posA.x += nx * push * 0.5;
    posA.z += nz * push * 0.5;
    posB.x -= nx * push * 0.5;
    posB.z -= nz * push * 0.5;
  }
  return true;
}

/** Layer 2: Multi-substep swept blade-vs-body capsule hit test (prevents tunneling through torso). */
export function checkSweptWeaponHit(prevBase, prevTip, curBase, curTip, targetPos, targetRadius = 0.42, targetHeight = 1.75, bladeRadius = 0.09, substeps = 4) {
  const capBot = { x: targetPos.x, y: targetPos.y + targetRadius, z: targetPos.z };
  const capTop = { x: targetPos.x, y: targetPos.y + Math.max(targetHeight - targetRadius, targetRadius + 0.1), z: targetPos.z };
  const threshold = targetRadius + bladeRadius;
  for (let i = 0; i <= substeps; i++) {
    const a = i / substeps;
    const b0 = {
      x: prevBase.x + (curBase.x - prevBase.x) * a,
      y: prevBase.y + (curBase.y - prevBase.y) * a,
      z: prevBase.z + (curBase.z - prevBase.z) * a,
    };
    const b1 = {
      x: prevTip.x + (curTip.x - prevTip.x) * a,
      y: prevTip.y + (curTip.y - prevTip.y) * a,
      z: prevTip.z + (curTip.z - prevTip.z) * a,
    };
    const res = segmentSegmentClosestPoints(b0, b1, capBot, capTop);
    if (res.distance <= threshold) {
      return { hit: true, contactPoint: res.pointA, distance: res.distance };
    }
  }
  return { hit: false, contactPoint: null, distance: Infinity };
}

/** Layer 3: Exact 3D weapon-vs-weapon parry/clash test (triggers sparks, hitstop, and mutual recoil). */
export function checkWeaponClash(baseA, tipA, baseB, tipB, clashThreshold = 0.16) {
  const res = segmentSegmentClosestPoints(baseA, tipA, baseB, tipB);
  if (res.distance <= clashThreshold) {
    return { clashed: true, clashPoint: res.midpoint, distance: res.distance };
  }
  return { clashed: false, clashPoint: null, distance: res.distance };
}
