// Long chapter levels (game.json "level"): a walkable route with plazas and side rooms, groups of foes posted along
// it that come for the hero when he nears them (nothing rings the fight in), checkpoints, and a computer hero that
// walks the whole chapter.
import { describe, expect, it } from "vitest";
import { clampWalk, fightsOf, groundOf, insideWalk, routeTarget, postsOf, walkOf } from "../brawler/level.js";
import { BrawlSim } from "../brawler/sim.js";
import { chooseBoon } from "../brawler/ai.js";
import { CHARS, GAME } from "./brawler_fixture.js";

const LEVEL = {
  name: "Test Lane",
  start: [0, 2],
  route: [[0, 0], [0, 60], [20, 80]],
  walk: [{ route: true, width: 8 }, { circle: [20, 80], r: 10 }, { rect: [4, 28, 14, 36] }],
  encounters: [
    { name: "Market", at: [0, 20], r: 8, enemies: [{ fighter: "dummy", count: 2 }], boon: true },
    { name: "Plaza", at: [20, 80], r: 9, boss: "dummy" },
  ],
};
const LGAME = { ...GAME, level: LEVEL };

function walkTo(sim, x, y, frames = 900) {
  const p = sim.player;
  for (let i = 0; i < frames && Math.hypot(p.x - x, p.y - y) > 0.6; i++) {
    const a = Math.atan2(y - p.y, x - p.x);
    sim.step({ sx: Math.cos(a), sy: Math.sin(a), run: true });
    sim.drain();
    if (sim.phase === "encounter") return;
  }
}
const fresh = () => {
  const sim = new BrawlSim(LGAME, CHARS, 4);
  sim.start();
  sim.state = "fight";
  return sim;
};

describe("level geometry", () => {
  const walk = walkOf(LEVEL);

  it("the ground under a chapter covers every piece of its walk, with a margin", () => {
    const g = groundOf(LEVEL, 6);
    expect(g.center[0]).toBeCloseTo((-4 - 6 + 30 + 6) / 2);
    expect(g.yard[0]).toBeCloseTo(30 + 6 - (-4 - 6));
    expect(g.yard[1]).toBeCloseTo(90 + 6 - (-4 - 6));
  });

  it("a chapter's fights are its encounters; an arena's are its waves", () => {
    expect(fightsOf(LGAME)).toBe(LEVEL.encounters);
    expect(fightsOf(GAME)).toBe(GAME.waves);
  });

  it("the route is a corridor as wide as its width; plazas and rooms join it", () => {
    expect(insideWalk(walk, 3.9, 30, 0)).toBe(true);
    expect(insideWalk(walk, 4.5, 20, 0)).toBe(false);
    expect(insideWalk(walk, 12, 32, 0)).toBe(true); // the side room
    expect(insideWalk(walk, 27, 80, 0)).toBe(true); // the plaza
  });

  it("a point outside is pulled to the nearest walkable edge, margin in", () => {
    const [x, y] = clampWalk(walk, 9, 10, 0.4);
    expect(x).toBeCloseTo(3.6, 5);
    expect(y).toBeCloseTo(10, 5);
    expect(clampWalk(walk, 1, 1, 0.4)).toEqual([1, 1]);
  });

  it("a group's posts are on its far side, a few metres out, on the walk", () => {
    const pts = postsOf(walk, LEVEL.encounters[0], [0, 14], 3);
    expect(pts.length).toBe(3);
    for (const [x, y] of pts) {
      expect(y).toBeGreaterThan(20);
      expect(Math.hypot(x, y - 20)).toBeLessThan(7);
      expect(insideWalk(walk, x, y, 0.3)).toBe(true);
    }
  });

  it("the way on follows the route a few metres ahead, never past the goal", () => {
    const t = routeTarget(LEVEL, [0.5, 10], [0, 20]);
    expect(t[0]).toBeCloseTo(0, 5);
    expect(t[1]).toBeGreaterThan(10);
    expect(t[1]).toBeLessThanOrEqual(20);
    const corner = routeTarget(LEVEL, [0, 59], [20, 80]);
    expect(corner[0]).toBeGreaterThan(0); // round the bend
  });
});

