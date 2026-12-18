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
    expect(pick(play([2, 3, 6], ["LP"], 9))).toBe("jab");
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
  it("does not run while guarding, runs with RT at any tilt, and the d-pad walks", () => {
    const rb = []; rb[5] = true;
    const rt = []; rt[7] = true;
    const right = []; right[15] = true;
    expect(padMove([1, 0], rb).run).toBe(false);
    expect(padMove([0.4, 0], rt).run).toBe(true);
    expect(padMove([0, 0], right)).toMatchObject({ x: 1, run: false });
  });
});
