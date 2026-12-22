// Things picked up off the street (brawler/arms.js): who takes them, what they do, when they are let go or break.
import { describe, expect, it } from "vitest";
import { ARMS, armedMoves, scatter } from "../brawler/arms.js";
import { BrawlSim } from "../brawler/sim.js";
import { CHARS, FPS, GAME, MOVES, clip, press, run } from "./brawler_fixture.js";

/** The fixture's fighters with a stick's clips: the tip a metre past the fist. */
function armedChars() {
  const add = (c) => {
    const swing = clip(0.7, [{ window: [0.2, 0.32], limb: "tip", reach: 1.6, low: false }]);
    const smash = clip(0.9, [{ window: [0.35, 0.5], limb: "tip", reach: 1.6, low: false }]);
    for (const c of [swing, smash]) c.limbs.rfist = c.limbs.tip.map(([x, y, z]) => [Math.max(0.25, x - 1), y, z]);
    return { ...c, clips: { ...c.clips, arm_idle: clip(1), arm_walk: clip(1), arm_run: clip(0.6), arm_swing: swing, arm_smash: smash } };
  };
  return { a: add(CHARS.a), b: add(CHARS.b) };
}

function yard(over = {}, arms = [{ id: 1, kind: "pole", x: 0.5, y: 0, yaw: 0, uses: 7 }]) {
  const game = { ...GAME, fighters: { ...GAME.fighters, dummy: { ...GAME.fighters.dummy, ...over } } };
  const sim = new BrawlSim(game, armedChars(), 3, {});
  sim.start();
  sim.state = "fight";
  const p = sim.player;
  const d = sim.fighters.find((f) => f.team === "enemy");
  Object.assign(p, { x: 0, y: 0, yaw: 0 });
  Object.assign(d, { x: 2.2, y: 0, yaw: Math.PI });
  d.def = { ...d.def, ai: { skill: 0, aggro: 0 } };
  d.memory.plan = { range: 2.2 };
  d.memory.next = d.memory.seekAt = 1e9;
  sim.arms = arms.map((a) => ({ ...a }));
  return { sim, p, d };
}

describe("where they lie", () => {
  const spec = { spots: [[1, 0], [5, 0], [9, 0], [13, 0]], kinds: ["pole", "bench"], chance: 0.5 };
  const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
  it("differs from game to game, and is the same for the same seed", () => {
    const a = JSON.stringify(scatter(spec, seeded(7)));
    expect(JSON.stringify(scatter(spec, seeded(7)))).toBe(a);
    const all = new Set([1, 2, 3, 4, 5, 6].map((s) => JSON.stringify(scatter(spec, seeded(s * 999)))));
    expect(all.size).toBeGreaterThan(2);
  });
  it("chance 0 leaves none, 1 fills every spot, and no spec is none", () => {
    expect(scatter({ ...spec, chance: 0 }, seeded(3))).toEqual([]);
    expect(scatter({ ...spec, chance: 1 }, seeded(3))).toHaveLength(4);
    expect(scatter(undefined, seeded(3))).toEqual([]);
  });
});

describe("the hero", () => {
  it("picks one up with a light punch beside it, then swings it", () => {
    const { sim, p } = yard();
    const ev = run(sim, 40, (i) => (i === 0 ? press("LP") : {}));
    expect(p.arm?.kind).toBe("pole");
    expect(sim.arms).toEqual([]);
    expect(ev.some((e) => e.type === "pickup" && e.f === p)).toBe(true);
    run(sim, 2, (i) => (i === 0 ? press("LP") : {}));
    expect(p.moveKey).toBe("arm_swing");
    expect(p.moves.sweep).toBeDefined(); // the kicks stay
  });
  it("reaches a foe no fist would, and hurts it more", () => {
    const { sim, p, d } = yard({}, []);
    sim.take(p, { id: 9, kind: "pole", uses: 7 });
    d.x = 1.9;
    const hp = d.hp;
    run(sim, 40, (i) => (i === 0 ? press("LP") : {}));
    expect(hp - d.hp).toBeGreaterThanOrEqual(ARMS.pole.swing);
    expect(p.arm.uses).toBe(6);
  });
  it("breaks it with the last blow and has fists again", () => {
    const { sim, p, d } = yard({}, []);
    sim.take(p, { id: 9, kind: "pole", uses: 1 });
    d.x = 1.7;
    const ev = run(sim, 60, (i) => (i === 0 ? press("LP") : {}));
    expect(ev.some((e) => e.type === "arm_break")).toBe(true);
    expect(p.arm).toBeNull();
    expect(p.moves.jab).toBeDefined();
  });
});

