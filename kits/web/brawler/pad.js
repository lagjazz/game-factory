// The first gamepad, Xbox layout in the browser's "standard" mapping (kits/web/brawler).
// 0 A · 1 B · 2 X · 3 Y · 4 LB · 5 RB · 6 LT · 7 RT · 8 View · 9 Menu · 10 L3 · 11 R3 · 12–15 d-pad up/down/left/right.
export const A = 0, B = 1, X = 2, Y = 3, LB = 4, RB = 5, LT = 6, RT = 7, VIEW = 8, MENU = 9, L3 = 10, R3 = 11;
export const UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

export const gamepad = () => [...(navigator.getGamepads?.() ?? [])].find((g) => g && g.connected !== false) ?? null;

/** Buttons held now, as booleans by index (triggers count past half way). */
export function buttonsOf(gp) {
  return gp ? gp.buttons.map((b) => b.pressed || b.value > 0.5) : [];
}

/** Watches the pad for new presses: each call returns the buttons pressed since the last call (stick pushes count
 * as the d-pad, once per push). One watcher per screen; the fight keeps its own (input.js). */
export function watcher() {
  let was = buttonsOf(gamepad());
  let stickWas = 0;
  return () => {
    const gp = gamepad();
    const now = buttonsOf(gp);
    const fresh = new Set(now.flatMap((d, i) => (d && !was[i] ? [i] : [])));
    was = now;
    const sx = gp?.axes[0] ?? 0;
    const stick = sx < -0.6 ? LEFT : sx > 0.6 ? RIGHT : 0;
    if (stick && stick !== stickWas) fresh.add(stick);
    stickWas = stick;
    return fresh;
  };
}

/** A shake in the hands: strength 0..1 for ms. Quietly nothing on pads or browsers without rumble. */
export function rumble(strength, ms = 120) {
  const act = gamepad()?.vibrationActuator;
  act?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strength, weakMagnitude: Math.min(1, strength * 1.2) }).catch?.(() => {});
}
