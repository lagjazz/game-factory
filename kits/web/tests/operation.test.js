import { describe, expect, it } from "vitest";
import { seeded } from "../core/sim.js";
import { SIGHT } from "../shooter/sense.js";
import { applyCard, CARDS, deal } from "../shooter/op/cards.js";
import { grade, XP } from "../shooter/op/grade.js";
import { afterSortie, choose, fitOnes, newSquad, PAIRS, rankOf, RANKS, recruit, withSquad } from "../shooter/op/squad.js";
import { load, save } from "../shooter/op/store.js";
import { newWar, openNodes, settle, withThreat } from "../shooter/op/war.js";
import { intelSpot, playable, sortieGame } from "../shooter/op/sortie.js";
import { Shooter, STEP } from "../shooter/sim.js";
import brief from "../specs/level_route.json";
import example from "../specs/shooter.json";

const OP = {
  title: "Test front",
  armory: ["rifle"],
  briefs: { route: brief },
  nodes: [
    { id: "a", name: "Rail yard", at: [10, 80], links: ["b", "c"], brief: "route", threat: 1, start: true, reward: { weapon: "shotgun" } },
    { id: "b", name: "Old town", at: [40, 60], links: ["a", "d"], brief: "route", threat: 2, reward: { parts: 4 } },
    { id: "c", name: "Market", at: [40, 90], links: ["a", "d"], brief: "route", threat: 2, lighting: "night", reward: { weapon: "sniper" } },
    { id: "d", name: "Citadel", at: [80, 70], links: ["b", "c"], brief: "route", threat: 3, final: true, needs: 2 },
  ],
};
const WHOLE = { ...example, operation: OP };

describe("intel cards", () => {
  it("deals three different cards, the same for the same dice", () => {
    const a = deal(seeded(5));
    expect(a).toHaveLength(3);
    expect(new Set(a).size).toBe(3);
    expect(deal(seeded(5))).toEqual(a);
    for (const id of a) expect(CARDS[id]).toBeTruthy();
  });

  it("every card trades risk for reward: more danger pays more", () => {
    for (const c of Object.values(CARDS)) {
      expect(c.name && c.text).toBeTruthy();
      if (c.risk > 0) expect(c.reward).toBeGreaterThan(1);
      if (c.risk < 0) expect(c.reward).toBeLessThan(1);
    }
  });

  it("a night raid darkens the sortie and shortens the enemy's sight", () => {
    const out = applyCard("night", { game: example, brief });
    expect(out.lighting).toBe("night");
    const trooper = out.game.units.trooper;
    expect(trooper.sight).toBeCloseTo(SIGHT.range * 0.7);
    expect(example.units.trooper.sight).toBeUndefined(); // the original is untouched
  });

  it("an armoured company adds a tank to the last fight of the route", () => {
    const out = applyCard("armour", { game: example, brief });
    const fights = (b) => b.rows.flat().filter((c) => c.fight);
    expect(fights(out.brief).at(-1).fight.tank).toBe((fights(brief).at(-1).fight.tank ?? 0) + 1);
    expect(fights(brief).at(-1).fight.tank ?? 0).toBe(fights(brief).at(-1).fight.tank ?? 0);
  });

  it("veterans are quicker, not tougher", () => {
    const out = applyCard("veterans", { game: example, brief });
    expect(out.game.units.trooper.hp).toBe(example.units.trooper.hp);
    expect(out.game.units.trooper.skill).toBeGreaterThan(example.units.trooper.skill);
    expect(out.game.units.trooper.react).toBeLessThan(example.units.trooper.react);
  });
});

