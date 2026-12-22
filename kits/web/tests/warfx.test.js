// What a fight does to the place (shooter/warfx.js) and what burned before it (shooter/ambience.js).
import { describe, expect, it } from "vitest";
import { burning } from "../shooter/ambience.js";
import { faceOf, tumble } from "../shooter/warfx.js";

describe("a bullet hole", () => {
  const walls = [[0, 0, 10, 0, "wall"], [10, 0, 10, 8, "wall"]];
  it("lies on the face the bullet came at", () => {
    const south = faceOf(walls, 4, -0.2, Math.PI / 2); // flying north
    expect(south.ny).toBeCloseTo(-1);
    expect(south.y).toBeLessThan(-0.27);
    expect(south.x).toBeCloseTo(4);
    expect(faceOf(walls, 4, 0.2, -Math.PI / 2).y).toBeGreaterThan(0.27);
    expect(faceOf(walls, 9.8, 4, 0).nx).toBeCloseTo(-1);
  });
  it("is nowhere when no wall is near", () => expect(faceOf(walls, 4, 5, 0)).toBeNull());
});

describe("a thrown lump", () => {
  it("falls, bounces lower each time and comes to rest on the ground", () => {
    let c = { p: [0, 0, 1], v: [2, 0, 4], size: 0.2, turn: 0, spin: 5, rest: false };
    const first = c;
    let top = 0;
    let bounced = 0;
    for (let i = 0; i < 400 && !c.rest; i++) {
      const next = tumble(c, 1 / 60, 0.5);
      if (c.v[2] < 0 && next.v[2] > 0) ((bounced += 1), (top = next.v[2]));
      c = next;
    }
    expect(c.rest).toBe(true);
    expect(bounced).toBeGreaterThan(0);
    expect(top).toBeLessThan(4);
    expect(c.p[2]).toBeCloseTo(0.57);
    expect(first.p).toEqual([0, 0, 1]); // the old one is untouched
  });
});

it("some wrecks and drums burn, the same ones every time, never all", () => {
  const map = { cover: [0, 1, 2, 3, 4, 5].map((i) => [i * 10, 0, i * 10 + 4, 0, "car"]), town: { props: [0, 1, 2, 3].map((i) => ({ kind: "barrel", at: [i, 5] })) } };
  const list = burning(map);
  expect(list).toEqual(burning(map));
  expect(list.length).toBeGreaterThan(1);
  expect(list.length).toBeLessThan(6);
});
