import { describe, expect, it } from "vitest";
import { pickMove } from "../shooter/moves.js";

const base = { alive: true, crouching: false, rolling: false, moving: false, speed: 0, moveYaw: 0, aimYaw: 0, reloading: false, throwing: false, firing: false, ready: false, hurt: false, fromFront: false };
const pick = (o) => pickMove({ ...base, ...o });

describe("which clip a soldier plays", () => {
  it("shows what he knows: gun low at ease, up when he is ready", () => {
    expect(pick({}).clip).toBe("idle");
    expect(pick({ ready: true }).clip).toBe("aim");
    expect(pick({ crouching: true }).clip).toBe("crouch");
    expect(pick({ crouching: true, ready: true }).clip).toBe("crouch_aim");
    expect(pick({ ready: true, firing: true }).clip).toBe("fire");
  });
  it("walks, runs or creeps the way he moves, whichever way he faces", () => {
    const run = (moveYaw, o = {}) => pick({ moving: true, speed: 3.2, moveYaw, ...o }).clip;
    expect(run(0)).toBe("run");
    expect(run(Math.PI)).toBe("run_back");
    expect(run(Math.PI / 2)).toBe("run_left");
    expect(run(-Math.PI / 2)).toBe("run_right");
    expect(run(Math.PI / 2, { aimYaw: Math.PI / 2 })).toBe("run"); // facing the way he goes
    expect(run(0, { speed: 1.3 })).toBe("walk");
    expect(run(Math.PI, { speed: 1.3 })).toBe("walk_back");
    expect(run(0, { crouching: true, speed: 1.4 })).toBe("crouch_walk");
    expect(run(-Math.PI / 2, { crouching: true, speed: 1.4 })).toBe("crouch_right");
  });
  it("plays the legs as fast as he really goes", () => {
    const slow = pick({ moving: true, speed: 2.4 }).rate;
    const fast = pick({ moving: true, speed: 3.6 }).rate;
    expect(slow).toBeLessThan(fast);
    expect(pick({ moving: true, speed: 30 }).rate).toBeLessThanOrEqual(1.6);
  });
  it("a roll, a throw, a reload, a hit and a death come before the rest", () => {
    expect(pick({ rolling: true, moving: true, speed: 6 }).clip).toBe("roll");
    expect(pick({ throwing: true, ready: true }).clip).toBe("grenade");
    expect(pick({ reloading: true, ready: true }).clip).toBe("reload");
    expect(pick({ reloading: true, moving: true, speed: 3 }).clip).toBe("run"); // reloads on the move with his legs running
    expect(pick({ hurt: true, ready: true }).clip).toBe("hurt");
    expect(pick({ alive: false }).clip).toBe("death");
    expect(pick({ alive: false, fromFront: true }).clip).toBe("death_front");
    expect(pick({ alive: false, crouching: true }).clip).toBe("death_crouch");
    expect(pick({ alive: false }).loop).toBe(false);
    expect(pick({}).loop).toBe(true);
  });
});
