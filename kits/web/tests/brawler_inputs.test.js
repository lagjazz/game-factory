import { describe, expect, it } from "vitest";
import { InputLog, ordered, parseInput, relDigit, wanted } from "../brawler/inputs.js";

const MOVES = {
  jab: { input: "LP", kind: "normal" },
  hook: { input: "HP", kind: "normal" },
  low_jab: { input: "2LP", kind: "normal" },
  palm: { input: "236P", kind: "special" },
  crane: { input: "623P", kind: "special" },
  wheel: { input: "214K", kind: "special" },
  rush: { input: "[4]6P", kind: "special" },
  grab: { input: "63214P", kind: "throw" },
  super: { input: "236236P", kind: "super", meter: 100 },
  toss: { input: "LP+LK", kind: "throw" },
  air: { input: "j.HK", kind: "normal" },
  end: { kind: "follow" },
};
const LIST = ordered(MOVES);

/** Feed digits (one per frame, each held `hold` frames), then press `buttons` on the last frame. */
function play(digits, buttons, hold = 2) {
  const log = new InputLog();
  let f = 0;
  for (const d of digits) for (let i = 0; i < hold; i++) log.push(f++, d);
  log.push(f++, digits.at(-1) ?? 5, buttons);
  return log;
}
const pick = (log, ctx = {}) => wanted(log, LIST, { meter: 0, ...ctx })?.key ?? null;

describe("the stick relative to facing", () => {
  it("toward the target is 6, away 4, the sides 2 and 8", () => {
    const yaw = Math.PI / 2; // facing +y
    expect(relDigit(0, 1, yaw)).toBe(6);
    expect(relDigit(0, -1, yaw)).toBe(4);
    expect(relDigit(1, 0, yaw)).toBe(2); // to the fighter's right
    expect(relDigit(-1, 0, yaw)).toBe(8);
    expect(relDigit(0.1, 0.1, yaw)).toBe(5);
    expect(relDigit(0.7, 0.7, yaw)).toBe(3);
  });
});

describe("move lists read like a fighting game", () => {
  it("parses inputs", () => {
    expect(parseInput("236P")).toEqual({ air: false, charge: null, motion: "236", button: "P" });
    expect(parseInput("[4]6P").charge).toBe("4");
    expect(parseInput("j.HK").air).toBe(true);
    expect(parseInput(undefined)).toBe(null);
  });

  it("a plain press is the normal", () => {
    expect(pick(play([5], ["LP"]))).toBe("jab");
    expect(pick(play([5], ["HP"]))).toBe("hook");
  });

  it("crouching normals need the crouch button, not the stick", () => {
    expect(pick(play([5], ["LP"]), { crouch: true })).toBe("low_jab");
    expect(pick(play([2], ["LP"]))).toBe("jab"); // stick to the side is not a crouch
  });

  it("a quarter circle on either side is the same motion", () => {
    expect(pick(play([2, 3, 6], ["LP"]))).toBe("palm");
    expect(pick(play([8, 9, 6], ["HP"]))).toBe("palm");
    expect(pick(play([2, 1, 4], ["LK"]))).toBe("wheel");
  });

  it("the dragon punch motion beats the quarter circle it contains", () => {
    expect(pick(play([6, 2, 3], ["LP"]))).toBe("crane");
  });

  it("a super needs its meter, else the special inside it comes out", () => {
    const log = play([2, 3, 6, 2, 3, 6], ["LP"]);
    expect(pick(log, { meter: 100 })).toBe("super");
    expect(pick(log, { meter: 50 })).toBe("palm");
  });

  it("a charge is back held long, then forward", () => {
    const log = new InputLog();
    for (let f = 0; f < 40; f++) log.push(f, 4);
    log.push(40, 6);
    log.push(41, 6, ["HP"]);
    expect(pick(log)).toBe("rush");
    const short = new InputLog();
    for (let f = 0; f < 10; f++) short.push(f, 4);
    short.push(10, 6, ["HP"]);
    expect(pick(short)).toBe("hook");
  });

  it("a slow motion does not count", () => {
    expect(pick(play([2, 3, 6], ["LP"], 12))).toBe("jab"); // over half a second
  });

  it("a throw needs both buttons and a victim in reach; else the jab", () => {
    const log = play([5], ["LP", "LK"]);
    expect(pick(log, { allowed: () => true })).toBe("toss");
    expect(pick(log, { allowed: (m) => m.kind !== "throw" })).toBe("jab");
    expect(pick(play([6, 3, 2, 1, 4], ["HP"]), { allowed: () => true })).toBe("grab");
  });

  it("in the air only air moves", () => {
    expect(pick(play([5], ["HK"]), { air: true })).toBe("air");
    expect(pick(play([5], ["LP"]), { air: true })).toBe(null);
  });

  it("a press is remembered for a few frames (buffer), not forever", () => {
    const log = play([5], ["HP"]);
    for (let i = 0; i < 6; i++) log.push(100 + i, 5);
    expect(pick(log)).toBe("hook");
    for (let i = 0; i < 6; i++) log.push(200 + i, 5);
    expect(pick(log)).toBe(null);
  });
});

