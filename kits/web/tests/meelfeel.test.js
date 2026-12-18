import { describe, expect, it } from "vitest";
import { Sim, STEP } from "../core/sim.js";
import { FlatWorld } from "../core/world.js";
import { fakeChar, fakeGame } from "./fake.js";

const ARENA = { start: [0, 0], arena: [-12, -12, 12, 12], waves: [[{ fighter: "grunt", at: [1.4, 0] }]] };
const frozen = { grunt: { speed: 0, aggro: 0 } };

function rich() {
  const c = fakeChar();
  return { ...c, clips: { ...c.clips, hurt_l: { duration: 0.4 }, hurt_back: { duration: 0.4 } } };
}
function make(over = {}) {
  const game = fakeGame(ARENA, over);
  return new Sim(game, { dummy: rich() }, new FlatWorld(ARENA), 7);
}
const foe = (sim) => sim.fighters.find((f) => f.team === "enemy");

describe("how a melee hit feels", () => {
  it("the player punches through the freeze while the victim stops dead", () => {
    const sim = make(frozen);
    let hit = null;
    for (let t = 0; t < 1.2 && !hit; t += STEP)
      for (const e of sim.step({ attack: true })) if (e.type === "hit") hit = e;
    expect(hit).toBeTruthy();
    expect(sim.player.stop).toBeGreaterThan(0);
    expect(sim.player.stop).toBeLessThan(foe(sim).stop);
  });

  it("the whoosh lands with the swing, not with the wind-up", () => {
    const sim = make(frozen);
    const seen = [];
    for (let t = 0; t < 1.2 && !seen.some((e) => e.type === "hit"); t += STEP) seen.push(...sim.step({ attack: true }));
    const swing = seen.findIndex((e) => e.type === "swing");
    const whoosh = seen.findIndex((e) => e.type === "whoosh");
    const hit = seen.findIndex((e) => e.type === "hit");
    expect(whoosh).toBeGreaterThan(swing); // the air sound comes after the wind-up starts
    expect(whoosh).toBeLessThan(hit); // and the blade bites at or after the whoosh
    expect(seen.filter((e) => e.type === "whoosh")).toHaveLength(1); // once per swing
  });

  it("a fighter with reactions flinches from the side it was hit", () => {
    const sim = make({ grunt: { speed: 0, aggro: 0, hurtClips: { left: "hurt_l", back: "hurt_back" } } });
    const [p, g] = [sim.player, foe(sim)];
    p.move = { damage: 20, knock: 4 };
    g.yaw = 0; // facing +x: an attacker on the +y side lands on its left, behind lands on its back
    expect(sim.hurtClip(g, Math.PI / 2)).toBe("hurt_l");
    expect(sim.hurtClip(g, Math.PI)).toBe("hurt_back");
    expect(sim.hurtClip(g, -Math.PI / 2)).toBe("hurt"); // no right reaction mapped -> plain hurt
    g.x = 1.1; // dead ahead of the player, looking away: the swing lands on its back
    sim.land(p, g, [1, 0, 1]);
    expect(g.clip).toBe("hurt_back");
  });

  it("without a reaction set it just grunts hurt", () => {
    const sim = make(frozen);
    const [p, g] = [sim.player, foe(sim)];
    p.move = { damage: 20, knock: 4 };
    g.yaw = 0;
    sim.land(p, g, [1, 0, 1]);
    expect(g.clip).toBe("hurt");
  });
});
