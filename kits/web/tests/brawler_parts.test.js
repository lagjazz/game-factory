import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { partsOf } from "../brawler/parts.js";

describe("a model's parts", () => {
  const paint = new THREE.MeshStandardMaterial();
  const glass = new THREE.MeshStandardMaterial();
  const box = (mat, x, sx = 1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    m.position.x = x;
    m.scale.x = sx;
    return m;
  };
  it("of one material are drawn as one, each where it stood", () => {
    const root = new THREE.Group().add(box(paint, 0), box(paint, 5), box(glass, 2));
    const parts = partsOf(root);
    expect(parts).toHaveLength(2);
    const joined = parts.find((p) => p.material === paint).geometry;
    joined.computeBoundingBox();
    expect([joined.boundingBox.min.x, joined.boundingBox.max.x]).toEqual([-0.5, 5.5]);
    expect(joined.index.count).toBe(72); // both boxes, all their triangles
    expect(partsOf(root)).toBe(parts);
  });
  it("are joined though one packs its colours as bytes and the other as floats", () => {
    const [a, b] = [box(paint, 0), box(paint, 5)];
    a.geometry.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(24 * 4).fill(255), 4, true));
    b.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(24 * 4).fill(1), 4));
    const parts = partsOf(new THREE.Group().add(a, b));
    expect(parts).toHaveLength(1);
    expect(parts[0].geometry.attributes.color.getX(0)).toBe(1);
  });
  it("stay apart when one is mirrored: joined, it would turn inside out", () => {
    expect(partsOf(new THREE.Group().add(box(paint, 0), box(paint, 5, -1)))).toHaveLength(2);
  });
});