describe("the pad's left stick", async () => {
  const { padMove } = await import("../brawler/input.js");
  const none = [];
  it("walks at a little tilt and runs pushed all the way, so a mobbed hero can get away", () => {
    expect(padMove([0.5, 0], none).run).toBe(false);
    expect(padMove([0.95, 0], none).run).toBe(true);
    expect(padMove([0.7, -0.7], none).run).toBe(true); // diagonals too
  });
  it("does not run while guarding, RT (the special button) does not run, and the d-pad walks", () => {
    const rb = []; rb[5] = true;
    const rt = []; rt[7] = true;
    const right = []; right[15] = true;
    expect(padMove([1, 0], rb).run).toBe(false);
    expect(padMove([0.4, 0], rt).run).toBe(false);
    expect(padMove([1, 0], rt).run).toBe(true);
    expect(padMove([0, 0], right)).toMatchObject({ x: 1, run: false });
  });
});

describe("motions on a top-down stick, drawn toward any foe", () => {
  // octants of the stick on the ground: 0 = +x, 2 = +y, 4 = -x, 6 = -y; the fighter faces +x (octant 0)
  const DIGIT_AT_FACING_0 = { 0: 6, 1: 9, 2: 8, 3: 7, 4: 4, 5: 1, 6: 2, 7: 3 };
  /** Feed absolute stick octants (null = neutral), each held `hold` frames, then press on the last. */
  function drawn(octs, buttons, hold = 2) {
    const log = new InputLog();
    let f = 0;
    const d = (o) => (o == null ? 5 : DIGIT_AT_FACING_0[o]);
    for (const o of octs) for (let i = 0; i < hold; i++) log.push(f++, d(o), [], [], o);
    log.push(f++, d(octs.at(-1)), buttons, [], octs.at(-1));
    return log;
  }

  it("a quarter circle ending toward a foe off to the side (not where the fighter faces) is 236, aimed that way", () => {
    // forward is +y (octant 2): 236 there is octants 0 (its "2" side... the fighter's right), 1, 2
    const want = wanted(drawn([0, 1, 2], ["LP"]), LIST, { meter: 0 });
    expect(want.key).toBe("palm");
    expect(want.dir).toBe(2);
  });

  it("drawn round the other way, it is the same quarter circle", () => {
    const want = wanted(drawn([4, 3, 2], ["LP"]), LIST, { meter: 0 });
    expect(want.key).toBe("palm");
    expect(want.dir).toBe(2);
  });

  it("a motion drawn toward where the fighter faces keeps that way", () => {
    expect(wanted(drawn([6, 7, 0], ["LP"]), LIST, { meter: 0 }).dir).toBe(0);
  });

  it("a quarter circle spread over a third of a second still counts", () => {
    expect(wanted(drawn([6, 7, 0], ["LP"], 6), LIST, { meter: 0 })?.key).toBe("palm");
  });

  it("a straight push and a punch is a punch, not a special", () => {
    expect(wanted(drawn([2, 2, 2], ["LP"]), LIST, { meter: 0 })?.key).toBe("jab");
  });
});

describe("the special button (SP): a special without the motion, as SF6's modern controls", () => {
  const ASSISTED = ordered({
    ...MOVES,
    palm: { input: "236P", kind: "special", assist: "5" },
    crane: { input: "623P", kind: "special", assist: "6" },
    wheel: { input: "214K", kind: "special", assist: "4" },
    super: { input: "236236P", kind: "super", meter: 100, assist: "2" },
  });
  const sp = (log, ctx = {}) => wanted(log, ASSISTED, { meter: 0, ...ctx });

  it("alone, toward the foe and away from it are three specials", () => {
    expect(sp(play([5], ["SP"]))?.key).toBe("palm");
    expect(sp(play([6], ["SP"]))?.key).toBe("crane");
    expect(sp(play([9], ["SP"]))?.key).toBe("crane");
    expect(sp(play([4], ["SP"]))?.key).toBe("wheel");
    expect(sp(play([1], ["SP"]))?.key).toBe("wheel");
  });

  it("crouching with a full bar is the super; without the bar it is the plain special", () => {
    expect(sp(play([5], ["SP"]), { crouch: true, meter: 100 })?.key).toBe("super");
    expect(sp(play([5], ["SP"]), { crouch: true, meter: 40 })?.key).toBe("palm");
  });

  it("a button that names its strength: kick specials come out as a kick, others as a punch", () => {
    expect(sp(play([4], ["SP"]))?.button).toBe("HK");
    expect(sp(play([5], ["SP"]))?.button).toBe("HP");
  });

  it("a move list with no assists ignores the button", () => {
    expect(pick(play([6], ["SP"]))).toBe(null);
  });

  it("the drawn motions still work beside it", () => {
    expect(sp(play([6, 2, 3], ["LP"]))?.key).toBe("crane");
  });
});