describe("grade", () => {
  const base = { won: true, seconds: 400, par: 600, shots: 100, hits: 50, hurt: 0, hp: 100, allyAlive: true, intel: true };
  it("a clean, quick, accurate win is an S", () => {
    expect(grade(base).letter).toBe("S");
  });
  it("slow, wasteful and wounded is worse", () => {
    const g = grade({ ...base, seconds: 1500, hits: 10, hurt: 180, allyAlive: false, intel: false });
    expect(["C", "D"]).toContain(g.letter);
    expect(g.score).toBeLessThan(grade(base).score);
  });
  it("a lost sortie has no letter but still teaches a little", () => {
    const g = grade({ ...base, won: false });
    expect(g.letter).toBe("-");
    expect(XP[g.letter]).toBe(1);
  });
  it("every part of the score is shown", () => {
    expect(Object.keys(grade(base).parts).sort()).toEqual(["accuracy", "ally", "health", "intel", "time"]);
  });
});

describe("squad", () => {
  it("three named soldiers, all fit, no two alike", () => {
    const s = newSquad(seeded(2));
    expect(s).toHaveLength(3);
    expect(new Set(s.map((x) => x.name)).size).toBe(3);
    expect(fitOnes(s)).toHaveLength(3);
  });

  it("experience brings ranks, each rank a choice of two skills", () => {
    let s = recruit(seeded(1), []);
    s = afterSortie(s, { xp: RANKS[1], wounded: 0 });
    expect(rankOf(s.xp)).toBe(2);
    expect(s.pending).toBe(1);
    expect(() => choose(s, PAIRS[1][0])).toThrow(); // only the pair of the rank it reached
    s = choose(s, PAIRS[0][1]);
    expect(s.skills).toEqual([PAIRS[0][1]]);
    expect(s.pending).toBe(0);
  });

  it("the wounded sit out, and heal one sortie at a time", () => {
    let s = recruit(seeded(1), []);
    s = afterSortie(s, { xp: 1, wounded: 2 });
    expect(fitOnes([s])).toHaveLength(0);
    s = afterSortie(s, { xp: 0, wounded: 0, rested: true });
    s = afterSortie(s, { xp: 0, wounded: 0, rested: true });
    expect(fitOnes([s])).toHaveLength(1);
  });

  it("skills change how the player plays, not only numbers on a sheet", () => {
    const lead = { ...recruit(seeded(1), []), skills: ["quick_hands", "ghost"] };
    const second = { ...recruit(seeded(2), []), skills: ["tough"] };
    const g = withSquad(example, lead, second);
    expect(g.weapons.rifle.reload).toBeLessThan(example.weapons.rifle.reload);
    expect(g.units.player.stealth).toBeLessThan(1);
    expect(g.units.ally.hp).toBeGreaterThan(example.units.ally.hp);
    expect(g.units.player.name).toBe(lead.name);
    expect(g.weapons.carbine).toEqual(example.weapons.carbine); // the enemy's guns stay as they are
  });
});

