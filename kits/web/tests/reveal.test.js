import { describe, expect, it } from "vitest";
import { Reveal } from "../shooter/reveal.js";
import { Shooter, STEP } from "../shooter/sim.js";

const game = {
  map: { size: [-30, -10, 30, 10], roads: { s: [[-35, 0], [25, 0]] }, cover: [[0, -3, 0, 3, "wall"]] },
  player: { unit: "p", at: [-5, 0] },
  units: { p: { hp: 100, speed: 4, weapon: "rifle" }, foe: { hp: 40, speed: 3, weapon: "rifle" } },
  weapons: { rifle: { damage: 20, rate: 10, spread: [0, 0], range: 40, speed: 80, mag: 5, reload: 1 } },
  fights: [{ name: "f", zone: [-30, -10, 30, 10], groups: [{ unit: "foe", at: [5, 0] }, { unit: "foe", at: [5, 7] }, { unit: "foe", at: [-5, 8] }] }],
  exit: [29, 9, 0.5],
};
const setup = () => {
  const s = new Shooter(game, 1);
  const foes = s.foesOf(s.player);
  const by = (x, y) => foes.find((o) => o.x === x && o.y === y);
  return { s, behind: by(5, 0), open: by(5, 7), near: by(-5, 8) };
};

describe("which foes the player is shown", () => {
  it("one behind a wall is hidden, ones in his sight are shown, his own side always", () => {
    const { s, behind, open, near } = setup();
    const r = new Reveal();
    r.step(s, STEP);
    expect(r.shown(behind)).toBe(false);
    expect(r.shown(open)).toBe(true);
    expect(r.shown(near)).toBe(true);
    expect(r.shown(s.player)).toBe(true);
  });
  it("one beyond sight range is hidden though nothing stands between", () => {
    const { s, open } = setup();
    open.x = 40; // 45 m off
    const r = new Reveal();
    r.step(s, STEP);
    expect(r.shown(open)).toBe(false);
  });
  it("one stepping behind a wall stays a moment, then is gone", () => {
    const { s, open } = setup();
    const r = new Reveal();
    r.step(s, STEP);
    [open.x, open.y] = [5, 0.5];
    r.step(s, 0.1);
    expect(r.shown(open)).toBe(true);
    r.step(s, 0.3);
    expect(r.shown(open)).toBe(false);
  });
  it("a body is shown only where he can see it", () => {
    const { s, behind, open } = setup();
    behind.alive = open.alive = false;
    const r = new Reveal();
    r.step(s, STEP);
    expect(r.shown(behind)).toBe(false);
    expect(r.shown(open)).toBe(true);
  });
});
