import { beforeEach, describe, expect, it, vi } from "vitest";
import { listen } from "../td/input.js";

// a stage that takes pointer events like a canvas does
function setup() {
  const stage = new EventTarget();
  stage.setPointerCapture = () => {};
  const view = { pick: () => [0, 0], drag: vi.fn(), zoom: vi.fn(), pan: vi.fn(), turn: vi.fn(), straighten: vi.fn() };
  const act = { cancel: vi.fn(), tap: vi.fn(), hover: vi.fn(), number: vi.fn() };
  listen(stage, view, act);
  const fire = (type, o) => stage.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: "mouse", button: 0, clientX: 0, clientY: 0, ...o }));
  return { view, act, fire };
}

beforeEach(() => {
  globalThis.addEventListener ??= () => {};
});

describe("turning the view", () => {
  it("a right drag turns and tilts the view instead of cancelling", () => {
    const { view, act, fire } = setup();
    fire("pointerdown", { button: 2, clientX: 100, clientY: 100 });
    fire("pointermove", { clientX: 160, clientY: 120 });
    fire("pointerup", { button: 2, clientX: 160, clientY: 120 });
    expect(view.turn).toHaveBeenCalled();
    const [yaw, pitch] = view.turn.mock.calls[0];
    expect(yaw).toBeGreaterThan(0);
    expect(pitch).toBeGreaterThan(0);
    expect(act.cancel).not.toHaveBeenCalled();
    expect(view.drag).not.toHaveBeenCalled();
  });
  it("a right click that does not move still cancels", () => {
    const { view, act, fire } = setup();
    fire("pointerdown", { button: 2, clientX: 100, clientY: 100 });
    fire("pointerup", { button: 2, clientX: 101, clientY: 100 });
    expect(act.cancel).toHaveBeenCalledOnce();
    expect(view.turn).not.toHaveBeenCalled();
  });
  it("the middle button turns too, and the left button still moves the map", () => {
    const { view, fire } = setup();
    fire("pointerdown", { button: 1, clientX: 0, clientY: 0 });
    fire("pointermove", { clientX: -50, clientY: 0 });
    fire("pointerup", { button: 1 });
    expect(view.turn.mock.calls[0][0]).toBeLessThan(0);
    fire("pointerdown", { button: 0, clientX: 0, clientY: 0 });
    fire("pointermove", { clientX: 40, clientY: 0 });
    expect(view.drag).toHaveBeenCalled();
  });
  it("two fingers twisting turn the view", () => {
    const { view, fire } = setup();
    fire("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 0, clientY: 0 });
    fire("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 100, clientY: 0 });
    fire("pointermove", { pointerId: 2, pointerType: "touch", clientX: 0, clientY: 100 }); // a quarter turn, same gap
    expect(view.turn).toHaveBeenCalled();
    expect(Math.abs(view.turn.mock.calls.at(-1)[0])).toBeCloseTo(Math.PI / 2, 1);
  });
});
