// Mouse, touch and keyboard -> the game's actions. A tap chooses; a drag moves the map; wheel or two fingers zoom.
const TAP = 9; // pixels

export function listen(stage, view, act) {
  const fingers = new Map();
  let moved = 0;
  let pinch = 0;
  const gap = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  stage.addEventListener("contextmenu", (e) => e.preventDefault());
  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture(e.pointerId);
    if (e.button === 2) return act.cancel();
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) moved = 0;
    if (fingers.size === 2) [pinch, moved] = [gap(), 99];
  });
  stage.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    const now = [e.clientX, e.clientY];
    if (!was) return e.pointerType === "mouse" && act.hover(view.pick(...now));
    fingers.set(e.pointerId, now);
    moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
    if (fingers.size === 2) {
      const g = gap();
      view.zoom(pinch / g);
      pinch = g;
    } else if (moved > TAP) view.drag(was, now);
  });
  for (const type of ["pointerup", "pointercancel"])
    stage.addEventListener(type, (e) => {
      const had = fingers.delete(e.pointerId);
      if (had && type === "pointerup" && moved <= TAP && !fingers.size) act.tap(view.pick(e.clientX, e.clientY), e.pointerType !== "mouse", e.shiftKey);
    });
  stage.addEventListener("wheel", (e) => (e.preventDefault(), view.zoom(Math.exp(e.deltaY * 0.0011))), { passive: false });

  const held = new Set();
  const KEYS = { Space: "wave", KeyP: "pause", KeyF: "speed", KeyQ: "strike", KeyU: "upgrade", KeyT: "aim", Delete: "sell", Escape: "cancel" };
  addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
    if (e.repeat) return;
    held.add(e.code);
    const n = /^Digit(\d)$/.exec(e.code)?.[1];
    if (n) act.number(Number(n) - 1);
    else act[KEYS[e.code]]?.();
  });
  addEventListener("keyup", (e) => held.delete(e.code));
  addEventListener("blur", () => held.clear());
  return (dt) => {
    const on = (...c) => c.some((k) => held.has(k));
    const x = on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft");
    const y = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown");
    if (x || y) view.pan(x * dt * 24, y * dt * 24);
  };
}
