// Cutscenes in a chapter (brawler/scenes.js): lines spoken at the start, as a group comes, and after it falls. The
// world holds while they play; a button moves on a line, View (lock) skips the scene, the computer reads them itself.
import { describe, expect, it } from "vitest";
import { BrawlSim } from "../brawler/sim.js";
import { LINE_MIN, sceneOf } from "../brawler/scenes.js";
import { CHARS, GAME } from "./brawler_fixture.js";

const LEVEL = {
  name: "Test", start: [0, 0], route: [[0, 0], [40, 0]], walk: [{ route: true, width: 6 }],
  encounters: [{ name: "Pair", at: [12, 0], r: 6, enemies: [{ fighter: "dummy", count: 1 }] }],
  scenes: {
    start: [{ who: "narrator", say: "Morning." }, { who: "hero", say: "Let's go." }],
    "meet:0": [{ who: "dummy", say: "Who are you?" }],
    "after:0": [{ who: "hero", say: "Done." }],
  },
};
const game = () => ({ ...GAME, arena: { ...GAME.arena, style: "street" }, level: LEVEL });
const run = (sim, n, c = {}) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    sim.step(typeof c === "function" ? c(i) : c);
    out.push(...sim.drain());
  }
  return out;
};

describe("which scene", () => {
  it("is found by its moment, or none", () => {
    expect(sceneOf(LEVEL, "start")).toHaveLength(2);
    expect(sceneOf(LEVEL, "meet:3")).toBe(null);
    expect(sceneOf({}, "start")).toBe(null);
  });
});

describe("a chapter with scenes", () => {
  it("opens on its first scene, the world held, and a button moves it on", () => {
    const sim = new BrawlSim(game(), CHARS, 3);
    sim.start();
    expect(sim.state).toBe("scene");
    const lines = sim.drain().filter((e) => e.type === "line");
    expect(lines[0]).toMatchObject({ who: "narrator", say: "Morning." });
    // a press too soon after the line comes up does nothing: a held button does not skip what nobody read
    run(sim, 2, { pressed: ["LP"] });
    expect(sim.scene.i).toBe(0);
    run(sim, LINE_MIN);
    const ev = run(sim, 1, { pressed: ["LP"] });
    expect(ev.find((e) => e.type === "line")).toMatchObject({ who: "hero", say: "Let's go." });
    expect(ev.find((e) => e.type === "line").f).toBe(sim.player);
    run(sim, LINE_MIN);
    const end = run(sim, 1, { pressed: ["LP"] });
    expect(end.some((e) => e.type === "scene_end")).toBe(true);
    expect(sim.state).not.toBe("scene");
  });

  it("View skips the whole scene", () => {
    const sim = new BrawlSim(game(), CHARS, 3);
    sim.start();
    run(sim, 1, { lock: true });
    expect(sim.state).not.toBe("scene");
  });

  it("nobody moves or strikes while a scene plays", () => {
    const sim = new BrawlSim(game(), CHARS, 3);
    sim.start();
    const [x, y] = [sim.player.x, sim.player.y];
    run(sim, 30, { sx: 1, sy: 0 });
    expect([sim.player.x, sim.player.y]).toEqual([x, y]);
  });

  it("the computer reads the scenes itself, the group's scene plays as it comes, and the after scene when it falls", () => {
    const sim = new BrawlSim(game(), CHARS, 3, { autoplay: true });
    sim.start();
    const seen = [];
    for (let i = 0; i < 60 * 120 && sim.state !== "won"; i++) {
      sim.step({});
      for (const e of sim.drain()) if (e.type === "line") seen.push(e.say);
    }
    expect(seen).toEqual(["Morning.", "Let's go.", "Who are you?", "Done."]);
    expect(sim.state).toBe("won");
  });

  it("a scene plays once: a retry after a loss does not read it again", () => {
    const sim = new BrawlSim(game(), CHARS, 3);
    sim.start();
    run(sim, 1, { lock: true });
    sim.beginWave(0);
    expect(sim.state).not.toBe("scene");
  });
});

describe("scenes may be turned off", () => {
  it("a sim made with scenes: false plays none (the gate's hands, ?noscenes)", async () => {
    const { beginScene } = await import("../brawler/scenes.js");
    const sim = { level: { scenes: { start: [{ who: "narrator", say: "x" }] } }, opts: { scenes: false }, events: [], state: "fight" };
    expect(beginScene(sim, "start")).toBe(false);
    expect(sim.state).toBe("fight");
  });
});
