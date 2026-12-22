// The warm-up waits for the graphics card (core/warm.js).
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { batches, cardDone, oneSet } from "../core/warm.js";

describe("batches", () => {
  const items = ["a", "a", "b", "ab", "c", "d", "cd", "e"].map((s, i) => ({ i, keys: [...s] }));
  const list = batches(items, (o) => o.keys, 2);
  it("draw every shader once at least, never more new ones at a time than asked", () => {
    const known = new Set();
    for (const b of list) {
      const fresh = new Set(b.flatMap((o) => o.keys).filter((k) => !known.has(k)));
      expect(fresh.size).toBeLessThanOrEqual(2);
      expect(fresh.size).toBeGreaterThan(0);
      fresh.forEach((k) => known.add(k));
    }
    expect([...known].sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("leave out what brings nothing new", () => expect(list.flat().map((o) => o.i)).toEqual([0, 2, 4, 5, 7]));
});

describe("cardDone", () => {
  const card = (after) => {
    let asked = 0;
    return { calls: () => asked, ALREADY_SIGNALED: 1, CONDITION_SATISFIED: 2, WAIT_FAILED: 3, SYNC_GPU_COMMANDS_COMPLETE: 9, fenceSync: () => ({}), flush() {}, deleteSync() {}, isContextLost: () => false, clientWaitSync: () => (++asked > after ? 2 : 0) };
  };
  it("comes back only when the card says so", async () => {
    const gl = card(4);
    await cardDone(gl);
    expect(gl.calls()).toBe(5);
  });
  it("gives up on a card that never answers", async () => {
    const t = performance.now();
    await cardDone(card(Infinity), 60);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe("one set of picture coordinates", () => {
  const thing = (channel, sets) => {
    const g = new THREE.BufferGeometry();
    for (const [name, v] of Object.entries(sets)) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array([v, v]), 2));
    const map = new THREE.Texture();
    map.channel = channel;
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map }));
  };
  it("moves what lies on the second set to the first", () => {
    const scene = new THREE.Scene();
    const [odd, plain] = [thing(1, { uv: 1, uv1: 2 }), thing(0, { uv: 3 })];
    scene.add(odd, plain);
    oneSet(scene);
    expect(odd.material.map.channel).toBe(0);
    expect(odd.geometry.attributes.uv.getX(0)).toBe(2);
    expect(odd.geometry.attributes.uv1).toBeUndefined();
    expect(plain.geometry.attributes.uv.getX(0)).toBe(3);
  });
  it("leaves alone what uses both", () => {
    const scene = new THREE.Scene();
    const both = thing(0, { uv: 1, uv1: 2 });
    both.material.aoMap = new THREE.Texture();
    both.material.aoMap.channel = 1;
    scene.add(both);
    oneSet(scene);
    expect(both.material.aoMap.channel).toBe(1);
    expect(both.geometry.attributes.uv.getX(0)).toBe(1);
  });
});
