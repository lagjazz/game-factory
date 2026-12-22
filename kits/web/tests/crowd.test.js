import { describe, expect, it } from "vitest";
import { makePeople, stepPeople, setOf } from "../brawler/crowdplan.js";

const LIST = [{ who: "granny01", at: [5, 5], yaw: -90, do: "talk" }, { who: "casual04_m", at: [40, 5], yaw: -90, do: "walk", path: [[40, 5], [50, 5]] }];
const run = (people, world, seconds) => { for (let i = 0; i < seconds * 30; i++) stepPeople(people, world, 1 / 30); return people; };
const calm = { fight: null, scene: false, cheer: 0 };

describe("the street's people", () => {
  it("know which motions are theirs", () => {
    expect(setOf("granny01")).toBe("girl");
    expect(setOf("business02_f")).toBe("girl");
    expect(setOf("child01_m")).toBe("boy");
    expect(setOf("man_33")).toBe("man");
  });

  it("go about their day when nobody fights: one talks, one walks to and fro", () => {
    const p = run(makePeople(LIST), calm, 4);
    expect(["talk1", "talk2", "listen"]).toContain(p[0].clip);
    expect([p[0].x, p[0].y]).toEqual([5, 5]);
    expect(p[1].clip).toBe("walk");
    expect(p[1].x).toBeGreaterThan(43);
  });

  it("turn and watch a fight nearby, and cheer a great blow", () => {
    const world = { fight: { x: 10, y: 0, fighters: [{ x: 10, y: 0 }] }, scene: false, cheer: 0 };
    const p = run(makePeople(LIST), world, 3);
    expect(p[0].mood).toBe("watch");
    expect(p[0].yaw).toBeCloseTo(Math.atan2(-5, 5), 1);
    stepPeople(p, { ...world, cheer: 1 }, 1 / 30);
    expect(["cheer", "hands_up", "claphands"]).toContain(p[0].clip);
    expect(p[1].mood).not.toBe("watch"); // 30 m off
  });

  it("run back from a fighter who comes too near, and come home when it is over", () => {
    const p = makePeople([{ who: "granny01", at: [5, 5], yaw: -90, do: "talk", back: 8 }]);
    run(p, { fight: { x: 5, y: 3.6, fighters: [{ x: 5, y: 3.8 }] }, scene: false, cheer: 0 }, 1.5);
    expect(p[0].y).toBeGreaterThan(6);
    expect(p[0].y).toBeLessThanOrEqual(8.01);
    run(p, calm, 8);
    expect(Math.hypot(p[0].x - 5, p[0].y - 5)).toBeLessThan(0.3);
  });
});