describe("war map", () => {
  it("starts with the start nodes open, a squad and the armory", () => {
    const w = newWar(OP, 3);
    expect(openNodes(OP, w)).toEqual(["a"]);
    expect(w.squad).toHaveLength(3);
    expect(w.armory).toEqual(["rifle"]);
  });

  it("taking a node opens its neighbours and pays its reward", () => {
    let w = newWar(OP, 3);
    w = settle(OP, w, { node: "a", won: true, grade: grade({ won: true, seconds: 300, par: 600, shots: 10, hits: 5, hurt: 0, hp: 100, allyAlive: true, intel: false }), card: "night", leader: w.squad[0].id, second: w.squad[1].id, hurt: 0, allyAlive: true });
    expect(w.taken).toContain("a");
    expect(openNodes(OP, w).sort()).toEqual(["b", "c"]);
    expect(w.armory).toContain("shotgun");
    expect(w.parts).toBeGreaterThan(0);
    expect(w.sorties).toBe(1);
  });

  it("the final node needs enough ground taken next to it", () => {
    const w = { ...newWar(OP, 3), taken: ["a", "b"] };
    expect(openNodes(OP, w)).not.toContain("d");
    expect(openNodes(OP, { ...w, taken: ["a", "b", "c"] })).toContain("d");
  });

  it("losing wounds the leader and keeps the node", () => {
    let w = newWar(OP, 3);
    const lead = w.squad[0].id;
    w = settle(OP, w, { node: "a", won: false, grade: grade({ won: false }), card: null, leader: lead, second: w.squad[1].id, hurt: 100, allyAlive: true });
    expect(w.taken).toEqual([]);
    expect(w.squad.find((s) => s.id === lead).wounded).toBeGreaterThan(0);
  });

  it("taking the final node wins the war", () => {
    let w = { ...newWar(OP, 3), taken: ["a", "b", "c"] };
    w = settle(OP, w, { node: "d", won: true, grade: grade({ won: true, seconds: 300, par: 600, shots: 10, hits: 5, hurt: 0, hp: 100, allyAlive: true, intel: true }), card: null, leader: w.squad[0].id, second: w.squad[1].id, hurt: 0, allyAlive: true });
    expect(w.done).toBe(true);
  });

  it("threat makes the enemy smarter, not thicker", () => {
    const g = withThreat(example, 3);
    expect(g.units.trooper.hp).toBe(example.units.trooper.hp);
    expect(g.units.trooper.skill).toBeGreaterThan(example.units.trooper.skill);
  });

  it("there are always two soldiers to send: a recruit joins when too many are hurt", () => {
    let w = newWar(OP, 3);
    for (const s of w.squad.slice(0, 2)) w = { ...w, squad: w.squad.map((x) => (x.id === s.id ? { ...x, wounded: 3 } : x)) };
    w = settle(OP, w, { node: "a", won: false, grade: grade({ won: false }), card: null, leader: w.squad[2].id, second: w.squad[2].id, hurt: 100, allyAlive: true });
    expect(fitOnes(w.squad).length).toBeGreaterThanOrEqual(2);
  });
});

describe("store", () => {
  const mem = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  };
  it("keeps the war between visits", () => {
    const s = mem();
    const w = newWar(OP, 3);
    save(WHOLE, w, s);
    expect(load(WHOLE, s)).toEqual(w);
  });
  it("a broken or old save starts a new war instead of crashing", () => {
    const s = mem();
    s.setItem(`gf-op:${WHOLE.title}`, "{not json");
    expect(load(WHOLE, s)).toBe(null);
    s.setItem(`gf-op:${WHOLE.title}`, JSON.stringify({ version: -1 }));
    expect(load(WHOLE, s)).toBe(null);
  });
});

describe("a sortie", () => {
  const war = newWar(OP, 3);
  const pick = { node: "a", card: "night", leader: war.squad[0].id, second: war.squad[1].id, sidearm: "rifle" };
  it("builds a playable map from the node's brief and a seed", () => {
    const { game, seed } = playable(sortieGame(WHOLE, war, { ...pick, seed: 4 }));
    expect(seed).toBeGreaterThanOrEqual(4);
    expect(game.fights.length).toBeGreaterThan(0);
    expect(game.map.town).toBeTruthy();
    expect(game.lighting).toBe("night");
    expect(game.units.player.name).toBe(war.squad[0].name);
    const s = new Shooter(game, 1);
    for (let i = 0; i < 60; i++) s.step({});
    expect(s.player.alive).toBe(true);
  });

  it("puts the intel deep in enemy ground, somewhere one can walk", () => {
    const { game } = playable(sortieGame(WHOLE, war, { ...pick, seed: 4 }));
    const { at, fight } = intelSpot(game);
    expect(game.intel).toEqual(at);
    const zone = game.fights[fight].zone;
    expect(at[0]).toBeGreaterThanOrEqual(zone[0] - 1);
    expect(at[0]).toBeLessThanOrEqual(zone[2] + 1);
  });

  it("walking over the intel takes it, once", () => {
    const { game } = playable(sortieGame(WHOLE, war, { ...pick, seed: 4 }));
    const s = new Shooter({ ...game, fights: [] }, 1);
    [s.player.x, s.player.y] = game.intel;
    const events = [];
    for (let i = 0; i < 10; i++) events.push(...s.step({}));
    expect(events.filter((e) => e.type === "intel")).toHaveLength(1);
    expect(s.stats.intel).toBe(true);
    void STEP;
  });
});
