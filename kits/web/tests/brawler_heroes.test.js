// A second hero to choose on the title screen (brawler/heroes.js; user, 2026-12: a woman fighter with her own moves).
// The choice makes a new game with that hero as the player; the cutscenes' hero lines follow whoever plays.
import { describe, expect, it } from "vitest";
import { BrawlSim } from "../brawler/sim.js";
import { heroesOf, nextHero, withHero } from "../brawler/heroes.js";
import { LINE_MIN } from "../brawler/scenes.js";
import { CHARS, GAME, MOVES } from "./brawler_fixture.js";

const TWO = {
  ...GAME,
  fighters: { ...GAME.fighters, heroine: { ...GAME.fighters.hero, name: "Heroine", call: "燕", moves: "m" } },
  heroes: ["hero", "heroine"],
};

describe("choosing a hero", () => {
  it("offers the heroes, or the player alone", () => {
    expect(heroesOf(TWO)).toEqual(["hero", "heroine"]);
    expect(heroesOf(GAME)).toEqual(["hero"]);
  });

  it("steps round the list both ways", () => {
    expect(nextHero(TWO, "hero", 1)).toBe("heroine");
    expect(nextHero(TWO, "heroine", 1)).toBe("hero");
    expect(nextHero(TWO, "hero", -1)).toBe("heroine");
    expect(nextHero(GAME, "hero", 1)).toBe("hero");
  });

  it("makes a new game with the chosen hero as the player, and leaves the old one be", () => {
    const g = withHero(TWO, "heroine");
    expect(g.player).toBe("heroine");
    expect(TWO.player).toBe("hero");
    expect(withHero(TWO, "hero")).toBe(TWO);
    expect(withHero(TWO, "dummy")).toBe(TWO); // not a hero: no change
    const sim = new BrawlSim(g, CHARS, 3);
    sim.start();
    expect(sim.player.key).toBe("heroine");
    expect(sim.player.moves).toEqual(MOVES);
  });
});

const LEVEL = {
  name: "Test", start: [0, 0], route: [[0, 0], [40, 0]], walk: [{ route: true, width: 6 }],
  encounters: [{ name: "Pair", at: [12, 0], r: 6, enemies: [{ fighter: "dummy", count: 1 }] }],
  scenes: { start: [{ who: "hero", as: "金", say: "Let's go." }, { who: "dummy", say: "Boy!", by: { heroine: "Girl!" } }] },
};
const linesOf = (game) => {
  const sim = new BrawlSim({ ...game, arena: { ...game.arena, style: "street" }, level: LEVEL }, CHARS, 3);
  sim.start();
  const out = sim.drain().filter((e) => e.type === "line");
  for (let i = 0; i <= LINE_MIN; i++) sim.step({});
  sim.step({ pressed: ["LP"] });
  return [...out, ...sim.drain().filter((e) => e.type === "line")];
};

describe("the cutscenes with another hero", () => {
  it("the default hero speaks the lines as written", () => {
    const [mine, theirs] = linesOf(TWO);
    expect(mine).toMatchObject({ name: "金", say: "Let's go." });
    expect(mine.f.key).toBe("hero");
    expect(theirs.say).toBe("Boy!");
  });

  it("a hero's line goes to whoever plays, under that hero's short name, and by gives a foe other words", () => {
    const [mine, theirs] = linesOf(withHero(TWO, "heroine"));
    expect(mine).toMatchObject({ name: "燕", say: "Let's go." });
    expect(mine.f.key).toBe("heroine");
    expect(theirs.say).toBe("Girl!");
  });
});