describe("a foe", () => {
  it("goes for one lying near and comes back armed", () => {
    const { sim, p, d } = yard({}, [{ id: 1, kind: "bench", x: 4, y: 0.5, yaw: 0, uses: 4 }]);
    p.x = -3;
    d.memory.seekAt = 0;
    d.def = { ...d.def, ai: { skill: 0, aggro: 1 } };
    const ev = run(sim, 300);
    expect(ev.some((e) => e.type === "pickup" && e.f === d && e.kind === "bench")).toBe(true);
  });
  it("drops it where he falls, for the next hand", () => {
    const { sim, p, d } = yard({}, []);
    sim.take(d, { id: 9, kind: "pole", uses: 5 });
    sim.hit(p, d, MOVES.sweep, [d.x, d.y, 0.5], 0, true);
    run(sim, 30);
    expect(d.arm).toBeNull();
    expect(d.moves).toBe(d.bare);
    expect(sim.arms).toHaveLength(1);
    expect(sim.arms[0]).toMatchObject({ kind: "pole", uses: 5 });
  });
  it("who came with a spear keeps it when floored, and leaves it when beaten", () => {
    const { sim, p, d } = yard({ arm: "spear" }, []);
    expect(d.arm).toMatchObject({ kind: "spear", own: true });
    sim.hit(p, d, MOVES.sweep, [d.x, d.y, 0.5], 0, true);
    run(sim, 20);
    expect(d.arm).not.toBeNull();
    sim.hit(p, d, { ...MOVES.sweep, damage: 9999 }, [d.x, d.y, 0.5], 0, true);
    run(sim, 5);
    expect(sim.arms.map((a) => a.kind)).toEqual(["spear"]);
    expect(sim.arms[0].uses).toBeLessThan(20); // in another's hands it wears out
  });
  it("forgets what it meant to do with its fists when its hands fill or empty", () => {
    const { sim, d } = yard({}, []);
    Object.assign(d.memory, { plan: { range: 1, move: "jab" }, warn: { key: "wheel", until: 1e9 }, next: 1e9 });
    sim.take(d, { id: 9, kind: "pole", uses: 5 });
    expect(() => run(sim, 30)).not.toThrow();
    d.memory.plan = { range: 1, move: "arm_swing" };
    sim.lose(d);
    expect(() => run(sim, 30)).not.toThrow();
  });
  it("a long brawl with things lying about never trips", () => {
    for (const seed of [1, 2, 3]) {
      const arms = { spots: [[-3, 0], [0, 3], [3, 0], [0, -3], [2, 2]], kinds: ["pole", "bench", "umbrella", "bamboo"], chance: 1 };
      const sim = new BrawlSim({ ...GAME, arena: { ...GAME.arena, arms } }, armedChars(), seed, { autoplay: true });
      sim.start();
      const seen = new Set();
      for (let i = 0; i < 60 * 90 && !["won", "lost"].includes(sim.state); i++) {
        if (sim.state === "boon") sim.chooseBoon(sim.choices[0].id);
        sim.step({});
        for (const e of sim.drain()) seen.add(e.type);
      }
      expect(seen.has("pickup")).toBe(true);
    }
  });
  it("a boss does not stoop for one", () => {
    const { sim, d } = yard({ boss: true }, [{ id: 1, kind: "pole", x: 3, y: 0, yaw: 0, uses: 5 }]);
    d.memory.seekAt = 0;
    run(sim, 200);
    expect(d.arm).toBeNull();
  });
});

describe("the moves in hand", () => {
  it("a foe keeps no fists, the hero keeps all but his punches", () => {
    expect(Object.keys(armedMoves(MOVES, "pole", true))).toEqual(expect.arrayContaining(["arm_swing", "arm_smash", "sweep", "palm", "rush", "low_jab"]));
    expect(armedMoves(MOVES, "pole", true).jab).toBeUndefined();
    expect(Object.keys(armedMoves(MOVES, "pole", false)).sort()).toEqual(["arm_smash", "arm_swing", "wheel"]);
  });
  it("frames per second of the fixture are what the sim reads", () => expect(FPS).toBe(30));
});

describe("a pair of blades", () => {
  it("dropped by one who knew them, serves another as one sword, with the clips he has", () => {
    const { sim, p, d } = yard({}, []);
    sim.take(p, { id: 9, kind: "blades", uses: 9 });
    expect(p.moves.arm_swing.clip).toBe("arm_swing");
    d.x = 1.6;
    expect(() => run(sim, 60, (i) => (i === 0 ? press("LP") : {}))).not.toThrow();
  });
  const sheet = { ...MOVES, whirl: { clip: "wheel", input: "214P", kind: "special", armed: true, damage: 90, tier: "heavy", guard: "mid", on_hit: "knockdown", travel: 1 } };
  it("has its own clips, and lends its reach to the specials done with it", () => {
    const m = armedMoves(sheet, "blades", false, 1, "dual");
    expect(m.arm_swing.clip).toBe("dual_swing");
    expect(m.whirl.tip).toBe(ARMS.blades.len);
    expect(m.wheel.tip).toBeUndefined();
  });
});
