import { expect, test } from "vitest";
import { faults, lookFaults } from "../arpg/src/faults.js";
import { over, USUAL } from "../arpg/src/look.js";
import { rng } from "../arpg/src/noise.js";
import { SCENE } from "../arpg/src/scene.js";
import { courses } from "../arpg/src/stones.js";
import { grassy, height, paved, wet } from "../arpg/src/yard.js";

const but = (o) => ({ ...SCENE, ...o });

test("the yard has no faults, and faults are named", () => {
  expect(faults(SCENE)).toEqual([]);
  expect(faults(but({ fires: SCENE.fires.slice(0, 1) })).join()).toMatch(/1 fires: use 3 to 5/);
  expect(faults(but({ walls: [...SCENE.walls, { a: [-4, 5], b: [4, 5], high: [2, 2], broken: 0.3 }] })).join()).toMatch(/between camera and fight/);
  expect(faults(but({ people: [{ who: "knight_longsword", at: [-4.9, -2.2], turn: 0 }, ...SCENE.people.slice(1)] })).join()).toMatch(/stands inside a column/);
  expect(faults(but({ trees: SCENE.trees.filter((t) => !t.near) })).join()).toMatch(/near: true/);
  expect(faults(but({ fires: "many" })).join()).toMatch(/has to be a list/);
});
test("the ground: paving on the road, grass beside it, all of it finite", () => {
  let road = 0, off = 0;
  for (let x = -20; x <= 20; x++) { road += paved(x, 1); off += paved(x, -12) * (Math.abs(x - 3.2) > 6 ? 1 : 0); }
  expect(road).toBeGreaterThan(24);
  expect(off).toBeLessThan(6);
  for (let x = -25; x < 25; x += 1.7) for (let z = -25; z < 25; z += 1.9) for (const f of [paved, grassy, wet]) { const v = f(x, z); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); expect(Math.abs(height(x, z))).toBeLessThan(1.2); }
});
test("a wall is laid in courses below its broken top", () => {
  const stones = courses(6, [3, 1], 0.5, rng(1));
  expect(stones.length).toBeGreaterThan(20);
  for (const [x, y, w, h] of stones) { expect(y + h / 2).toBeLessThan(3.4); expect(w).toBeGreaterThan(0.3); expect(x).toBeLessThan(6.8); }
  expect(stones.filter(([x]) => x < 2).length).toBeGreaterThan(stones.filter(([x]) => x > 4).length);
});
test("a look names only what it changes; nonsense is refused", () => {
  const l = over(USUAL, { fire: { colour: [0.3, 1, 0.4] } });
  expect(l.fire.colour).toEqual([0.3, 1, 0.4]);
  expect(l.fire.power).toBe(USUAL.fire.power);
  expect(lookFaults(USUAL, { fire: { colour: [0.3, 1, 0.4] } })).toEqual([]);
  expect(lookFaults(USUAL, { fire: { colour: [255, 120, 0] }, sun: {}, moon: { power: 40 }, fog: { colour: [0.4, 0.4, 0.5] } }).length).toBe(4);
});
