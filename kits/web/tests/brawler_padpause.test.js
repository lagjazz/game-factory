import { afterEach, describe, expect, it, vi } from "vitest";

// input.js listens on window and reads navigator.getGamepads: give it both
const pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) };
vi.stubGlobal("addEventListener", () => {});
vi.stubGlobal("navigator", { getGamepads: () => [pad] });
const { listen } = await import("../brawler/input.js");
const hold = (i, on) => (pad.buttons[i] = { pressed: on, value: on ? 1 : 0 });

describe("pad pause", () => {
  afterEach(() => pad.buttons.forEach((_, i) => hold(i, false)));
  it("the Menu button that paused the fight also resumes it (the pad is watched while paused)", () => {
    let paused = false;
    const input = listen({ onPause: () => (paused = !paused) });
    input.read(); // first look learns what is held
    hold(9, true);
    input.read();
    expect(paused).toBe(true);
    hold(9, false);
    input.poll(); // paused: the game no longer reads controls, only polls
    hold(9, true);
    input.poll();
    expect(paused).toBe(false);
  });
  it("buttons pressed while paused do not punch after it resumes", () => {
    const input = listen({});
    input.read();
    hold(2, true);
    input.poll();
    hold(2, false);
    expect(input.read().pressed).toEqual([]);
  });
});
