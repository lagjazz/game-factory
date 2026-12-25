// Moves that keep the motion they were made with (flow), and one button that goes on through a string of blows (clips).
import { describe, expect, it } from "vitest";
import { tempoAt } from "../brawler/rules.js";
import { duel, idle, MOVES, press } from "./brawler_fixture.js";

describe("flow", () => {
  it("plays a normal at its own speed from beginning to end", () => {
    const first = [0.2, 0.3];
    for (const t of [0.05, 0.25, 0.32, 0.6]) for (const linked of [false, true]) expect(tempoAt({ ...MOVES.hook, flow: true }, t, first, first, linked)).toBe(1);
    expect(tempoAt(MOVES.hook, 0.05, first, first)).not.toBe(1);
  });
});

describe("clips", () => {
  const STRING = { ...MOVES.jab, clips: ["jab", "hook"] };
  const seen = (move, frames = 90) => {
    const { sim, p } = duel(0.95);
    p.moves = { ...p.moves, jab: move };
    const out = [];
    for (let i = 0; i < frames; i++) {
      sim.step(i % 6 === 0 ? press("LP") : idle);
      if (p.state === "attack" && p.starts !== out.at(-1)?.start) out.push({ start: p.starts, clip: p.clip, row: p.row === p.char.clips[p.clip] });
    }
    return out;
  };
  it("shows the next motion each time the button is pressed again in a chain", () => {
    const all = seen(STRING);
    expect(all.slice(0, 3).map((q) => q.clip)).toEqual(["jab", "hook", "jab"]);
    expect(all.every((q) => q.row)).toBe(true); // the blow's window is that of the motion shown
  });
  it("leaves the move of the others as it was", () => {
    expect(new Set(seen(MOVES.jab).map((q) => q.clip))).toEqual(new Set(["jab"]));
    expect(STRING.clip).toBe("jab");
  });
});
