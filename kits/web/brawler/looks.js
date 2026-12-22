// The light of a scene by name (game.json arena.lighting), and of a walk that takes a day (arena.hours). Pure.
//
// sun, fog, warm, water: colours; power, sky, exposure: how strong; dense: the fog; from / up: where the sun stands
// (degrees round from east, and above the horizon); zenith, glow: the sky overhead and round the sun (sky.js); grade: how much of the film's colouring (grade.js).

export const LOOK = {
  golden: { sun: 0xffc48a, power: 5.0, sky: 0.7, fog: 0xe0b48c, dense: 0.0085, exposure: 1.0, from: 230, up: 22 },
  noon: { sun: 0xfff2e0, power: 4.2, sky: 0.8, fog: 0xbfd0de, dense: 0.006, exposure: 0.95, from: 215, up: 52 },
  // late afternoon in a narrow street: the sun low along it from the west, warm on what it touches, blue in the shade
  sunset: { sun: 0xffb066, power: 6.4, sky: 0.68, fog: 0xd8a67c, dense: 0.0105, exposure: 1.08, from: 203, up: 31, grade: 1, warm: 0xffc987, bloom: [1.0, 0.86] },
  // just after sunrise on the water: a pale gold sun low down the lane, the far roofs going into the mist
  mist: { zenith: 0xa9bfca, glow: 0.45, sun: 0xffcf92, power: 5.4, sky: 0.42, fog: 0xf0deb6, dense: 0.0145, exposure: 0.92, from: 318, up: 24, grade: 0.8, warm: 0xffd9a0, bloom: [0.7, 1.0], water: 0x16251c },
  overcast: { sun: 0xdfe6f0, power: 1.4, sky: 1.15, fog: 0x9aa4ae, dense: 0.012, exposure: 1.0, from: 200, up: 50 },
  moonlit: { sun: 0x9db8ff, power: 2.4, sky: 1.0, fog: 0x1a2436, dense: 0.02, exposure: 1.3, from: 205, up: 40 },
  // a rainy night in a walled yard: a faint cold moon from high up; the signs and lamps do the lighting
  neon: { sun: 0x8aa2ff, power: 0.7, sky: 0.3, fog: 0x0a0f1c, dense: 0.03, exposure: 1.2, from: 215, up: 68, night: 0x04060c, bloom: [1.35, 0.55] },
};

Object.assign(LOOK, {
  // a clear forenoon in a yard full of paper: high sun, blue shade, colours clean
  forenoon: { zenith: 0x5f9bd0, glow: 0.35, sun: 0xfff0d2, power: 4.9, sky: 0.55, fog: 0xd6e3ea, dense: 0.0085, exposure: 0.95, from: 312, up: 46, grade: 0.55, warm: 0xfff0d0, bloom: [0.7, 1.0], water: 0x1d4a36 },
  // early afternoon on the river: the greenest water of the day
  river: { zenith: 0x5a9ad2, glow: 0.3, sun: 0xfff3da, power: 4.7, sky: 0.6, fog: 0xd2e4e4, dense: 0.008, exposure: 0.95, from: 250, up: 50, grade: 0.55, warm: 0xfff2d8, bloom: [0.7, 1.0], water: 0x17553a },
  // the sun going down through the slats of the stage roof
  amber: { zenith: 0x7f8ba6, glow: 0.6, sun: 0xffb45e, power: 6.2, sky: 0.45, fog: 0xe7bd86, dense: 0.0125, exposure: 0.98, from: 214, up: 27, grade: 0.95, warm: 0xffc67c, bloom: [0.85, 0.92], water: 0x33402c },
  // the last light, and then the candles: orange along the roofs and deep blue overhead, everything warm comes from paper
  dusk: { zenith: 0x141d44, glow: 0.8, sun: 0xff8a52, power: 1.9, sky: 0.3, fog: 0xa8694a, dense: 0.0135, exposure: 1.16, from: 203, up: 13, grade: 0.9, warm: 0xffa860, bloom: [1.15, 0.8], water: 0x1c1d30 },
});

const COLOURS = ["sun", "fog", "warm", "water", "zenith"];
const NUMBERS = ["power", "sky", "dense", "exposure", "from", "up", "grade", "glow"];
const DEFAULTS = { warm: 0xfff0d8, water: 0x24352c, grade: 0, zenith: 0x9fb4c8, glow: 0.4 };
const mix = (a, b, k) => a + (b - a) * k;
const channels = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const blend = (a, b, k) => channels(a).reduce((n, v, i) => n * 256 + Math.round(mix(v, channels(b)[i], k)), 0);

/** The light at x of a walk whose hours are [{x, look}, ...] in order: that of the hour passed, turning into the next
 *  over the last `over` metres before it. No hours: `base` all the way. */
export function lightAt(hours, x, base = LOOK.golden) {
  if (!hours?.length) return base;
  let at = LOOK[hours[0].look];
  for (const { x: from, look, over = 26 } of hours.slice(1)) {
    const k = Math.max(0, Math.min(1, (x - (from - over)) / over));
    if (k <= 0) break;
    const [a, b] = [{ ...DEFAULTS, ...at }, { ...DEFAULTS, ...LOOK[look] }];
    const s = k * k * (3 - 2 * k);
    at = { ...b, ...Object.fromEntries(COLOURS.map((c) => [c, blend(a[c], b[c], s)])), ...Object.fromEntries(NUMBERS.map((n) => [n, mix(a[n], b[n], s)])) };
  }
  return at;
}
