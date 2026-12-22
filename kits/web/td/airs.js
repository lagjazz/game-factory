// The light over a tower defence battlefield whose land goes on to the horizon (beyond.js): brighter and clearer than
// mood.js TIMES, which light a slab hung in the dark. Every hour must leave the road, the guns and the enemy easy to see;
// night is moonlight, not blackness. haze is also what one sees behind the last hill.
export const AIRS = {
  // a clear forenoon with long views
  afternoon: { sun: 0xfff0d2, power: 4.6, up: 40, from: 138, sky: 0xa9c8f0, soil: 0x7a6a4c, fill: 1.15, haze: 0xb9cbd6, void: 0xb9cbd6, near: 70, far: 185, exposure: 1.02, env: 0.7, dark: [0.92, 0.98, 1.08], light: [1.05, 1.01, 0.94], grade: 0.6, lamps: 0 },
  // low gold: long shadows that show every rise and step of the land
  golden: { sun: 0xffd394, power: 5.4, up: 26, from: 148, sky: 0x93aeea, soil: 0x6b5638, fill: 1.1, haze: 0xd9bf9a, void: 0xd9bf9a, near: 62, far: 175, exposure: 1.04, env: 0.6, dark: [0.86, 0.95, 1.16], light: [1.1, 1.02, 0.88], grade: 0.75, lamps: 0.15 },
  // the sun on the hills, violet in the hollows, the first lamps
  dusk: { sun: 0xff9f66, power: 4.8, up: 17, from: 158, sky: 0x8a93dc, soil: 0x4c4048, fill: 1.15, haze: 0xb98a86, void: 0xb98a86, near: 55, far: 165, exposure: 1.12, env: 0.5, dark: [0.88, 0.92, 1.14], light: [1.12, 0.99, 0.86], grade: 0.8, lamps: 0.75 },
  // full moon: blue, but one can read a map by it
  night: { sun: 0xb9cbff, power: 3.0, up: 46, from: 128, sky: 0x6f8ad8, soil: 0x2a2c3a, fill: 1.35, haze: 0x3b4a6e, void: 0x3b4a6e, near: 50, far: 160, exposure: 1.4, env: 0.5, dark: [0.84, 0.94, 1.18], light: [1.16, 1.0, 0.84], grade: 0.85, lamps: 1 },
};
