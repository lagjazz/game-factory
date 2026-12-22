// The hero's own umbrella (arms.js iron): won with a chapter, opened by the guard, thrust, and glided under.
import { describe, expect, it } from "vitest";
import { ARMS, armedMoves } from "../brawler/arms.js";
import { carrying, earned } from "../brawler/heroes.js";
import { BrawlSim } from "../brawler/sim.js";
import { shieldOf, up } from "../brawler/umbrella.js";
import { CHARS, GAME, MOVES, clip } from "./brawler_fixture.js";

const REWARD = { arm: "iron", name: "Umbrella", after: "two" };

function ring() {
  const blow = (reach) => {
    const c = clip(0.7, [{ window: [0.2, 0.32], limb: "tip", reach, low: false }]);
    c.limbs.rfist = c.limbs.tip.map(([x, y, z]) => [Math.max(0.25, x - 0.7), y, z]);
    return c;
  };
  const add = (c) => ({ ...c, clips: { ...c.clips, arm_idle: clip(1), arm_walk: clip(1), arm_run: clip(0.6), arm_swing: blow(1.5), arm_smash: blow(1.5), arm_thrust: blow(1.8) } });
  const sim = new BrawlSim(carrying({ ...GAME, reward: REWARD }, true), { a: add(CHARS.a), b: add(CHARS.b) }, 3, {});
  sim.start();
  sim.state = "fight";
  const p = sim.player;
  const d = sim.fighters.find((f) => f.team === "enemy");
  Object.assign(p, { x: 0, y: 0, yaw: 0 });
  Object.assign(d, { x: 1.6, y: 0, yaw: Math.PI });
  d.def = { ...d.def, ai: { skill: 0, aggro: 0 } };
  d.memory.plan = { range: 1.6 };
  d.memory.next = d.memory.seekAt = 1e9;
  return { sim, p, d };
}
const BLOW = { kind: "normal", tier: "heavy", guard: "low", on_hit: "stun", damage: 50, chip: 0.3 };

describe("the hero's umbrella", () => {
  it("is earned by winning its chapter, and carried only when chosen", () => {
    const game = { ...GAME, reward: REWARD };
    expect(earned(game, [])).toBe(false);
    expect(earned(game, ["one", "two"])).toBe(true);
    expect(earned(GAME, ["two"])).toBe(false);
    expect(carrying(game, false)).toBe(game);
    expect(carrying(game, true).fighters[game.player].arm).toBe("iron");
    expect(game.fighters[game.player].arm).toBeUndefined();
  });
  it("opens behind a raised guard and stops blows a bare guard would not, without a scratch", () => {
    const { sim, p, d } = ring();
    expect(p.arm.kind).toBe("iron");
    expect(p.clip).toBe("arm_idle"); // held from the first frame on
    expect(up(p)).toBe(false);
    for (let i = 0; i < 3; i++) sim.step({ guard: true });
    expect(up(p)).toBe(true);
    expect(sim.blocks(p, d, BLOW)).toBe("shield");
    const hp = p.hp;
    sim.block(d, p, BLOW, [0.4, 0, 1], false, true);
    expect(p.hp).toBe(hp);
    expect(sim.blocks(p, { x: -1, y: 0, yaw: 0 }, BLOW)).toBe(false); // from behind
  });
  it("is battered down by enough blows in a row, and comes back", () => {
    const { sim, p, d } = ring();
    for (let i = 0; i < ARMS.iron.shield.breaks; i++) {
      for (let k = 0; k < 60 && !up(p); k++) sim.step({ guard: true });
      sim.block(d, p, BLOW, [0.4, 0, 1], false, true);
    }
    expect(p.shieldDown).toBeGreaterThan(0);
    expect(up(p)).toBe(false);
    for (let i = 0; i < ARMS.iron.shield.rest + 60; i++) sim.step({ guard: true });
    expect(up(p)).toBe(true);
  });
  it("lets him down slowly while jump is held, and steers", () => {
    const fall = (hover) => {
      const { sim, p } = ring();
      sim.step({ jump: true, hover });
      let n = 0;
      let glided = false;
      while (++n < 400 && (n < 3 || !p.onGround)) (sim.step({ hover, sx: hover ? -1 : 0 }), (glided ||= p.gliding));
      return { n, glided, x: p.x };
    };
    const [free, slow] = [fall(false), fall(true)];
    expect(free.glided).toBe(false);
    expect(slow.glided).toBe(true);
    expect(slow.n).toBeGreaterThan(free.n * 1.3);
    expect(slow.x).toBeLessThan(-0.8);
  });
  it("is never let go, floored or beaten", () => {
    const { sim, p } = ring();
    sim.setState(p, "knockdown", "knockdown");
    sim.armsStep();
    expect(p.arm?.kind).toBe("iron");
    p.state = "ko";
    sim.armsStep();
    expect(p.arm?.kind).toBe("iron");
  });
  it("thrusts with the stick and the heavy button, only by one whose clips have it", () => {
    expect(armedMoves(MOVES.hero ?? {}, "iron", true).arm_thrust.input).toBe("6HP");
    expect(armedMoves({}, "iron", true, 1, "arm", {}).arm_thrust).toBeUndefined();
    expect(armedMoves({}, "pole", true).arm_thrust).toBeUndefined();
    const { sim, p } = ring();
    for (let i = 0; i < 3; i++) sim.step({ sx: 1 });
    sim.step({ sx: 1, pressed: ["HP"] });
    for (let i = 0; i < 4 && p.state !== "attack"; i++) sim.step({ sx: 1 });
    expect(p.moveKey).toBe("arm_thrust");
  });
  it("leaves the bosses' own umbrellas as they were", () => {
    const boss = { def: { shield: { arc: 140 } }, state: "idle" };
    expect(shieldOf(boss)).toBe(boss.def.shield);
  });
});
