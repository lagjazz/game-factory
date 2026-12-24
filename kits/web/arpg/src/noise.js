// Repeatable noise and chance: the same yard every time.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const soft = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
/** Smooth noise, 0 to 1. */
export function noise(x, y, z = 0) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const u = soft(x - i), v = soft(y - j), w = soft(z - k);
  const plane = (c) => mix(mix(hash(i, j, c), hash(i + 1, j, c), u), mix(hash(i, j + 1, c), hash(i + 1, j + 1, c), u), v);
  return mix(plane(k), plane(k + 1), w);
}
export function fbm(x, y, z = 0, octaves = 4) {
  let sum = 0, amp = 0.5, all = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x, y, z + o * 17.3);
    all += amp;
    amp *= 0.5; x *= 2.03; y *= 2.03; z *= 2.03;
  }
  return sum / all;
}
export const step = (a, b, x) => soft(Math.min(1, Math.max(0, (x - a) / (b - a))));
