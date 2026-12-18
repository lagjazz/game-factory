import { describe, expect, it } from "vitest";
import { PRESETS, PITCH_MIN, PITCH_MAX, camSettings, clampPitch } from "../three/camera.js";

describe("camera settings", () => {
  it("keeps the old presets when a game says nothing", () => {
    expect(camSettings("3d")).toEqual(PRESETS["3d"]);
    expect(camSettings("2.5d").distance).toBe(14.5);
  });

  it("a game can raise the camera into a top-down action view", () => {
    const set = camSettings("3d", { pitch: 48, distance: 12, fov: 45 });
    expect(set.pitch).toBe(48);
    expect(set.distance).toBe(12);
    expect(set.fov).toBe(45);
    expect(set.height).toBe(PRESETS["3d"].height); // unmentioned keys keep the preset
  });

  it("pitch stays between the floor and straight down", () => {
    expect(clampPitch(3)).toBeCloseTo(PITCH_MAX);
    expect(clampPitch(-2)).toBeCloseTo(PITCH_MIN);
    expect(clampPitch(0.5)).toBe(0.5);
  });
});
