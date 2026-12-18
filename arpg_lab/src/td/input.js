// Mouse, touch and keyboard -> the game's actions. A tap chooses; a drag moves the map; wheel or two fingers zoom;
// a right (or middle) drag or a two-finger twist turns the view, R puts it back.
const TAP = 9; // pixels
const TURN = 0.006; // radians of turn per pixel dragged sideways
const TILT = 0.004; // radians of tilt per pixel dragged up or down

export function listen(stage, view, act) {
  const fingers = new Map();
  let moved = 0;
  let pinch = 0;
  let twist = 0;
  let spin = null; // a right or middle button held down: {at, moved, button}
  const gap = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  const angle = () => {
    const [a, b] = [...fingers.values()];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  stage.addEventListener("contextmenu", (e) => e.preventDefault());
  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2) return (e.preventDefault?.(), (spin = { at: [e.clientX, e.clientY], moved: 0, button: e.button }));
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) moved = 0;
    if (fingers.size === 2) [pinch, twist, moved] = [gap(), angle(), 99];
  });
  stage.addEventListener("pointermove", (e) => {
    const now = [e.clientX, e.clientY];
    if (spin) {
      const [dx, dy] = [now[0] - spin.at[0], now[1] - spin.at[1]];
      spin.moved += Math.hypot(dx, dy);
      spin.at = now;
      if (spin.moved > TAP) view.turn(dx * TURN, dy * TILT);
      return;
    }
    const was = fingers.get(e.pointerId);
    if (!was) return e.pointerType === "mouse" && act.hover(view.pick(...now));
    fingers.set(e.pointerId, now);
    moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
    if (fingers.size === 2) {
      const g = gap();
      view.zoom(pinch / g);
      pinch = g;
      const a = angle();
      const turned = Math.atan2(Math.sin(a - twist), Math.cos(a - twist));
      if (Math.abs(turned) > 0.004) view.turn(turned, 0);
      twist = a;
    } else if (moved > TAP) view.drag(was, now);
  });
  for (const type of ["pointerup", "pointercancel"])
    stage.addEventListener(type, (e) => {
      if (spin && (e.button === spin.button || type === "pointercancel")) {
        if (type === "pointerup" && spin.button === 2 && spin.moved <= TAP) act.cancel();
        spin = null;
        return;
      }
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
    else if (e.code === "KeyR") view.straighten();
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
