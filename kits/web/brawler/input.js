// Keyboard and gamepad -> the player's controls for one step (kits/web/brawler).
// WASD / arrows: move (the camera looks north, so W is up the screen)   U I: light / heavy punch   J K: light / heavy kick
// O: special (alone, toward or away from the foe; crouching with a full bar: the super)
// Space: jump   C or Ctrl (held): crouch   Shift (held): run   L (held) or holding away from the foe: guard
// Tab: next target   Esc / P: pause   M: move list.
// Xbox pad (pad.js): left stick or d-pad move; X / Y light / heavy punch, A / B light / heavy kick; LB jump; RB guard;
// LT crouch; RT special (as O); the stick pushed all the way runs; View next target; Menu pause; R3 move list.
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const KEYS = { KeyU: "LP", KeyI: "HP", KeyJ: "LK", KeyK: "HK", KeyO: "SP", Numpad4: "LP", Numpad5: "HP", Numpad1: "LK", Numpad2: "HK" };
import { A, B, buttonsOf, gamepad, LB, LT, MENU, R3, RB, RT, VIEW, X, Y } from "./pad.js";

const PAD = { [X]: "LP", [Y]: "HP", [A]: "LK", [B]: "HK", [RT]: "SP" };
export const RUN_TILT = 0.9; // the left stick pushed this far runs, as in most action games

/** A pad's axes and held buttons -> movement: {x, y, guard, crouch, hover, run}. The stick pushed all the way runs
 * (unless guarding); a little tilt walks facing the foe; the d-pad walks. */
export function padMove(axes, down) {
  let [x, y] = [axes[0] ?? 0, -(axes[1] ?? 0)];
  const tilt = Math.hypot(x, y);
  if (down[14]) x = -1;
  if (down[15]) x = 1;
  if (down[12]) y = 1;
  if (down[13]) y = -1;
  return { x, y, guard: !!down[RB], crouch: !!down[LT], hover: !!down[LB], run: tilt >= RUN_TILT && !down[RB] };
}

export function listen({ onPause = () => {}, onMoves = () => {}, onPick = () => {} } = {}) {
  const held = new Set();
  let pressed = new Set();
  let once = {};
  let padWas = null; // null: the first look only learns what is already held (the Ⓐ that closed the title is no kick)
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
    const gp = gamepad();
    if (!gp) return null;
    const down = buttonsOf(gp);
    padWas ??= down;
    for (const [i, b] of Object.entries(PAD)) if (down[i] && !padWas[i]) pressed.add(b);
    if (down[LB] && !padWas[LB]) once.jump = true;
    if (down[VIEW] && !padWas[VIEW]) once.lock = true;
    if (down[MENU] && !padWas[MENU]) onPause();
    if (down[R3] && !padWas[R3]) onMoves();
    padWas = down;
    return padMove(gp.axes, down);
  }

  return {
    /** While paused nothing reads the controls, but Menu must still resume and R3 still close the list: watch the
     * pad's edges and drop any punches or kicks pressed in the meantime. */
    poll() {
      pad();
      const taken = pressed; // the pause screen's own use: LP (pad X) or T changes the tune
      pressed = new Set();
      once = {};
      return taken;
    },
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
        hover: held.has("Space") || !!g?.hover, // jump kept down: an umbrella opens overhead (arms.js glide)
        lock: !!once.lock,
      };
      pressed = new Set();
      once = {};
      return out;
    },
  };
}
