// The demo (brawler/demo.js, ?demo=1): every move of the hero and its combos, played one at a time on a dummy that
// stands still, so each can be watched slowed down.
import { describe, expect, it } from "vitest";
import { BrawlSim } from "../brawler/sim.js";
import { Demo, demoList, framesFor } from "../brawler/demo.js";
import { CHARS, GAME, MOVES } from "./brawler_fixture.js";

describe("the demo's list", () => {
  it("has every move the hero can start, normals first, then specials, super and throw, then combos", () => {
    const list = demoList(GAME);
    const singles = list.filter((e) => e.seq.length === 1).map((e) => e.seq[0]);
    const startable = Object.keys(MOVES).filter((k) => MOVES[k].kind !== "follow");
    expect(new Set(singles)).toEqual(new Set(startable));
    const kinds = singles.map((k) => MOVES[k].kind);
    expect(kinds.indexOf("special")).toBeGreaterThan(kinds.lastIndexOf("normal"));
    expect(list.at(-1).seq.length).toBeGreaterThan(1);
  });

  it("each entry says how it is done", () => {
    for (const e of demoList(GAME)) expect(e.how).toMatch(/\S/);
  });
});

describe("the frames that do a move", () => {
  it("a motion is drawn toward the foe and the button pressed on its last step", () => {
    const fr = framesFor(MOVES.rise);
    expect(fr.at(-1).pressed).toEqual(["HP"]);
    expect(fr[0].sx).toBe(1); // 6: toward the foe (it stands at +x)
  });
  it("a jumping blow jumps first, a crouching one crouches, a throw presses both buttons", () => {
    expect(framesFor(MOVES.jump_kick)[0].jump).toBe(true);
    expect(framesFor(MOVES.low_jab).at(-1)).toMatchObject({ crouch: true, pressed: ["LP"] });
    expect(framesFor(MOVES.toss).at(-1).pressed).toEqual(["LP", "LK"]);
  });
});

describe("the demo on a sim", () => {
  it("plays every entry in turn and the hero really does each move", () => {
    const sim = new BrawlSim(GAME, CHARS, 3);
    sim.start();
    const demo = new Demo(sim, GAME);
    const seen = new Set();
    const done = new Set();
    for (let i = 0; i < 20000 && demo.index < demo.list.length; i++) {
      sim.step(demo.controls());
      sim.drain();
      if (sim.player.moveKey) seen.add(`${demo.index}:${sim.player.moveKey}`);
      done.add(demo.index);
    }
    expect(demo.index).toBe(demo.list.length);
    demo.list.forEach((e, i) => {
      for (const k of e.seq) expect(seen.has(`${i}:${k}`), `${e.title}: ${k}`).toBe(true);
    });
    expect(sim.player.state).not.toBe("ko");
  });
});

describe("a crouching combo", () => {
  it("keeps the crouch held between its blows", () => {
    const game = { ...GAME, fighters: { ...GAME.fighters, hero: { ...GAME.fighters.hero, combos: [{ name: "Low", seq: ["low_jab", "low_upper"] }] } } };
    const sim = new BrawlSim(game, CHARS, 3);
    sim.start();
    const demo = new Demo(sim, game);
    const at = demo.list.findIndex((e) => e.title === "Combo: Low");
    demo.go(at);
    const seen = new Set();
    for (let i = 0; i < 400 && demo.index === at; i++) {
      sim.step(demo.controls());
      sim.drain();
      if (sim.player.moveKey) seen.add(sim.player.moveKey);
    }
    expect(seen.has("low_upper")).toBe(true);
    expect(seen.has("hook")).toBe(false);
  });
});

describe("a combo that repeats a blow", () => {
  it("waits for the second jab to begin before throwing the heavy", () => {
    const game = { ...GAME, fighters: { ...GAME.fighters, hero: { ...GAME.fighters.hero, combos: [{ name: "Twice", seq: ["low_jab", "low_jab", "sweep"] }] } } };
    const sim = new BrawlSim(game, CHARS, 3);
    sim.start();
    const demo = new Demo(sim, game);
    const at = demo.list.findIndex((e) => e.title === "Combo: Twice");
    demo.go(at);
    const keys = [];
    for (let i = 0; i < 600 && demo.index === at; i++) {
      const before = sim.player.starts ?? 0;
      sim.step(demo.controls());
      sim.drain();
      if ((sim.player.starts ?? 0) > before) keys.push(sim.player.moveKey);
    }
    expect(keys).toEqual(["low_jab", "low_jab", "sweep"]);
  });
});
