// The film camera of a cutscene (scenes.js): where it stands and looks for a line's "shot", moving while the line lasts.
//   shot: {on, from: [x, y, z], to?, look?: [x, y, z], lookTo?, fov?, sec?}
// on: "hero", a fighter's key, or [x, y] on the ground; from / to / look are metres from there (x east, y north, z up).
// Without "to" it stays, with a breath of drift, so no picture is ever quite still. Pure.

const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

/** The ground point a shot is taken from. */
export function anchorOf(on, sim) {
  if (Array.isArray(on)) return on;
  if (on === "hero" || on == null) return [sim.player.x, sim.player.y];
  const all = sim.fighters.filter((f) => f.key === on);
  const f = all.find((x) => x.state !== "ko") ?? all[0] ?? sim.player;
  return [f.x, f.y];
}

/** {eye, look, fov} in the sim's space, t seconds into the shot whose anchor is at. */
export function frameOf(shot, at, t) {
  const k = shot.to || shot.lookTo ? ease(Math.min(1, t / (shot.sec ?? 4))) : 0;
  const from = mix(shot.from, shot.to ?? shot.from, k);
  const look = mix(shot.look ?? [0, 0, 1.4], shot.lookTo ?? shot.look ?? [0, 0, 1.4], k);
  const drift = [Math.sin(t * 0.7) * 0.015, 0, Math.sin(t * 0.9 + 1) * 0.012];
  return { eye: [at[0] + from[0] + drift[0], at[1] + from[1], from[2] + drift[2]], look: [at[0] + look[0], at[1] + look[1], look[2]], fov: shot.fov ?? 30 };
}
