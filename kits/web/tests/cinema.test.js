import { describe, expect, it } from "vitest";
import { anchorOf, frameOf } from "../brawler/cinema.js";
import { beginScene, holdActs, sceneStep } from "../brawler/scenes.js";

const clips = { idle: { duration: 1, loop: true }, kneel: { duration: 0.5 } };
const world = (lines) => {
  const player = { key: "jin", x: 3, y: 1, state: "idle", def: { name: "Jin" }, char: { clips }, clip: "idle", t: 0 };
  const tie = { key: "tie", x: 9, y: 1, state: "idle", def: { name: "Tie" }, char: { clips }, clip: "idle", t: 0 };
  return { player, fighters: [player, tie], events: [], state: "fight", frame: 0, game: { player: "jin", fighters: {} }, level: { scenes: { start: lines } },
    setState(f, s, c) { Object.assign(f, { state: s, clip: c, t: 0 }); } };
};

describe("a cutscene shot like a film", () => {
  it("moves the camera from one place to the other over the shot, about whoever it is on", () => {
    const shot = { on: "tie", from: [-2, -3, 1.5], to: [-1, -1.5, 1.6], look: [0, 0, 1.4], sec: 2 };
    const at = anchorOf(shot.on, world([]));
    expect(at).toEqual([9, 1]);
    expect(frameOf(shot, at, 0).eye[0]).toBeCloseTo(7, 1);
    expect(frameOf(shot, at, 5).eye[1]).toBeCloseTo(-0.5, 5);
    expect(frameOf(shot, at, 5).look).toEqual([9, 1, 1.4]);
  });

  it("goes on by itself after a line's hold, a beat needs no words, and an actor keeps his pose until it is over", () => {
    const w = world([{ who: "narrator", hold: 30, act: { tie: "kneel" } }, { who: "tie", say: "你长高了。", hold: 40 }]);
    expect(beginScene(w, "start")).toBe(true);
    expect(w.events.at(-1).say).toBe("");
    for (let i = 0; i < 31; i++) (sceneStep(w, {}, false), holdActs(w));
    expect(w.scene.i).toBe(1);
    expect(w.fighters[1].clip).toBe("kneel");
    for (let i = 0; i < 41 && w.scene; i++) (sceneStep(w, {}, false), holdActs(w));
    expect(w.scene).toBe(null);
    expect(w.fighters[1].clip).toBe("idle");
  });

  it("brings whom it needs before the hero, face to face, even one who has fallen", () => {
    const w = world([{ who: "narrator", hold: 30, place: { tie: [1.6, 0] }, act: { tie: "kneel" } }]);
    w.fighters[1].state = "ko";
    beginScene(w, "start");
    expect([w.fighters[1].x, w.fighters[1].y]).toEqual([4.6, 1]);
    expect(Math.abs(w.fighters[1].yaw)).toBeCloseTo(Math.PI);
    expect(w.fighters[1].acting).toBe("kneel");
    expect(w.player.yaw).toBeCloseTo(0);
  });

  it("without a hold a line waits for the button, as before", () => {
    const w = world([{ who: "narrator", say: "…" }]);
    beginScene(w, "start");
    for (let i = 0; i < 400; i++) sceneStep(w, {}, false);
    expect(w.scene).not.toBe(null);
  });
});
