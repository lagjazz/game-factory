import { beforeEach, describe, expect, it, vi } from "vitest";
import { Music } from "../core/music.js";

class FakeAudio {
  constructor(url) { Object.assign(this, { url, volume: 1, duration: 60, currentTime: 0 }); }
  play() { return Promise.resolve(); }
  pause() { this.stopped = true; }
  removeAttribute() {}
}
const run = (m, seconds) => { for (let i = 0; i < seconds * 60; i++) m.update(1 / 60); };

describe("the score", () => {
  beforeEach(() => {
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  });

  it("is silent until the first click, then plays the cue asked for", () => {
    const m = new Music({ street: ["a", "b"] });
    m.play("street");
    expect(m.live.length).toBe(0);
    m.unlock();
    run(m, 3);
    expect(m.live[0].el.url).toBe("a");
    expect(m.live[0].el.volume).toBeGreaterThan(0.3);
  });

  it("melts one cue into the next and lets the old one go", () => {
    const m = new Music({ street: "a", boss: "c" });
    m.unlock();
    m.play("street");
    run(m, 3);
    m.play("boss");
    expect(m.live.length).toBe(2);
    run(m, 3);
    expect(m.live.map((l) => l.el.url)).toEqual(["c"]);
  });

  it("begins the piece again under its own end, and another() plays the next take", () => {
    const m = new Music({ street: ["a", "b"] });
    m.unlock();
    m.play("street");
    run(m, 2);
    m.live[0].el.currentTime = 59;
    m.update(1 / 60);
    expect(m.live.length).toBe(2);
    expect(m.another()).toEqual({ cue: "street", take: 2, of: 2 });
    run(m, 3);
    expect(m.live.at(-1).el.url).toBe("b");
  });
});
