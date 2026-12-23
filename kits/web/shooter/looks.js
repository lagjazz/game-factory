// What each works map (map.works.look) is made of and lit by: the floor, the walls, what lies in the pits, the lamps, the air.
// Colours are three.js hex; glowing ones [r, g, b] over 1. worksview.js draws from this. Do not edit: change game.json instead.
//   floor/wall: pattern "panel" | "earth" | "concrete" | "tile" | "ice" | "moss", colours a and b, seam, metal, rough
//   pit: "water" | "slag" | "void" | "gorge" | "coolant" | "plasma", its colours, how deep it looks
//   air: as the skies' (skies.js); drift: what floats in the air {tint, n, fall (metres a second, up if negative), size}
const NIGHT = { up: 58, from: 125, near: 60, far: 170, grade: 0.8, lamps: 0, void: 0x05070b };

export const LOOKS = {
  canyon: {
    high: 3.6, floor: { pattern: "earth", a: 0xb58a5c, b: 0x8a6440, seam: 0x5d4128, metal: 0, rough: 0.95 }, wall: { pattern: "earth", a: 0xa9744a, b: 0x7c4f33, top: 0x8f6442 },
    pit: { kind: "gorge", a: 0x8a6545, b: 0x4a3423, deep: 9 }, glow: [2.6, 1.5, 0.5], lamp: { colour: [1.0, 0.72, 0.42], power: 0.35, every: 0 }, cover: "field", blocks: "boulder",
    drift: { tint: 0xe0bd8c, n: 420, fall: 0.05, size: 26, wind: 2.4 },
    air: { sun: 0xffd4a0, power: 5.2, up: 40, from: 138, sky: 0xb9c4cc, soil: 0x7d6045, fill: 1.35, haze: 0xc7a47c, env: 0.75, exposure: 1.02, dark: [0.98, 0.98, 1.0], light: [1.07, 1.0, 0.88], grade: 0.7, lamps: 0, void: 0xb8946c, near: 60, far: 190 },
  },
  drain: {
    high: 2.5, floor: { pattern: "concrete", a: 0x6f7a74, b: 0x4d5a55, seam: 0x2a3330, metal: 0.05, rough: 0.5, wet: 0.8 }, wall: { pattern: "concrete", a: 0x7b857c, b: 0x515c55, top: 0x20282a },
    pit: { kind: "water", a: 0x1d6f6c, b: 0x0a2c33, deep: 0.5 }, glow: [0.6, 3.0, 2.6], lamp: { colour: [0.55, 1.0, 0.88], power: 1.15, every: 11 }, cover: "crate", blocks: "machine",
    drift: { tint: 0x86b7ad, n: 160, fall: 0.35, size: 14, wind: 0.1 },
    air: { ...NIGHT, sun: 0xa9d8d2, power: 1.0, sky: 0x4d7a7c, soil: 0x1d2a26, fill: 1.0, haze: 0x0e1c1e, env: 0.5, exposure: 1.45, dark: [0.86, 1.02, 1.06], light: [1.04, 1.02, 0.92] },
  },
  foundry: {
    high: 2.7, floor: { pattern: "panel", a: 0x5a5350, b: 0x3f3a39, seam: 0x1c1918, metal: 0.35, rough: 0.62, grate: 0.22 }, wall: { pattern: "panel", a: 0x5d5048, b: 0x3c3532, top: 0x1d1a1a },
    pit: { kind: "slag", a: 0xff8a2a, b: 0x5a1206, deep: 1.6 }, glow: [5.0, 1.7, 0.35], lamp: { colour: [1.0, 0.56, 0.26], power: 1.2, every: 12 }, cover: "crate", blocks: "machine",
    drift: { tint: 0xff9a45, n: 260, fall: -0.9, size: 9, wind: 0.3, glow: true },
    air: { ...NIGHT, sun: 0xffc090, power: 1.05, sky: 0x7a5a50, soil: 0x4a2412, fill: 1.0, haze: 0x1f1210, env: 0.45, exposure: 1.38, dark: [0.95, 0.94, 1.04], light: [1.14, 1.0, 0.84] },
  },
  cryo: {
    high: 2.5, floor: { pattern: "ice", a: 0xb9cbd8, b: 0x7f9cb3, seam: 0x4c6679, metal: 0.05, rough: 0.35, wet: 0.5 }, wall: { pattern: "panel", a: 0xc4d0d8, b: 0x8fa3b1, top: 0x3c4a56 },
    pit: { kind: "coolant", a: 0x6fd3ff, b: 0x123a5c, deep: 1.4 }, glow: [0.7, 2.6, 4.4], lamp: { colour: [0.62, 0.86, 1.0], power: 1.0, every: 11 }, cover: "crate", blocks: "pods",
    drift: { tint: 0xe6f3ff, n: 420, fall: 0.5, size: 16, wind: 0.25 },
    air: { ...NIGHT, sun: 0xd2e6ff, power: 1.2, sky: 0x8fb4d6, soil: 0x40566a, fill: 1.05, haze: 0x223140, env: 0.5, exposure: 1.12, dark: [0.9, 0.98, 1.12], light: [1.0, 1.01, 1.03] },
  },
  array: {
    high: 2.5, floor: { pattern: "panel", a: 0x39394a, b: 0x27273a, seam: 0x0d0d16, metal: 0.65, rough: 0.28, big: 1 }, wall: { pattern: "panel", a: 0x3b3a50, b: 0x25243a, top: 0x12121e },
    pit: { kind: "void", a: 0x7a4dff, b: 0x0a0618, deep: 9 }, glow: [2.6, 1.1, 5.0], lamp: { colour: [0.74, 0.6, 1.0], power: 1.3, every: 10 }, cover: "crate", blocks: "machine",
    drift: { tint: 0xb79bff, n: 160, fall: -0.12, size: 9, wind: 0.05, glow: true },
    air: { ...NIGHT, sun: 0xc8c0ff, power: 1.25, sky: 0x6a64a8, soil: 0x2a2440, fill: 1.15, haze: 0x120e20, env: 0.65, exposure: 1.5, dark: [0.92, 0.92, 1.14], light: [1.05, 1.0, 1.03] },
  },
  metro: {
    high: 2.6, floor: { pattern: "tile", a: 0xa8a08e, b: 0x857d6c, seam: 0x4e4a40, metal: 0.0, rough: 0.55, wet: 0.35 }, wall: { pattern: "tile", a: 0xb9b39f, b: 0x8f8a78, top: 0x26272b },
    pit: { kind: "rails", a: 0x4a4540, b: 0x24211f, deep: 1.2 }, glow: [4.6, 3.2, 1.2], lamp: { colour: [1.0, 0.85, 0.6], power: 1.2, every: 10 }, cover: "crate", blocks: "machine",
    drift: { tint: 0xbdb7a8, n: 160, fall: 0.06, size: 13, wind: 0.6 },
    air: { ...NIGHT, sun: 0xffe6c0, power: 1.05, sky: 0x7c7f8c, soil: 0x3b352c, fill: 1.05, haze: 0x17171a, env: 0.45, exposure: 1.3, dark: [0.9, 0.96, 1.08], light: [1.08, 1.0, 0.9] },
  },
  garden: {
    high: 2.3, floor: { pattern: "moss", a: 0x46614a, b: 0x31493d, seam: 0x2b3f36, metal: 0, rough: 0.85 }, wall: { pattern: "moss", a: 0x3f6f4c, b: 0x1f4a3e, top: 0x1e4a3a },
    pit: { kind: "water", a: 0x2fa7a0, b: 0x0c2f45, deep: 0.5, shine: [0.1, 1.2, 1.0] }, glow: [0.9, 4.2, 2.2], lamp: { colour: [0.5, 1.0, 0.72], power: 1.05, every: 9, mix: [1.0, 0.5, 0.95] }, cover: "crate", blocks: "tree",
    drift: { tint: 0x9dffc6, n: 420, fall: -0.1, size: 11, wind: 0.2, glow: true },
    air: { ...NIGHT, sun: 0xb8ffe0, power: 1.0, sky: 0x4f8f86, soil: 0x274a38, fill: 1.1, haze: 0x0c2424, env: 0.5, exposure: 1.45, dark: [0.88, 1.04, 1.06], light: [1.02, 1.03, 0.95] },
  },
  reactor: {
    high: 2.6, floor: { pattern: "panel", a: 0x6a675e, b: 0x4c4a44, seam: 0x201f1b, metal: 0.45, rough: 0.42, grate: 0.12 }, wall: { pattern: "panel", a: 0x77705e, b: 0x4e493d, top: 0x24221c },
    pit: { kind: "plasma", a: 0xffc861, b: 0x6b2a08, deep: 3 }, glow: [5.4, 3.4, 0.9], lamp: { colour: [1.0, 0.82, 0.5], power: 1.25, every: 10 }, cover: "crate", blocks: "machine",
    drift: { tint: 0xffd27a, n: 220, fall: -0.5, size: 8, wind: 0.1, glow: true },
    air: { ...NIGHT, sun: 0xffe2b0, power: 1.15, sky: 0x86806c, soil: 0x5a3c18, fill: 1.05, haze: 0x1c160c, env: 0.55, exposure: 1.32, dark: [0.92, 0.95, 1.05], light: [1.1, 1.02, 0.86] },
  },
  deck: {
    high: 2.4, floor: { pattern: "panel", a: 0x5d6873, b: 0x434d58, seam: 0x1b2026, metal: 0.5, rough: 0.4, wet: 0.7, grate: 0.15 }, wall: { pattern: "panel", a: 0x66717c, b: 0x444e59, top: 0x2b323a },
    pit: { kind: "storm", a: 0x8ea4c6, b: 0x1b2536, deep: 26 }, glow: [0.8, 2.4, 5.0], lamp: { colour: [0.7, 0.85, 1.0], power: 1.2, every: 10 }, cover: "crate", blocks: "machine",
    drift: { tint: 0xaec4e6, n: 900, fall: 15, size: 9, wind: 3.5, streak: true }, lightning: true, cable: [55, 8, 4],
    air: { ...NIGHT, sun: 0xc4d6ff, power: 1.7, sky: 0x6d83ab, soil: 0x2a323e, fill: 1.15, haze: 0x1a2331, env: 0.6, exposure: 1.4, dark: [0.88, 0.96, 1.12], light: [1.02, 1.0, 1.02] },
  },
  crown: {
    high: 2.7, floor: { pattern: "panel", a: 0x9c9484, b: 0x7a7262, seam: 0x3a3426, metal: 0.4, rough: 0.34, big: 1 }, wall: { pattern: "panel", a: 0xb0a792, b: 0x857a62, top: 0x4a4333 },
    pit: { kind: "stars", a: 0xffe3a8, b: 0x05060f, deep: 40 }, glow: [5.2, 4.0, 1.6], lamp: { colour: [1.0, 0.86, 0.6], power: 0.6, every: 11 }, cover: "crate", blocks: "machine",
    drift: { tint: 0xffe9bd, n: 160, fall: -0.25, size: 8, wind: 0.02, glow: true }, cable: [0, 25, 4.5],
    air: { ...NIGHT, sun: 0xfff0d2, power: 1.35, sky: 0x8a98cc, soil: 0x5a4c34, fill: 0.85, haze: 0x10101c, env: 0.5, exposure: 1.0, dark: [0.9, 0.94, 1.12], light: [1.07, 1.01, 0.92] },
  },
};
