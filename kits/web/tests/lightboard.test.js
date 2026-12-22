import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { REAL, boardOf } from "../core/lightboard.js";

const at = new THREE.Vector3(0, 0, 0);
const lit = (b) => b.lights.filter((l) => l.intensity > 0);

describe("the light board", () => {
  it("keeps to its few real lights however many lamps there are", () => {
    const scene = new THREE.Scene();
    const b = boardOf(scene);
    expect(boardOf(scene)).toBe(b);
    for (let i = 0; i < 30; i++) b.lamp(0xff8800, 10, 8).position.set(i, 0, 0);
    b.settle(at);
    let n = 0;
    scene.traverse((o) => (n += o.isPointLight ? 1 : 0));
    expect(n).toBe(REAL);
    expect(lit(b).map((l) => l.position.x).sort()).toEqual([0, 1, 2, 3]);
  });
  it("a blast near by takes a light from a lamp, and gives it back", () => {
    const b = boardOf(new THREE.Scene());
    for (let i = 0; i < REAL; i++) b.lamp(0xffffff, 5, 8).position.set(12 + i, 0, 0);
    const blast = b.lamp(0xff0000, 0, 20);
    b.settle(at);
    expect(lit(b).every((l) => l.color.g === 1)).toBe(true);
    blast.intensity = 60;
    b.settle(at);
    expect(lit(b).filter((l) => l.color.g === 0)).toHaveLength(1);
    blast.intensity = 0;
    b.settle(at);
    expect(lit(b).every((l) => l.color.g === 1)).toBe(true);
  });
  it("a lamp stays with its light while others come and go", () => {
    const b = boardOf(new THREE.Scene());
    const one = b.lamp(0x00ff00, 20, 8);
    b.settle(at);
    const mine = b.lights.findIndex((l) => l.intensity === 20);
    b.lamp(0xffffff, 22, 8);
    b.lamp(0xffffff, 25, 8);
    b.settle(at);
    expect(b.lights[mine].color.equals(one.color)).toBe(true);
  });
  it("nobody in the shooter or the tower defence brings a point light of his own", () => {
    for (const f of ["td/mood.js", "td/effects.js", "shooter/ambience.js", "shooter/warfx.js", "shooter/view.js", "td/view.js"]) {
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf-8"), f).not.toMatch(/new THREE\.(Point|Spot)Light/);
    }
  });
});
