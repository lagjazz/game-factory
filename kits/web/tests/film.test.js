import { describe, expect, it } from "vitest";
import { actorAt, cameraAt, lengthOf } from "../shooter/film.js";

const scene = { when: "start", shots: [{ for: 2, eye: [[0, 0, 10], [10, 0, 10]], at: [[0, 5, 0]] }, { for: 1, eye: [[5, 5, 5]], at: [[0, 0, 0]] }] };

describe("a scene", () => {
  it("moves its camera from the first place to the last, softly, then cuts", () => {
    expect(cameraAt(scene, 0).eye).toEqual([0, 0, 10]);
    expect(cameraAt(scene, 1).eye[0]).toBeCloseTo(5);
    expect(cameraAt(scene, 2.5).eye).toEqual([5, 5, 5]);
    expect(cameraAt(scene, 3)).toBe(null);
    expect(lengthOf(scene)).toBe(3);
  });
  it("walks its actors along their way and stops them at its end", () => {
    const path = [[0, 0, 0, 0], [2, 0, 4, 0]];
    expect(actorAt(path, 1)).toMatchObject({ at: [0, 2, 0], going: true });
    expect(actorAt(path, 1).way).toBeCloseTo(Math.PI / 2);
    expect(actorAt(path, 9)).toMatchObject({ at: [0, 4, 0], going: false });
  });
});
