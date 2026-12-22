import { describe, expect, it } from "vitest";
import { THICK, crossAt, solidsOf } from "../shooter/map.js";
import { eyeOf, sightFan } from "../shooter/sight.js";
import { Shooter } from "../shooter/sim.js";

// a high wall 4 m east of the origin, running north-south from y -2 to 2; a low wall 4 m west
const solids = solidsOf({ size: [-20, -20, 20, 20], cover: [[4, -2, 4, 2, "wall"], [-4, -2, -4, 2]] });
const at = (fan, angle) => fan[Math.round(((angle / (2 * Math.PI)) * fan.length + fan.length) % fan.length)];

describe("the sight fan", () => {
  it("stops at a high wall and runs on to its reach where nothing stands", () => {
    const fan = sightFan(solids, 0, 0, 1.4, new Float32Array(360), 30);
    expect(Math.abs(at(fan, 0) - 4)).toBeLessThan(0.15); // east: the wall
    expect(at(fan, Math.PI / 2)).toBe(30); // north: open
  });
  it("sees over low cover from a standing muzzle, not from a crouch", () => {
    expect(at(sightFan(solids, 0, 0, 1.4, new Float32Array(360), 30), Math.PI)).toBe(30);
    expect(at(sightFan(solids, 0, 0, 0.8, new Float32Array(360), 30), Math.PI)).toBeLessThan(4.15);
  });
});

it("the fan is what trying every wall on every ray gives, wherever one stands", () => {
  let k = 7;
  const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
  const cover = Array.from({ length: 60 }, () => {
    const [x, y, l] = [rnd() * 50 - 25, rnd() * 50 - 25, 1 + rnd() * 8];
    return rnd() < 0.5 ? [x, y, x + l, y, "wall"] : [x, y, x, y + l, "wall"];
  });
  const many = solidsOf({ size: [-40, -40, 40, 40], cover });
  for (let t = 0; t < 40; t++) {
    const [x, y] = [rnd() * 50 - 25, rnd() * 50 - 25];
    const fan = sightFan(many, x, y, 1.4, new Float32Array(180), 30);
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * Math.PI * 2;
      let want = 1;
      for (const w of many.walls) want = Math.min(want, crossAt(x, y, x + Math.cos(a) * 30, y + Math.sin(a) * 30, w.ax, w.ay, w.bx, w.by, THICK / 2) ?? 1);
      expect(Math.abs(fan[i] - want * 30)).toBeLessThan(1e-3);
    }
  }
});

describe("can the player hit him", () => {
  const game = {
    map: { size: [-20, -10, 20, 10], roads: { s: [[-25, 0], [15, 0]] }, cover: [[0, -2, 0, 2, "wall"]] },
    player: { unit: "p", at: [-5, 0] },
    units: { p: { hp: 100, speed: 4, weapon: "rifle" }, foe: { hp: 40, speed: 3, weapon: "rifle" } },
    weapons: { rifle: { damage: 20, rate: 10, spread: [0, 0], range: 40, speed: 80, mag: 5, reload: 1 } },
    fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [5, 0] }, { unit: "foe", at: [5, 6] }] }],
    exit: [19, 9, 0.5],
  };
  it("not through a wall, yes past its end", () => {
    const s = new Shooter(game, 1);
    const [behind, clear] = s.foesOf(s.player).sort((a, b) => a.y - b.y);
    expect(s.canHit(s.player, behind)).toBe(false);
    expect(s.canHit(s.player, clear)).toBe(true);
  });
  it("the eye is the muzzle, raised to a peek for one crouched in cover", () => {
    const s = new Shooter(game, 1);
    const p = s.player;
    expect(eyeOf(s, p)).toBeCloseTo(1.4, 2);
    Object.assign(p, { crouching: true, cover: s.solids.walls[0] });
    expect(eyeOf(s, p)).toBeCloseTo(1.3, 2);
    p.cover = null;
    expect(eyeOf(s, p)).toBeCloseTo(0.8, 2);
  });
});
