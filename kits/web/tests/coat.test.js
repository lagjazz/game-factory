import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { coatTown } from "../shooter/coat.js";
import { SKIES, skyOver } from "../shooter/skies.js";

describe("snow and sand on a town", () => {
  const mesh = (name, mat = new THREE.MeshStandardMaterial()) => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), mat), { name });
  it("covers what stands outside, each material once, and leaves rooms and the theme's own ground alone", () => {
    const scene = new THREE.Scene();
    const shared = new THREE.MeshStandardMaterial();
    const own = mesh("floor of the land");
    const room = mesh("house-room_wood");
    scene.add(mesh("house-wall", shared), mesh("ground-road", shared), mesh("town-car"), room, own);
    expect(coatTown(scene, "snow", new Set([own]))).toBe(2);
    expect(room.material.customProgramCacheKey()).not.toMatch(/coat/);
    expect(shared.customProgramCacheKey()).toMatch(/^coat/);
    expect(coatTown(new THREE.Scene().add(mesh("x")), "city", new Set())).toBe(0);
  });
  it("dims the sun over snow, and only there", () => {
    expect(skyOver("day", "snow").air.power).toBeLessThan(SKIES.day.air.power * 0.7);
    expect(skyOver("day", "city")).toBe(SKIES.day);
  });
});
