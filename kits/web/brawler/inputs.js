// Fighting-game inputs on a top-down stick (kits/web/brawler). Pure: no DOM, no three.
//
// Each frame the stick becomes a numpad digit RELATIVE TO WHERE THE FIGHTER FACES: 6 toward the target, 4 away, 2 and 8
// the two sides (5 neutral). A quarter circle forward (236) is the stick sweeping from one side round to the target;
// sweeping round the other side (896) counts the same, so a motion works whichever way the fighter is turned.
// Crouching is a button of its own: "2LP" in a move list means crouching LP, not a stick motion.

import { EX, pair } from "./combo.js";

export const BUTTONS = ["LP", "HP", "LK", "HK"];
export const BUFFER = 8; // frames a press is remembered (133 ms; docs/VFX_AND_COMBAT_JUICE_SPEC.md wants 120–180)
// frames a motion may take, generous: a quarter circle on a pad stick in a scramble is slower than on an arcade lever
const WINDOW = { 2: 10, 4: 10, 6: 10, 236: 20, 214: 20, 623: 20, 421: 20, 41236: 30, 63214: 30, 236236: 40, 214214: 40 };
const CHARGE = 36; // frames held back for a charge move (0.6 s)
const MIRROR = { 1: 7, 2: 8, 3: 9, 7: 1, 8: 2, 9: 3, 4: 4, 5: 5, 6: 6 };
const KIND_ORDER = { super: 0, throw: 1, special: 2, normal: 3 };
const INPUT_RE = /^(j\.)?(?:\[([46])\])?([1-9]*)(LP\+LK|LP|HP|LK|HK|P|K)$/;

/** "236P" -> {air, charge, motion, button}; null for a follow-up (no input). */
export function parseInput(text) {
  if (!text) return null;
  const m = INPUT_RE.exec(text);
  if (!m) throw new Error(`bad input ${text}`);
  return { air: !!m[1], charge: m[2] ?? null, motion: m[3], button: m[4] };
}

/** The stick (x, y on the ground, length 0..1) as a digit relative to facing yaw (radians). */
export function relDigit(sx, sy, yaw, dead = 0.35) {
  if (Math.hypot(sx, sy) < dead) return 5;
  let a = Math.atan2(sy, sx) - yaw;
  a = Math.atan2(Math.sin(a), Math.cos(a)); // -pi..pi, 0 = toward the target
  const k = Math.round(a / (Math.PI / 4)); // -4..4, eighths of a turn, positive = to the fighter's left
  return { 0: 6, 1: 9, 2: 8, 3: 7, 4: 4, [-4]: 4, [-3]: 1, [-2]: 2, [-1]: 3 }[k];
}

const isBack = (d) => d === 4 || d === 1 || d === 7;
// a digit when "forward" is octant r of the ground (k = stick octant - r, counter-clockwise eighths)
const REL = [6, 9, 8, 7, 4, 1, 2, 3];
const OCT_OF = { 6: 0, 9: 1, 8: 2, 7: 3, 4: 4, 1: 5, 2: 6, 3: 7 };

/** The stick (x, y on the ground) as an octant 0..7 counter-clockwise from +x, or null in the dead zone. */
export function octant(sx, sy, dead = 0.35) {
  if (Math.hypot(sx, sy) < dead) return null;
  return (Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) + 8) % 8;
}

/** What the player did, frame by frame: stick digits and button presses. */
export class InputLog {
  constructor(size = 90) {
    this.size = size;
    this.frames = []; // {f, d, pressed: Set, held: Set}
  }

  /** oct: the stick's octant on the ground (octant()); left out, it is read from the digit as if facing octant 0. */
  push(f, digit, pressed = [], held = [], oct) {
    this.frames.push({ f, d: digit, o: oct === undefined ? OCT_OF[digit] ?? null : oct, pressed: new Set(pressed), held: new Set(held) });
    if (this.frames.length > this.size) this.frames.shift();
  }

