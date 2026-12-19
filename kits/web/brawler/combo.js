// Street Fighter's combo tools beyond chains and target combos (kits/web/brawler). Pure: numbers and the EX merge.
//
// EX (SF4's EX, SF6's Overdrive): a special's motion with both punches (or both kicks) throws a stronger version for
// half a bar. The rush cancel (SF6's Drive Rush): a normal that landed or was blocked, tapped forward twice in its
// cancel window, becomes a quick forward rush for half a bar; the normal thrown out of it holds the foe longer, so a
// light blow that could only chain into a special now links into a heavy. Counter and punish counter hits stun
// longer, as in SF6 (+2 / +4 frames), so a well-read blow opens a combo that a plain hit would not.

import { CANCEL_AFTER } from "./rules.js";

export const EX = { cost: 50, late: 2 }; // late: frames the second button may trail the special and still make it EX
export const RUSH = { cost: 50, frames: 18, speed: 8.6, open: 3, stun: 4 }; // open: frames into the rush a blow may start
// a jumping blow that lands on a standing foe stuns longer (SF's deep jump-in is very plus), and a ground normal
// started within `link` frames of it snaps out like a chained one: jump-in, land, heavy, special
export const JUMP_IN = { stun: 10, link: 24 };
// a move's follow-up ("then": a super's finishing blow) starts this many seconds after the move's last blow, not at
// the end of its clip, so the finisher is still part of the combo
export const THEN_AFTER = 0.1;
export const COUNTER_STUN = 2;
export const PUNISH_STUN = 4;

/** The EX version of a move: its `ex` changes over it, the projectile merged (the button no longer picks a ball). */
export function exOf(move) {
  if (!move?.ex) return null;
  const { ex, ...base } = move;
  const out = { ...base, ...ex, isEx: true };
  if (base.projectile) {
    const { by_button: _ignored, ...shot } = base.projectile;
    out.projectile = { ...shot, ...(ex.projectile ?? {}) };
  }
  return out;
}

/** Both strengths of a special's button kind ("P": LP and HP), as pressed in one frame's set. */
export const pair = (button) => (button === "P" || button === "LP" || button === "HP" ? ["LP", "HP"] : ["LK", "HK"]);

// ---------- in the sim (sim.js calls these with itself) ----------

/** May f, mid-attack, cancel into a rush now? A ground normal that landed or was blocked, special-cancellable, in its
 *  cancel window, with half a bar. */
export function canRush(f) {
  const m = f.move;
  if (f.state !== "attack" || !m || m.kind !== "normal" || f.air || !f.onGround) return false;
  if (!(f.connected || f.blocked) || f.mt > f.lastContact + CANCEL_AFTER + 10) return false;
  return (m.cancel ?? []).includes("special") && f.meter >= RUSH.cost;
}

/** Cancel into the rush: toward the target, half a bar. A foe still reeling from the blow reels for the rush's own
 *  start too (RUSH.open frames), so the rush pays for itself in time and not in dropped combos. */
export function startRush(sim, f) {
  const tgt = sim.targetOf(f);
  const yaw = tgt ? Math.atan2(tgt.y - f.y, tgt.x - f.x) : f.yaw;
  f.yaw = yaw;
  f.meter -= RUSH.cost;
  f.move = null;
  f.air = false;
  f.dash = { vx: Math.cos(yaw) * RUSH.speed, vy: Math.sin(yaw) * RUSH.speed };
  sim.setState(f, "dash", "run");
  f.rush = true;
  for (const o of sim.foes(f)) if (o.state === "hitstun" && o.landedBy === f.id) o.stunFrames += RUSH.open + 2;
  sim.events.push({ type: "rush", f, frame: sim.frame });
}

/** The second button of an EX chord a frame or two after the special came out: make it the EX version now. */
export function lateEx(sim, f) {
  if (f.state !== "attack" || f.move?.kind !== "special" || f.move.isEx || f.mt > EX.late || f.meter < EX.cost) return;
  const base = f.moves[f.moveKey];
  if (!base?.ex || !f.button) return;
  const other = pair(f.button).find((b) => b !== f.button);
  const now = f.input.now?.pressed;
  if (!now?.has(other)) return;
  now.delete(other);
  f.move = exOf(base);
  f.meter -= EX.cost;
  sim.events.push({ type: "ex", f, key: f.moveKey, move: f.move, frame: sim.frame });
}
