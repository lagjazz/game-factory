// Where a fighter is drawn between simulation steps (main.js passes how far the clock is into the next step, 0..1).
// sim.step keeps each fighter's place before the step in f.was.

const JUMP = 1.5; // metres in one step: further than anyone moves, so a teleport (a checkpoint, a spawn), not a blend

/** [x, y, z] of fighter f at fraction k (0..1) of the way from its last step to this one. */
export function drawnAt(f, k) {
  const w = f.was;
  if (!w || Math.hypot(f.x - w[0], f.y - w[1], f.z - w[2]) > JUMP) return [f.x, f.y, f.z];
  return [w[0] + (f.x - w[0]) * k, w[1] + (f.y - w[1]) * k, w[2] + (f.z - w[2]) * k];
}