  get now() {
    return this.frames.at(-1);
  }

  /** The newest frame (within BUFFER) where `button` was pressed, or -1. "P"/"K" take either strength; "LP+LK" both within 3 frames. */
  pressedAt(button, buffer = BUFFER) {
    const n = this.frames.length;
    const want = button === "P" ? ["LP", "HP"] : button === "K" ? ["LK", "HK"] : [button];
    for (let i = n - 1; i >= Math.max(0, n - 1 - buffer); i--) {
      const fr = this.frames[i];
      if (button === "LP+LK") {
        const near = this.frames.slice(Math.max(0, i - 3), i + 1);
        if (fr.pressed.has("LP") || fr.pressed.has("LK")) {
          if (near.some((x) => x.pressed.has("LP")) && near.some((x) => x.pressed.has("LK"))) return i;
        }
      } else if (want.some((b) => fr.pressed.has(b))) return i;
    }
    return -1;
  }

  /**
   * Did the stick go through `motion` (in order, either side) in the frames up to index `end`? On a top-down stick the
   * motion may be drawn toward any foe, not only the one faced: every way round is tried, the way faced at the press
   * first. Returns the octant taken as "forward" (where the move should go), or null. faced: only the way faced.
   */
  motionBefore(motion, end, facedOnly = false) {
    const last = this.frames[end];
    const faced = last && last.o != null && last.d !== 5 ? (last.o - OCT_OF[last.d] + 8) % 8 : 0;
    if (!motion) return faced;
    const window = WINDOW[motion] ?? 14;
    const start = Math.max(0, end - window);
    const tries = [motion, [...motion].map((c) => String(MIRROR[c])).join("")];
    for (let n = 0; n < (facedOnly ? 1 : 8); n++) {
      const r = (faced + n) % 8;
      const digit = (fr) => (fr.o == null ? 5 : REL[(fr.o - r + 8) % 8]);
      const hit = tries.some((seq) => {
        let k = seq.length - 1;
        for (let i = end; i >= start && k >= 0; i--) if (digit(this.frames[i]) === Number(seq[k])) k--;
        return k < 0;
      });
      if (hit) return r;
    }
    return null;
  }

  /** Held back (4, 1 or 7) for CHARGE frames, ending at most 10 frames before index `end`. */
  chargedBefore(end) {
    let run = 0;
    let best = 0;
    for (let i = Math.max(0, end - CHARGE - 12); i <= end; i++) {
      run = isBack(this.frames[i].d) ? run + 1 : 0;
      if (run >= CHARGE) best = i;
    }
    return best > 0 && end - best <= 10;
  }
}

const TAP_GAP = 12; // frames between the two taps of a dash

/**
 * The newest double tap in the log: the stick pushed one way, let back to neutral, pushed the same way again within
 * TAP_GAP frames, the second push within BUFFER frames and after frame `since` (a tap already used). Read from the
 * log, which is kept every frame, so taps made during a blow's hitstop count. {d, f} or null.
 */
export function doubleTap(log, since = -Infinity) {
  const fr = log.frames;
  for (let i = fr.length - 1; i >= Math.max(1, fr.length - 1 - BUFFER); i--) {
    const d = fr[i].d;
    if (d === 5 || fr[i - 1].d === d || fr[i].f <= since) continue; // not where the stick arrived at d
    let neutral = false;
    for (let j = i - 1; j >= 0 && fr[i].f - fr[j].f <= TAP_GAP; j--) {
      if (fr[j].d === 5) neutral = true;
      else if (neutral && fr[j].d === d && (j === 0 || fr[j - 1].d !== d)) return { d, f: fr[i].f };
      else if (neutral) break; // went elsewhere between the taps
    }
  }
  return null;
}

