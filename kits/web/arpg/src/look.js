// Every colour and strength of the picture in one place. A scene's file (public/scenes/<name>.json, "look") names only what it changes.
// Colours of lights are [r, g, b] from 0 to 1; "power" is the light's strength in three.js units.
import { FILE } from "./pick.js";

export const USUAL = {
  // the cold side: moon, sky, darkness
  moon: { colour: [0.29, 0.4, 0.72], power: 2.2, from: [-0.72, 0.62, -0.34] },      // from: points TO the moon; from behind and the side
  sky: { above: [0.09, 0.12, 0.2], below: [0.042, 0.024, 0.012], power: 0.6 },      // what fills the shadows: never black, never grey
  fog: { colour: [0.0044, 0.0065, 0.0116], dense: 0.0165 },
  mist: { cold: [0.05, 0.062, 0.09], warm: [1, 0.58, 0.28], dense: 0.32 },
  water: { mirror: [0.075, 0.098, 0.155] },                                         // the piece of sky a puddle shows
  // the warm side: fire
  fire: { colour: [1, 0.6, 0.27], power: 78, decay: 1.45, halo: 1 },
  // the things themselves
  ground: { paving: [1, 0.98, 0.94], pavingOld: [1.1, 1, 0.84], mud: [0.52, 0.45, 0.37], litter: [1.15, 1, 0.78] },
  stone: [0.387, 0.347, 0.287],
  bark: [0.347, 0.366, 0.352],
  glow: { one: [0.25, 0.75, 1], two: [0.95, 0.3, 0.85] },                             // what grows and shines by itself: crystals, mushrooms
  grass: { dry: [0.3, 0.232, 0.118], green: [0.25, 0.222, 0.103] },
  // the camera and what it does to the picture
  camera: { fov: 30, away: [0, 17, 19.6], look: [1, -1.6] },
  bloom: { from: 1, strength: 0.75 },
  grade: { colour: 1.04, contrast: 0.38, shadows: [0.97, 0.99, 1.05], lights: [1.05, 1, 0.93], lift: [0.004, 0.007, 0.014] },
};
/** The usual look with a scene's own values laid over it. */
export const over = (a, b) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, b?.[k] === undefined ? v : v && typeof v === "object" && !Array.isArray(v) ? over(v, b[k]) : b[k]]));
export const LOOK = over(USUAL, FILE.look);
export const vec = (c) => `vec3(${c.map((v) => v.toFixed(4)).join(", ")})`;
