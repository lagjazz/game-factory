// A chapter's lamps and props over a long route (kits/web/brawler). Pure.
//
// Every real light is worked out in every lit shader, so a chapter keeps a fixed few lights and hands them each frame to
// the lamps nearest the hero; a lamp fades out with distance before it loses its light, so the hand-over is not seen.

/** The n lamps nearest (x, y), each with the power it burns at now: full within `near`, nothing beyond `far`. */
export function lampPool(lamps, x, y, n, { near = 10, far = 18 } = {}) {
  return lamps
    .map((lamp) => ({ lamp, d: Math.hypot(lamp.at[0] - x, lamp.at[1] - y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, n)
    .map(({ lamp, d }) => ({ lamp, power: lamp.power * Math.max(0, Math.min(1, (far - d) / (far - near))) }));
}

/** Which square of ground (size metres a side) (x, y) lies in: props are batched per square so whole squares cull. */
export function chunkKey(x, y, size) {
  return `${Math.floor(x / size)},${Math.floor(y / size)}`;
}