/** Moves of a move list, best first: supers, throws, specials, then normals; longer motions before shorter ones. */
export function ordered(moves) {
  return Object.entries(moves)
    .filter(([, m]) => m.kind !== "follow")
    .map(([key, m]) => ({ key, move: m, input: parseInput(m.input) }))
    .sort((a, b) => KIND_ORDER[a.move.kind] - KIND_ORDER[b.move.kind] || b.input.motion.length - a.input.motion.length
      || (b.input.charge ? 1 : 0) - (a.input.charge ? 1 : 0));
}

/**
 * The move the log asks for now, or null. ctx: {air, crouch, meter, allowed(move) -> bool}.
 * A press within the buffer still counts, so a button hit during recovery fires when the fighter can act.
 */
export function wanted(log, list, ctx) {
  const easy = assisted(log, list, ctx);
  if (easy) return easy;
  // a motion drawn the way the fighter faces first; only then one found by turning it (a 214 still in the window
  // must not turn a 623 into a 236)
  return pass(log, list, ctx, true) ?? pass(log, list, ctx, false);
}

function pass(log, list, ctx, faced) {
  for (const { key, move, input } of list) {
    if (input.air !== !!ctx.air) continue;
    // "2LP" is a crouching normal (the crouch button), not a stick motion; standing normals need the crouch let go
    const crouchNormal = move.kind === "normal" && input.motion === "2";
    if (move.kind === "normal" && !input.air && input.button !== "LP+LK" && crouchNormal !== !!ctx.crouch) continue;
    if (move.kind === "super" && (ctx.meter ?? 0) < (move.meter ?? 100)) continue;
    const at = log.pressedAt(input.button);
    if (at < 0) continue;
    const motion = crouchNormal ? "" : input.motion;
    if (faced && (!motion || input.charge)) continue; // the first pass is for drawn motions only
    let dir = null;
    if (input.charge) {
      if (!(log.chargedBefore(at) && log.motionBefore("6", at) != null)) continue;
    } else if (motion) {
      dir = log.motionBefore(motion, at, faced);
      if (dir == null) continue;
    }
    if (ctx.allowed && !ctx.allowed(move, key)) continue;
    // which button it was: "236P" thrown with HP can be a different ball than with LP
    const fr = log.frames[at]?.pressed;
    const button = input.button === "P" ? (fr?.has("HP") ? "HP" : "LP") : input.button === "K" ? (fr?.has("HK") ? "HK" : "LK") : input.button;
    // both strengths at once (within EX.late frames of each other): the EX version, if there is meter for it
    const both = move.kind === "special" && !!move.ex && (input.button === "P" || input.button === "K")
      && pair(input.button).every((b) => log.frames.slice(Math.max(0, at - EX.late)).some((x) => x.pressed.has(b)));
    return { key, move, at, dir, button, ex: both && (ctx.meter ?? 0) >= EX.cost };
  }
  return null;
}

const SIDE = { 6: "6", 9: "6", 3: "6", 4: "4", 1: "4", 7: "4" }; // the stick at the SP press: toward, away, else "5"

/**
 * The special button (SP, as SF6's modern controls): a move's "assist" names the stick that picks it with SP: "5"
 * alone, "6" toward the foe, "4" away from it, "2" crouching (a super: only with its meter, else the "5" move).
 * Returns what wanted() returns, or null when SP was not pressed or nothing fits.
 */
function assisted(log, list, ctx) {
  const at = log.pressedAt("SP");
  if (at < 0) return null;
  const side = SIDE[log.frames[at].d] ?? "5";
  const fits = (want) => list.find(({ key, move, input }) => move.assist === want && input.air === !!ctx.air
    && !(move.kind === "super" && (ctx.meter ?? 0) < (move.meter ?? 100)) && (!ctx.allowed || ctx.allowed(move, key)));
  const hit = (ctx.crouch && fits("2")) || fits(side) || fits("5");
  if (!hit) return null;
  const kick = hit.input.button.includes("K");
  return { key: hit.key, move: hit.move, at, dir: null, button: kick ? "HK" : "HP", ex: false };
}
