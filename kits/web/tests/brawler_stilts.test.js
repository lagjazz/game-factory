// The stilt walkers of the lantern fair (fighter "stilts"): only their legs bring them down.
import { describe, expect, it } from "vitest";
import { GAME, MOVES, duel, run } from "./brawler_fixture.js";

const high = { ...MOVES.hook, damage: 100, on_hit: "knockdown", tier: "heavy" };
function walker() {
  const g = duel(1.0);
  g.d.stilts = 0.9;
  return g;
}

describe("one on stilts", () => {
  it("only sways under a blow at the body, however heavy", () => {
    const { sim, p, d } = walker();
    const hp = d.hp;
    sim.hit(p, d, high, [d.x, d.y, 1.6], 0);
    expect(d.state).toBe("hitstun");
    expect(hp - d.hp).toBeLessThan(75);
    expect(d.stilts).toBe(0.9);
  });
  it("comes down from its height when a leg is swept, and fights on without them", () => {
    const { sim, p, d } = walker();
    sim.hit(p, d, MOVES.low_jab, [d.x, d.y, 0.3], 0);
    expect(d.stilts).toBe(0);
    expect(d.z).toBeGreaterThan(0.8);
    const ev = run(sim, 180);
    expect(ev.filter((e) => e.type === "topple")).toHaveLength(1);
    expect(ev.some((e) => e.type === "land" && e.heavy)).toBe(true);
    expect(d.z).toBe(0);
    const hp = d.hp;
    sim.hit(p, d, high, [d.x, d.y, 1.2], 0);
    expect(hp - d.hp).toBeGreaterThan(60); // an ordinary man again
  });
  it("falls from up there when beaten", () => {
    const { sim, p, d } = walker();
    d.hp = 5;
    sim.hit(p, d, MOVES.sweep, [d.x, d.y, 0.3], 0);
    expect(d.state).toBe("ko");
    run(sim, 120);
    expect(d.z).toBe(0);
  });
  it("is given its stilts by its sheet", () => {
    expect(GAME.fighters.dummy.stilts).toBeUndefined();
    const { sim } = duel();
    sim.game = { ...sim.game, fighters: { ...sim.game.fighters, tall: { ...sim.game.fighters.dummy, stilts: 0.85 } } };
    expect(sim.spawn("tall", "enemy", 3, 0).stilts).toBe(0.85);
  });
});
