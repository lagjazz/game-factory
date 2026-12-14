import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { houseOf, houseParts, metreUVs, wallBox } from "../shooter/townkit.js";
import { HIGH, THICK } from "../shooter/map.js";
import { makeTown } from "../shooter/level/town.js";
import { seeded } from "../core/sim.js";
import brief from "../specs/level.json";

const flat = () => 0;
const house = { foot: [0, 0, 8, 6], state: "whole", doors: [] };

describe("town kit", () => {
  it("knows which side of a house is outside", () => {
    expect(houseOf([1, 0, 4, 0, "wall"], [house]).out).toEqual([0, -1]);
    expect(houseOf([8, 1, 8, 5, "wall"], [house]).out).toEqual([1, 0]);
    expect(houseOf([0, 3, 8, 3, "wall"], [house])).toEqual({ house, out: null }); // the wall between the rooms
    expect(houseOf([20, 0, 24, 0, "wall"], [house]).house).toBe(null);
  });

  it("draws a wall to the contract: full height, thick, past both ends", () => {
    const g = wallBox([0, 0, 4, 0], HIGH, flat);
    g.computeBoundingBox();
    const b = g.boundingBox;
    expect(b.max.y).toBeCloseTo(HIGH);
    expect(b.max.x - b.min.x).toBeCloseTo(4 + THICK);
    expect(b.max.z - b.min.z).toBeCloseTo(THICK);
    expect(g.attributes.wear.count).toBe(g.attributes.position.count);
  });

  it("shapes the top and shows brick on it", () => {
    const g = wallBox([0, 0, 4, 0], HIGH, flat, { top: (x) => (x > 2 ? 1 : HIGH) });
    g.computeBoundingBox();
    const pos = g.attributes.position;
    const tops = [...Array(pos.count).keys()].filter((i) => g.attributes.normal.getY(i) > 0.5);
    expect(tops.every((i) => g.attributes.wear.getX(i) === 1)).toBe(true);
    expect(Math.min(...tops.filter((i) => pos.getX(i) > 2.5).map((i) => pos.getY(i)))).toBeCloseTo(1);
  });

  it("maps textures in metres", () => {
    const g = metreUVs(new THREE.BoxGeometry(4, 2, 1).translate(2, 1, 0));
    const u = g.attributes.uv;
    const us = [...Array(u.count).keys()].map((i) => u.getX(i));
    expect(Math.max(...us)).toBeCloseTo(4);
  });

  it("gives every window a frame and every door a surround", () => {
    const town = makeTown(brief);
    const piece = (n) => [{ slot: "paint", geometry: new THREE.BoxGeometry(1, 1, 0.1).toNonIndexed() }, { slot: n, geometry: new THREE.BoxGeometry(1, 1, 0.1).toNonIndexed() }];
    const kit = { pieces: { window_120: piece("glass"), window_160: piece("glass"), window_200: piece("glass"), shutters_120: [], shutters_160: [], shutters_200: [], door_200: piece("metal") } };
    const t = { buildings: town.buildings.map(({ walls, ...b }) => b) };
    const parts = houseParts(town.cover, t, flat, kit, seeded(1));
    const windows = town.cover.filter((c) => c[4] === "sill").length;
    const doors = town.buildings.flatMap((b) => b.doors).filter((d) => d[3] === "door").length;
    expect(parts.glass.length).toBe(windows);
    expect(parts.metal.length).toBe(doors);
    expect(parts.head.length).toBe(windows + doors);
    expect(parts.floor.length).toBe(town.buildings.length);
  });
});