describe("a level in the sim", () => {
  const foes = (sim) => sim.fighters.filter((f) => f.team === "enemy");
  const wait = (sim, n, c = {}) => {
    for (let i = 0; i < n; i++) (sim.step(c), sim.drain());
  };

  it("starts exploring at the start; the first group already stands at its posts ahead, not about the hero", () => {
    const sim = fresh();
    expect(sim.phase).toBe("explore");
    expect([sim.player.x, sim.player.y]).toEqual([0, 2]);
    expect(foes(sim).length).toBe(2);
    for (const f of foes(sim)) {
      expect(f.memory.asleep).toBe(true);
      expect(f.y).toBeGreaterThan(18);
    }
    // the second group is far off: not out yet
    expect(foes(sim).every((f) => f.memory.group === 0)).toBe(true);
  });

  it("posted foes hold their posts while the hero is far, then come to him when he nears", () => {
    const sim = fresh();
    const posts = foes(sim).map((f) => [f.x, f.y]);
    wait(sim, 120);
    foes(sim).forEach((f, i) => expect(Math.hypot(f.x - posts[i][0], f.y - posts[i][1])).toBeLessThan(0.3));
    walkTo(sim, 0, 20);
    expect(sim.phase).toBe("encounter");
    const p = sim.player;
    expect(Math.hypot(p.x, p.y - 20)).toBeGreaterThan(5); // woke at r = 8, well short of the group's spot
    const far = Math.min(...foes(sim).map((f) => Math.hypot(f.x - p.x, f.y - p.y)));
    wait(sim, 90);
    expect(foes(sim).every((f) => !f.memory.asleep)).toBe(true);
    expect(Math.min(...foes(sim).map((f) => Math.hypot(f.x - p.x, f.y - p.y)))).toBeLessThan(far - 1);
  });

  it("a blow on one posted foe wakes its whole group", () => {
    const sim = fresh();
    foes(sim)[0].hp -= 10;
    wait(sim, 2);
    expect(sim.phase).toBe("encounter");
    expect(foes(sim).every((f) => !f.memory.asleep)).toBe(true);
  });

  it("nothing holds the fight in: the hero can walk away from it", () => {
    const sim = fresh();
    walkTo(sim, 0, 20);
    expect(sim.phase).toBe("encounter");
    expect(sim.ring).toBeUndefined();
    const p = sim.player;
    for (const f of foes(sim)) Object.assign(f, { x: 0, y: 40 }); // out of his way
    wait(sim, 150, { sx: 0, sy: -1, run: true });
    expect(Math.hypot(p.x, p.y - 20)).toBeGreaterThan(11);
  });

  it("clearing a group offers a boon if it gives one, and the walk goes on", () => {
    const sim = fresh();
    walkTo(sim, 0, 20);
    for (const f of foes(sim)) Object.assign(f, { state: "ko", hp: 0 });
    for (let i = 0; i < 200 && sim.state !== "boon"; i++) sim.step();
    const ev = sim.drain();
    expect(ev.some((e) => e.type === "cleared")).toBe(true);
    expect(sim.state).toBe("boon");
    sim.chooseBoon(sim.choices[0].id);
    expect(sim.state).toBe("fight");
    expect(sim.phase).toBe("explore");
    expect(sim.wave).toBe(1);
  });

  it("a loss restarts at the last checkpoint, the encounter not cleared", () => {
    const sim = fresh();
    walkTo(sim, 0, 20);
    for (const f of sim.fighters) if (f.team === "enemy") Object.assign(f, { state: "ko", hp: 0 });
    for (let i = 0; i < 200 && sim.state !== "boon"; i++) sim.step();
    sim.chooseBoon(sim.choices[0].id);
    walkTo(sim, 20, 80, 3000);
    expect(sim.phase).toBe("encounter");
    sim.state = "lost";
    sim.retry();
    expect(sim.phase).toBe("explore");
    expect(Math.hypot(sim.player.x - 0, sim.player.y - 20)).toBeLessThan(1);
    expect(sim.fighters.filter((f) => f.team === "enemy").length).toBe(0);
    expect(sim.wave).toBe(1);
  });

  it("the computer hero walks the whole chapter and wins it", () => {
    const sim = new BrawlSim(LGAME, CHARS, 7, { autoplay: true });
    sim.start();
    for (let i = 0; i < 60 * 60 * 4 && !["won", "lost"].includes(sim.state); i++) {
      if (sim.state === "boon") sim.chooseBoon(chooseBoon(sim));
      sim.step();
      sim.drain();
    }
    expect(sim.state).toBe("won");
    expect(sim.stats.cleared).toBe(2);
  });
});
