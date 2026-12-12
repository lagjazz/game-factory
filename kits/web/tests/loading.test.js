import { describe, expect, it, vi } from "vitest";
import { makeLoading } from "../core/loading.js";

// the loading box from index.html: a step line, a file count, and remove()
function setup(fetched = () => Promise.resolve("ok")) {
  const step = { textContent: "" };
  const count = { textContent: "" };
  const title = { textContent: "Loading" };
  const box = { dataset: {}, title, remove: vi.fn(), querySelector: (q) => ({ "[data-step]": step, "[data-count]": count, h1: title })[q] };
  const win = { fetch: vi.fn(fetched) };
  const real = win.fetch;
  return { box, step, count, win, real, loading: makeLoading(box, win) };
}

describe("loading box", () => {
  it("says what is loading now", () => {
    const { step, loading } = setup();
    loading.say("Ground and sky");
    expect(step.textContent).toBe("Ground and sky");
  });

  it("counts the files as they arrive and still hands back what was fetched", async () => {
    const { count, win, real, loading } = setup();
    const a = win.fetch("a.glb");
    expect(count.textContent).toBe("0 / 1 files");
    expect(await a).toBe("ok");
    await win.fetch("b.glb");
    expect(count.textContent).toBe("2 / 2 files");
    expect(real).toHaveBeenCalledWith("a.glb");
    loading.done();
  });

  it("counts a failed file too, and lets the failure through", async () => {
    const { count, win } = setup(() => Promise.reject(new Error("404")));
    await expect(win.fetch("gone.glb")).rejects.toThrow("404");
    expect(count.textContent).toBe("1 / 1 files");
  });

  it("goes away when the game is ready and gives fetch back", () => {
    const { box, step, win, real, loading } = setup();
    loading.done();
    expect(box.remove).toHaveBeenCalled();
    expect(win.fetch).toBe(real);
    loading.say("late");
    expect(step.textContent).toBe("");
  });

  it("shows a failure instead of a black page", () => {
    const { box, step, count, loading } = setup();
    loading.fail("assets/env/0/env.json: 404");
    expect(box.dataset.failed).toBe("");
    expect(box.title.textContent).not.toMatch(/loading/i);
    expect(step.textContent).toContain("env.json: 404");
    expect(count.textContent).toMatch(/refresh/i);
    expect(box.remove).not.toHaveBeenCalled();
  });

  it("does nothing without a box (pages that have none)", () => {
    const win = { fetch: vi.fn() };
    const real = win.fetch;
    const loading = makeLoading(null, win);
    loading.say("x");
    loading.fail("y");
    loading.done();
    expect(win.fetch).toBe(real);
  });
});
