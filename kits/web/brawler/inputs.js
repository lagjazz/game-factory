// Fighting-game inputs on a top-down stick (kits/web/brawler). Pure: no DOM, no three.
//
// Each frame the stick becomes a numpad digit RELATIVE TO WHERE THE FIGHTER FACES: 6 toward the target, 4 away, 2 and 8
// the two sides (5 neutral). A quarter circle forward (236) is the stick sweeping from one side round to the target;
// sweeping round the other side (896) counts the same, so a motion works whichever way the fighter is turned.
// Crouching is a button of its own: "2LP" in a move list means crouching LP, not a stick motion.

export const BUTTONS = ["LP", "HP", "LK", "HK"];
export const BUFFER = 8; // frames a press is remembered (133 ms; docs/VFX_AND_COMBAT_JUICE_SPEC.md wants 120–180)
const WINDOW = { 2: 10, 4: 10, 6: 10, 236: 14, 214: 14, 623: 14, 421: 14, 41236: 24, 63214: 24, 236236: 32, 214214: 32 };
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

/** What the player did, frame by frame: stick digits and button presses. */
export class InputLog {
  constructor(size = 90) {
    this.size = size;
    this.frames = []; // {f, d, pressed: Set, held: Set}
  }

  push(f, digit, pressed = [], held = []) {
    this.frames.push({ f, d: digit, pressed: new Set(pressed), held: new Set(held) });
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

  /** Did the stick go through `motion` (in order, either side) in the frames up to index `end`? */
  motionBefore(motion, end) {
    if (!motion) return true;
    const window = WINDOW[motion] ?? 14;
    const start = Math.max(0, end - window);
    const tries = [motion, [...motion].map((c) => String(MIRROR[c])).join("")];
    return tries.some((seq) => {
      let k = seq.length - 1;
      for (let i = end; i >= start && k >= 0; i--) if (this.frames[i].d === Number(seq[k])) k--;
      return k < 0;
    });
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
  for (const { key, move, input } of list) {
    if (input.air !== !!ctx.air) continue;
    // "2LP" is a crouching normal (the crouch button), not a stick motion; standing normals need the crouch let go
    const crouchNormal = move.kind === "normal" && input.motion === "2";
    if (move.kind === "normal" && !input.air && input.button !== "LP+LK" && crouchNormal !== !!ctx.crouch) continue;
    if (move.kind === "super" && (ctx.meter ?? 0) < (move.meter ?? 100)) continue;
    const at = log.pressedAt(input.button);
    if (at < 0) continue;
    const motion = crouchNormal ? "" : input.motion;
    if (input.charge ? !(log.chargedBefore(at) && log.motionBefore("6", at)) : !log.motionBefore(motion, at)) continue;
    if (ctx.allowed && !ctx.allowed(move, key)) continue;
    return { key, move, at };
  }
  return null;
}
