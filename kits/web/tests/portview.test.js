import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { dryLand } from "../shooter/portview.js";

function world() {
  const scene = new THREE.Scene();
  const add = (name, material, geometry = new THREE.PlaneGeometry(100, 100, 10, 10).rotateX(-Math.PI / 2)) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    scene.add(mesh);
    return mesh;
  };
  const ocean = add("", new THREE.ShaderMaterial());
  ocean.geometry.setAttribute("aDepth", new THREE.BufferAttribute(new Float32Array(121).fill(0.2), 1));
  return { scene, ocean, land: add("land", new THREE.MeshStandardMaterial()), port: add("port", new THREE.MeshStandardMaterial()) };
}

describe("past the quay", () => {
  it("clips the theme's land there and leaves the port whole", () => {
    const w = world();
    dryLand(w.scene, {}, 20);
    const [plane] = w.land.material.clippingPlanes;
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, -10))).toBeGreaterThan(0);
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, -30))).toBeLessThan(0);
    expect(w.port.material.clippingPlanes).toBeNull();
  });

  it("makes the theme's ocean deep off the quay, so it draws no beach", () => {
    const w = world();
    dryLand(w.scene, {}, 20);
    const { position, aDepth } = w.ocean.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      if (-position.getZ(i) >= 20) expect(aDepth.getX(i)).toBeGreaterThan(8);
      if (-position.getZ(i) < 10) expect(aDepth.getX(i)).toBeCloseTo(0.2);
    }
  });
});
