// Keyboard and mouse -> the player's intent. WASD moves, the mouse aims, left button fires, right button held
// aims a grenade and throws it on release, Shift held sprints (no shooting meanwhile), Space rolls, C crouches, R reloads, 1-6 or Q change guns, E climbs into a machine or calls an air strike
// (with a radio), V uses the gadget one carries, F sends
// the squad where the mouse points (F near yourself calls them back), the wheel zooms, P pauses.
// Do not edit: change game.json instead.
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

export function listen(stage, view, { onPause = () => {} } = {}) {
  const held = new Set();
  const mouse = { x: innerWidth / 2, y: innerHeight / 2, fire: false, grenade: false };
  let once = {}; // presses that act one time: taken by the next step
  stage.addEventListener("contextmenu", (e) => e.preventDefault());
  addEventListener("keydown", (e) => {
    if (e.repeat) return;
    held.add(e.code);
    if (e.code === "Space") once.roll = true;
    if (e.code === "KeyC" || e.code === "ControlLeft") once.crouch = true;
    if (e.code === "KeyR") once.reload = true;
    if (e.code === "Digit1") once.swap = 0;
    if (e.code === "Digit2") once.swap = 1;
    if (e.code === "Digit3") once.swap = 2;
    if (e.code === "Digit4") once.swap = 3;
    if (e.code === "Digit5") once.swap = 4;
    if (e.code === "Digit6") once.swap = 5;
    if (e.code === "KeyE") once.strike = true;
    if (e.code === "KeyV" || e.code === "KeyX") once.gadget = true;
    if (e.code === "KeyQ") once.swap = true;
    if (e.code === "KeyF") once.order = true;
    if (e.code === "KeyG") once.grenade = true;
    if (e.code === "KeyP" || e.code === "Escape") onPause();
    if (MOVE[e.code] || e.code === "Space") e.preventDefault();
  });
  addEventListener("keyup", (e) => held.delete(e.code));
  addEventListener("blur", () => {
    held.clear();
    mouse.fire = mouse.grenade = false;
  });
  stage.addEventListener("pointermove", (e) => Object.assign(mouse, { x: e.clientX, y: e.clientY }));
  stage.addEventListener("pointerdown", (e) => {
    Object.assign(mouse, { x: e.clientX, y: e.clientY });
    if (e.button === 0) mouse.fire = true;
    if (e.button === 2) mouse.grenade = true;
  });
  addEventListener("pointerup", (e) => {
    if (e.button === 0) mouse.fire = false;
    if (e.button === 2 && mouse.grenade) {
      mouse.grenade = false;
      once.grenade = true;
    }
  });
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    view.zoom(Math.sign(e.deltaY) * 0.1);
  }, { passive: false });

  return {
    mouse,
    /** Where the mouse points on the field, in game metres. */
    aim: () => view.toGround(mouse.x, mouse.y),
    /** The intent for the next step; one-time presses are used up. */
    read() {
      let [mx, my] = [0, 0];
      for (const code of held) if (MOVE[code]) [mx, my] = [mx + MOVE[code][0], my + MOVE[code][1]];
      const at = view.toGround(mouse.x, mouse.y);
      const it = { mx, my, fire: mouse.fire, ...(at && { ax: at[0], ay: at[1] }) };
      if (held.has("ShiftLeft") || held.has("ShiftRight")) it.sprint = true;
      if (once.roll) it.roll = true;
      if (once.crouch) it.crouch = true;
      if (once.reload) it.reload = true;
      if (once.swap !== undefined) it.swap = once.swap;
      if (once.order && at) it.order = at;
      if (once.grenade && at) it.grenade = at;
      if (once.strike && at) it.strike = at;
      if (once.gadget && at) it.gadget = at;
      once = {};
      return it;
    },
    throwing: () => (mouse.grenade ? view.toGround(mouse.x, mouse.y) : null),
  };
}
