// Camera settings: the preset for the kind, then a game.json "camera" object on top,
// so a top-down action game can look over the hero's shoulder from 12 m without
// touching view.js. Pitch is degrees looking down.
export const PRESETS = {
  "2.5d": { fov: 30, pitch: 27, distance: 14.5, height: 1.5 },
  "3d": { fov: 58, pitch: 14, distance: 4.9, height: 1.55 },
};

export const PITCH_MIN = -0.1; // just below horizontal
export const PITCH_MAX = 1.15; // 66 degrees: a top-down action camera, still not straight down

export function camSettings(kind, camera) {
  return { ...(PRESETS[kind] || PRESETS["3d"]), ...(camera || {}) };
}

export function clampPitch(rad) {
  return Math.max(PITCH_MIN, Math.min(PITCH_MAX, rad));
}
