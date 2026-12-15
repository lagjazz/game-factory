import { describe, expect, it } from "vitest";
import { CutPlan } from "../shooter/cutplan.js";

// map coordinates (x east, y north, z up); the camera stands south of the player, high, looking north
const house = { box: [0, 0, 10, 8], low: 2.8, high: 5.9 };
const wall = { box: [-6, 4.9, -2, 5.1], low: 2.8, high: null };
const cam = (px, py) => ({ x: px, y: py - 14, z: 22 });
const run = (plan, seconds, world) => {
  for (let i = 0; i < seconds * 60; i++) plan.step(1 / 60, world);
  return plan;
};

describe("which buildings are cut open", () => {
  it("the house one stands in: its walls down to the cut, its upper storey gone", () => {
    const plan = run(new CutPlan([house]), 0.5, { camera: cam(5, 4), player: { x: 5, y: 4 }, foes: [] });
    expect([...plan.level(0)]).toEqual([1, 1]);
  });
  it("once down, the walls stay down, frame after frame, while one is inside (no bobbing)", () => {
    const plan = run(new CutPlan([house]), 0.5, { camera: cam(5, 4), player: { x: 5, y: 4 }, foes: [] });
    for (let i = 0; i < 31; i++) {
      plan.step(1 / 60, { camera: cam(5 + i * 0.05, 4), player: { x: 5 + i * 0.05, y: 4 }, foes: [] });
      expect([...plan.level(0)]).toEqual([1, 1]);
    }
  });
  it("a house left whole stays whole, frame after frame", () => {
    const plan = new CutPlan([house]);
    for (let i = 0; i < 31; i++) {
      plan.step(1 / 60, { camera: cam(5, -40), player: { x: 5, y: -40 }, foes: [] });
      expect([...plan.level(0)]).toEqual([0, 0]);
    }
  });
  it("a house between the camera and the player, at once (a tenth of a second)", () => {
    const plan = run(new CutPlan([house]), 0.12, { camera: cam(5, 9.5), player: { x: 5, y: 9.5 }, foes: [] });
    expect(plan.level(0)[0]).toBe(1);
  });
  it("a house behind the player is left whole, a far one keeps its upper storey", () => {
    const behind = run(new CutPlan([house]), 0.5, { camera: cam(5, -3), player: { x: 5, y: -3 }, foes: [] });
    expect(behind.level(0)[0]).toBe(0);
    const far = run(new CutPlan([house]), 0.5, { camera: cam(5, -40), player: { x: 5, y: -40 }, foes: [] });
    expect([...far.level(0)]).toEqual([0, 0]);
  });
  it("a house near the player loses its upper storey only", () => {
    const plan = run(new CutPlan([house]), 0.5, { camera: cam(5, -3), player: { x: 5, y: -3 }, foes: [] });
    expect([...plan.level(0)]).toEqual([0, 1]);
  });
  it("a house with a foe inside, near enough to fight, is opened up", () => {
    const plan = run(new CutPlan([house]), 0.5, { camera: cam(5, -12), player: { x: 5, y: -12 }, foes: [{ x: 6, y: 5 }] });
    expect(plan.level(0)[0]).toBe(1);
  });
  it("a lone high wall hiding the player is cut down", () => {
    const plan = run(new CutPlan([wall]), 0.5, { camera: cam(-4, 6), player: { x: -4, y: 6 }, foes: [] });
    expect(plan.level(0)[0]).toBe(1);
  });
  it("stays open a moment after the reason goes, so walking along a wall does not flicker", () => {
    const plan = run(new CutPlan([house]), 0.5, { camera: cam(5, 4), player: { x: 5, y: 4 }, foes: [] });
    run(plan, 0.3, { camera: cam(5, -30), player: { x: 5, y: -30 }, foes: [] });
    expect(plan.level(0)[0]).toBe(1);
    run(plan, 1, { camera: cam(5, -30), player: { x: 5, y: -30 }, foes: [] });
    expect(plan.level(0)[0]).toBe(0);
  });
});
