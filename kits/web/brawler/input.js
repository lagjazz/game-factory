// Keyboard and gamepad -> the player's controls for one step (kits/web/brawler).
// WASD / arrows: move (the camera looks north, so W is up the screen)   U I: light / heavy punch   J K: light / heavy kick
// Space: jump   C or Ctrl (held): crouch   Shift (held): run   L (held) or holding away from the foe: guard
// Tab: next target   Esc / P: pause   M: move list.
// Gamepad: left stick; X / Y punches, A / B kicks; LB jump; RB guard; LT crouch; RT run; Back next target.
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const KEYS = { KeyU: "LP", KeyI: "HP", KeyJ: "LK", KeyK: "HK", Numpad4: "LP", Numpad5: "HP", Numpad1: "LK", Numpad2: "HK" };
const PAD = { 2: "LP", 3: "HP", 0: "LK", 1: "HK" };

export function listen({ onPause = () => {}, onMoves = () => {}, onPick = () => {} } = {}) {
  const held = new Set();
  let pressed = new Set();
  let once = {};
  let padWas = [];
  addEventListener("keydown", (e) => {
    if (e.code === "Tab" || MOVE[e.code] || e.code === "Space") e.preventDefault();
    if (e.repeat) return;
    held.add(e.code);
    if (KEYS[e.code]) pressed.add(KEYS[e.code]);
    if (e.code === "Space") once.jump = true;
    if (e.code === "Tab") once.lock = true;
    if (e.code === "Escape" || e.code === "KeyP") onPause();
    if (e.code === "KeyM") onMoves();
    if (/^Digit[1-3]$/.test(e.code)) onPick(Number(e.code.at(-1)) - 1);
  });
  addEventListener("keyup", (e) => held.delete(e.code));
  addEventListener("blur", () => held.clear());

  function pad() {
    const gp = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
    if (!gp) return null;
    const down = gp.buttons.map((b) => b.pressed || b.value > 0.5);
    for (const [i, b] of Object.entries(PAD)) if (down[i] && !padWas[i]) pressed.add(b);
    if (down[4] && !padWas[4]) once.jump = true;
    if (down[8] && !padWas[8]) once.lock = true;
    if (down[9] && !padWas[9]) onPause();
    padWas = down;
    let [x, y] = [gp.axes[0] ?? 0, -(gp.axes[1] ?? 0)];
    if (down[14]) x = -1;
    if (down[15]) x = 1;
    if (down[12]) y = 1;
    if (down[13]) y = -1;
    return { x, y, guard: down[5], crouch: down[6], run: down[7] };
  }

  return {
    /** The controls for the next step: presses since the last read are used up, held keys stay. */
    read() {
      let [sx, sy] = [0, 0];
      for (const code of held) if (MOVE[code]) [sx, sy] = [sx + MOVE[code][0], sy + MOVE[code][1]];
      const g = pad();
      if (g && Math.hypot(g.x, g.y) > 0.3) [sx, sy] = [g.x, g.y];
      const len = Math.hypot(sx, sy);
      if (len > 1) [sx, sy] = [sx / len, sy / len];
      const out = {
        sx, sy,
        pressed: [...pressed],
        held: Object.entries(KEYS).filter(([k]) => held.has(k)).map(([, b]) => b),
        crouch: held.has("KeyC") || held.has("ControlLeft") || !!g?.crouch,
        run: held.has("ShiftLeft") || held.has("ShiftRight") || !!g?.run,
        guard: held.has("KeyL") || !!g?.guard,
        jump: !!once.jump,
        lock: !!once.lock,
      };
      pressed = new Set();
      once = {};
      return out;
    },
  };
}
