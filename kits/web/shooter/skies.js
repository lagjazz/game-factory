// The light of a shooter level by its "lighting", over the tower defence's tables (td/scenery.js LIGHT, td/mood.js
// TIMES): seen from above at walking height the ground fills the picture, so a coloured sun colours everything.
// Here the sun is warm, not orange, the shade blue-grey, not violet, and shade is never black.
// light: what the smoke and the haze are lit by; air: the sun, the fill and the grade; wet: how much rain lies about; sky: what the puddles mirror.
/** Snow and bright sand throw the light back: under the same sun they would burn out to white. */
export const DIM = { snow: { power: 0.6, fill: 0.62, exposure: 0.92 }, desert: { power: 0.85, fill: 0.85, exposure: 0.97 } };

/** The sky for this light over this ground. */
export function skyOver(lighting, theme) {
  const sky = SKIES[lighting];
  const dim = DIM[theme];
  if (!sky || !dim) return sky;
  const air = { ...sky.air, ...Object.fromEntries(Object.entries(dim).map(([k, v]) => [k, sky.air[k] * v])) };
  return { ...sky, wet: theme === "desert" ? 0 : sky.wet * 0.4, air };
}

export const SKIES = {
  day: {
    wet: 0.4,
    sky: 0x3c4c5c,
    light: { sun: 0xfff0d8, power: 4.4, haze: 0xb7bdbd },
    air: { sun: 0xfff0d8, power: 4.5, up: 44, from: 128, sky: 0xc4d6ea, soil: 0x75695a, fill: 1.5, haze: 0xb7bdbd, env: 0.85, exposure: 1.12, dark: [0.98, 1.0, 1.02], light: [1.05, 1.0, 0.93], grade: 0.6 },
  },
  // late afternoon: long shadows across the street, everything the sun touches the colour of straw
  dusk: {
    wet: 0.55,
    sky: 0x5a5048,
    light: { sun: 0xffd09a, power: 4.8, haze: 0xb5a48f },
    air: { sun: 0xffcf98, power: 5.6, up: 35, from: 138, sky: 0xb9c4cc, soil: 0x6d5b48, fill: 1.5, haze: 0xb0a08c, env: 0.8, exposure: 1.2, dark: [0.97, 0.99, 1.02], light: [1.08, 1.0, 0.86], grade: 0.8, lamps: 0.35 },
  },
  // after rain, a high moon: blue but readable, the lamps doing the work
  night: {
    wet: 0.7,
    sky: 0x161c28,
    light: { sun: 0xb8c8ff, power: 2.0, haze: 0x1c2432 },
    air: { sun: 0xb4c6ff, power: 2.1, up: 52, from: 120, sky: 0x56699a, soil: 0x2a2622, fill: 1.3, env: 0.7, exposure: 1.5, dark: [0.86, 0.95, 1.16], light: [1.16, 1.0, 0.82], grade: 0.85, lamps: 1.3 },
  },
};
