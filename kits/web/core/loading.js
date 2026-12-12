// The "Loading…" box. It is written into index.html, so it shows before any script arrives; this module only
// says which step is running, counts the files, and takes the box away when the game is ready (or shows what broke).

/**
 * @param {HTMLElement | null} box  #loading from index.html
 * @param {{ fetch: typeof fetch }} win  where fetch lives; it is wrapped to count files until done()
 */
export function makeLoading(box, win = globalThis) {
  const step = box?.querySelector("[data-step]");
  const count = box?.querySelector("[data-count]");
  const real = win.fetch;
  let asked = 0;
  let got = 0;
  let over = !box;
  const show = () => {
    if (!over && count) count.textContent = `${got} / ${asked} files`;
  };
  if (!over && real) {
    win.fetch = (...args) => {
      asked += 1;
      show();
      return real.apply(win, args).finally(() => {
        got += 1;
        show();
      });
    };
  }
  const stop = () => {
    over = true;
    if (real) win.fetch = real;
  };
  return {
    say(text) {
      if (!over && step) step.textContent = text;
    },
    done() {
      if (over) return;
      stop();
      box.remove();
    },
    fail(text) {
      if (over) return;
      stop();
      box.dataset.failed = "";
      const title = box.querySelector("h1");
      if (title) title.textContent = "Something went wrong · 出错了";
      if (step) step.textContent = `Could not load: ${text}`;
      if (count) count.textContent = "Refresh the page to try again · 请刷新页面重试";
    },
  };
}
