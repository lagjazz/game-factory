// The plan of the yard, in metres, x to the right, z towards the viewer: what the ground is made of at a place, how high it is,
// and where things stand. Pure numbers: the ground shader, the grass, the walls and later the fight all ask here.
import { fbm, noise, step } from "./noise.js";
import { SCENE } from "./scene.js";

export const HALF = 26;

export const { fires: FIRES, walls: WALLS, posts: POSTS, columns: COLUMNS, trees: TREES, people: PEOPLE } = SCENE;

const segment = (x, z, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
export const toWall = (x, z) => Math.min(9, ...WALLS.map((w) => segment(x, z, w.a, w.b)));
/** Metres from the edge of the nearest road, below 0 on it. */
export const toRoad = (x, z) => Math.min(30, ...SCENE.roads.flatMap((r) => r.points.slice(1).map((p, i) => segment(x, z, r.points[i], p) - r.half)));

/** How much of the old paving still shows, 0 to 1. */
export function paved(x, z) {
  const edge = toRoad(x, z);
  const torn = SCENE.torn * (5.2 * (fbm(x * 0.2 + 3, z * 0.2, 1) - 0.5) + 2.2 * (fbm(x * 0.8, z * 0.8, 5) - 0.5));
  const holes = step(0.7 - 0.1 * SCENE.holes, 0.8 - 0.1 * SCENE.holes, fbm(x * 0.32 + 40, z * 0.32, 8));
  return step(0.9, -0.9, edge + torn) * (1 - 0.92 * holes * Math.min(1, SCENE.holes));
}
/** Dry grass: beside the paving, along walls and in its holes, in patches. */
export function grassy(x, z) {
  const patch = step(0.58 - 0.18 * SCENE.grass, 0.8 - 0.18 * SCENE.grass, fbm(x * 0.26 + 11, z * 0.26 + 7, 3) + 0.14 * step(2.2, 0.4, toWall(x, z)));
  return (1 - paved(x, z)) ** 1.5 * patch * Math.min(1, 2 * SCENE.grass) * (1 - 0.6 * SCENE.snow);
}
/** The ground's height. */
export function height(x, z) {
  const p = paved(x, z);
  const far = step(10, 24, Math.hypot(x * 0.8, z));
  return (1 - p) * (0.34 * (fbm(x * 0.22, z * 0.22, 13) - 0.42) + 0.06 * noise(x * 1.4, z * 1.4, 3)) + p * 0.05 * (fbm(x * 0.35, z * 0.35, 23) - 0.5) + far * 0.55 * fbm(x * 0.12, z * 0.12, 31);
}
/** Water after rain, 0 to 1: more than about 0.5 is a puddle, less is damp. */
export function wet(x, z) {
  const w = fbm(x * 0.17 + 5.5, z * 0.24 + 2.1, 40) + 0.12 * (fbm(x * 0.9, z * 0.9, 44) - 0.5);
  const lava = SCENE.liquid === "lava" ? 1 - Math.min(1, 1.5 * paved(x, z)) : 1;                  // melt keeps off the paving: one can walk there
  return lava * Math.min(1, 3 * SCENE.water) * step(0.63 - 0.1 * SCENE.water, 0.8 - 0.1 * SCENE.water, w) * (1 - 0.75 * grassy(x, z)) * step(24, 15, Math.hypot(x, z));
}
