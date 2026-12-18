// Which foes the player is shown: only those his own eyes reach (sim.sees: the bullets' rule, from his gun),
// within the reach of his sight (fog.js); the rest are not drawn, nor their marks, bars or muzzle flashes.
// A foe stays a moment after he steps out of sight, so one walking past a window does not flicker.
// Do not edit: change game.json instead.
import { REACH } from "./fog.js";

const HOLD = 0.25; // seconds a foe stays shown after he goes out of sight

export class Reveal {
  constructor() {
    this.left = new Map(); // unit id -> seconds he is still shown
    this.side = "us";
  }

  step(sim, dt) {
    const p = sim.player;
    this.side = p.side;
    for (const u of sim.units) {
      if (u.side === p.side) continue;
      const near = Math.hypot(u.x - p.x, u.y - p.y) <= REACH;
      const seen = p.alive && near && sim.sees(p, u);
      this.left.set(u.id, seen ? HOLD : Math.max(0, (this.left.get(u.id) ?? 0) - dt));
    }
  }

  /** Is u to be drawn? His own side always is. */
  shown(u) {
    if (u.side === this.side) return true;
    return (this.left.get(u.id) ?? 0) > 0; // a foe not looked for yet is not shown
  }
}
