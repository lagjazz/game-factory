import { describe, expect, it } from "vitest";
import { levelCount, levelOf, reached, markWon, isPerfect, markPerfect, stars, startMoney, PERFECT_BONUS } from "../td/levels.js";

const game = { title: "Iron", money: 100, map: { theme: "field" }, waves: [1], towers: { a: 1 }, levels: [{ title: "Old Town", money: 300, map: { theme: "city" } }] };
const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};

describe("levels", () => {
  it("level 1 is the game itself; later ones change only what they name", () => {
    expect(levelCount(game)).toBe(2);
    expect(levelCount({ title: "x" })).toBe(1);
    const one = levelOf(game, 1);
    expect(one.title).toBe("Iron");
    expect(one.levels).toBeUndefined();
    const two = levelOf(game, 2);
    expect(two).toMatchObject({ title: "Old Town", money: 300, waves: [1], towers: { a: 1 }, map: { theme: "city" } });
  });
  it("a level number out of range falls back to the nearest one", () => {
    expect(levelOf(game, 9).title).toBe("Old Town");
    expect(levelOf(game, 0).title).toBe("Iron");
    expect(levelOf(game, NaN).title).toBe("Iron");
  });
  it("winning a level opens the next, and it is remembered", () => {
    const store = memory();
    expect(reached(game, store)).toBe(1);
    markWon(game, 1, store);
    expect(reached(game, store)).toBe(2);
    markWon(game, 2, store);
    expect(reached(game, store)).toBe(2); // there is no third
    markWon(game, 1, store);
    expect(reached(game, store)).toBe(2); // winning an earlier level again takes nothing away
  });
  it("a broken or missing store still lets you play level 1", () => {
    expect(reached(game, null)).toBe(1);
    expect(reached(game, { getItem: () => { throw new Error("blocked"); } })).toBe(1);
    expect(() => markWon(game, 1, { setItem: () => { throw new Error("full"); } })).not.toThrow();
  });
});

describe("perfect wins", () => {
  const game = { title: "T", money: 500, lives: 20, levels: [{ title: "two", money: 400 }, { title: "three" }] };
  const memory = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  };
  it("count only when no life was lost", () => {
    expect(isPerfect(game, "win", 20)).toBe(true);
    expect(isPerfect(game, "win", 19)).toBe(false);
    expect(isPerfect(game, "lose", 20)).toBe(false);
  });
  it("are remembered as stars, one per level", () => {
    const store = memory();
    markPerfect(game, 2, store);
    markPerfect(game, 2, store);
    expect(stars(game, store)).toEqual([2]);
  });
  it("give the next level more money to start with", () => {
    const store = memory();
    expect(startMoney(game, 2, store)).toBe(400);
    markPerfect(game, 1, store);
    expect(startMoney(game, 2, store)).toBe(Math.round(400 * (1 + PERFECT_BONUS)));
    expect(startMoney(game, 1, store)).toBe(500);
    expect(startMoney(game, 3, store)).toBe(500); // level 3 keeps level 1's money; level 2 was not perfect
  });
  it("survive a store that throws", () => {
    const bad = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
    expect(() => markPerfect(game, 1, bad)).not.toThrow();
    expect(stars(game, bad)).toEqual([]);
  });
});
