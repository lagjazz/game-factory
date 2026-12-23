// Keeps a slow graphics card playable: when the game runs under SLOW frames a second for a few seconds, it is drawn with
// fewer pixels (and, two steps down, without the soft contact shadows) and stretched to the screen. Only down, never
// back up: changing sizes costs a hitch, and a picture that keeps changing its mind is worse than a soft one.
// shadow: pixels of the shadow picture, drawn every second frame only (it is a second drawing of the whole scene).
export const STEPS = [{ scale: 1, ao: true }, { scale: 0.8, ao: true }, { scale: 0.66, ao: false, shadow: 2048 }, { scale: 0.5, ao: false, shadow: 1024 }];
const SLOW = 45;
const WINDOW = 2.5; // seconds a slow spell must last
const SETTLE = 3; // seconds after a change (or the start) that do not count

/** @returns {{level: number, frame(dt: number): object | null}} frame gives the new step when it is time for one. */
export function makeQuality() {
  let level = 0;
  let quiet = SETTLE;
  let time = 0;
  let frames = 0;
  return {
    get level() {
      return level;
    },
    frame(dt) {
      if (dt > 0.25) return null; // a tab left and come back to, not a slow card
      if ((quiet -= dt) > 0) return null;
      time += dt;
      frames += 1;
      if (time < WINDOW) return null;
      const fps = frames / time;
      [time, frames] = [0, 0];
      if (fps >= SLOW || level >= STEPS.length - 1) return null;
      level = Math.min(STEPS.length - 1, level + (fps < SLOW / 1.7 ? 2 : 1));
      quiet = SETTLE;
      return STEPS[level];
    },
  };
}
