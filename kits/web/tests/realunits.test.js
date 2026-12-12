import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { partsOf, roleOf, stepOf } from "../td/realunits.js";
import { BOX, MODELS, boxOf } from "../td/models.js";

describe("bought models", () => {
  it("knows a part by the start of its node name", () => {
    expect(["body", "turret", "barrel", "rotor", "tail_1", "leg_2", "turret.001"].map(roleOf)).toEqual(["body", "turret", "barrel", "rotor", "tail", "leg", "turret"]);
  });

  it("turns every mesh of a node into a part that turns where the node stands", () => {
    const scene = new THREE.Group();
    const turret = new THREE.Group();
    turret.name = "turret";
    turret.position.set(0.2, 0.9, 0);
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    b.position.set(1, 0, 0);
    b.updateMatrix();
    turret.add(a, b);
    const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), a.material);
    body.name = "body";
    scene.add(body, turret);
    const seen = [];
    const parts = partsOf(scene, (m) => (seen.push(m), m));
    expect(parts.map((p) => p.role)).toEqual(["body", "turret", "turret"]);
    expect(parts[1].at).toEqual([0.2, 0.9, 0]);
    parts[2].geo.computeBoundingBox();
    expect(parts[2].geo.boundingBox.min.x).toBeCloseTo(0.5);
    expect(seen.length).toBe(3);
  });

  it("numbers the steps of a baked walk", () => {
    const scene = new THREE.Group();
    for (const k of [0, 1, 2]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
      f.name = `frame_${k}`;
      scene.add(f);
    }
    const parts = partsOf(scene, (m) => m);
    expect(parts.map((p) => [p.role, p.step, p.steps])).toEqual([["frame", 0, 3], ["frame", 1, 3], ["frame", 2, 3]]);
    expect(stepOf(0, 3)).toBe(0);
    expect(stepOf(Math.PI, 8)).toBe(4);
    expect(stepOf(2 * Math.PI * 7.99 / 8, 8)).toBe(7);
    expect(stepOf(-0.1, 8)).toBe(7);
  });

  it("falls back on a box model for every bought-only vehicle", () => {
    for (const [name, box] of Object.entries(BOX)) expect(MODELS[box], name).toBeTruthy();
    expect(boxOf("tank")).toBe("tank");
    expect(boxOf("heavy_tank")).toBe("tank");
    expect(boxOf("nothing")).toBeUndefined();
  });
});
