// Keyboard, mouse, gamepad and touch -> {ix, iy, attack, heavy, dodge, jump}. ix right, iy up/away.
const KEYS = { KeyJ: "attack", KeyK: "heavy", KeyL: "dodge", ShiftLeft: "dodge", Space: "jump" };
const PAD = { 2: "attack", 3: "heavy", 1: "dodge", 0: "jump" };

export class Input {
  constructor(kind, stage) {
    this.kind = kind;
    this.down = new Set();
    this.pressed = new Set();
    this.look = [0, 0];
    this.stick = null;
    this.padWas = {};
    this.lastDevice = "keys";
    addEventListener("keydown", (e) => {
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      if (KEYS[e.code]) this.press(KEYS[e.code]);
    });
    addEventListener("keyup", (e) => this.down.delete(e.code));
    addEventListener("blur", () => this.down.clear());
    stage.addEventListener("contextmenu", (e) => e.preventDefault());
    stage.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") return;
      if (kind === "3d" && !document.pointerLockElement) stage.requestPointerLock?.()?.catch?.(() => {});
      this.press(e.button === 2 ? "heavy" : "attack");
    });
    addEventListener("pointermove", (e) => {
      if (document.pointerLockElement) this.look = [this.look[0] + e.movementX, this.look[1] + e.movementY];
    });
  }
  press(action) {
    // only the side view has a jump; elsewhere the same key dodges
    this.pressed.add(action === "jump" && this.kind !== "2d" ? "dodge" : action);
  }
  touch(root) {
    const layer = document.createElement("div");
    layer.className = "touch";
    const buttons = [["attack", "ATK", 24, 92], ["heavy", "HVY", 108, 40], ["dodge", "DGE", 24, 8], ...(this.kind === "2d" ? [["jump", "JMP", 108, 130]] : [])];
    layer.innerHTML = '<div class="stick" data-stick><b></b></div>' + buttons.map(([a, t, r, b]) => `<button class="btn" data-a="${a}" style="right:${r}px;bottom:${b}px">${t}</button>`).join("");
    root.append(layer);
    const stick = layer.querySelector("[data-stick]");
    const knob = stick.firstChild;
    const drag = (e) => {
      const r = stick.getBoundingClientRect();
      const dx = (e.clientX - r.left - r.width / 2) / (r.width / 2);
      const dy = (e.clientY - r.top - r.height / 2) / (r.height / 2);
      const n = Math.max(1, Math.hypot(dx, dy));
      this.stick = [dx / n, -dy / n];
      knob.style.transform = `translate(${(dx / n) * 40}px, ${(dy / n) * 40}px)`;
    };
    stick.addEventListener("pointerdown", (e) => (stick.setPointerCapture(e.pointerId), drag(e)));
    stick.addEventListener("pointermove", (e) => stick.hasPointerCapture(e.pointerId) && drag(e));
    for (const ev of ["pointerup", "pointercancel"]) stick.addEventListener(ev, () => ((this.stick = null), (knob.style.transform = "")));
    for (const b of layer.querySelectorAll("[data-a]")) b.addEventListener("pointerdown", (e) => (e.preventDefault(), this.press(b.dataset.a)));
  }
  read() {
    const on = (...codes) => codes.some((c) => this.down.has(c));
    let ix = (on("KeyD", "ArrowRight") ? 1 : 0) - (on("KeyA", "ArrowLeft") ? 1 : 0);
    let iy = (on("KeyW", "ArrowUp") ? 1 : 0) - (on("KeyS", "ArrowDown") ? 1 : 0);
    if (this.stick) [ix, iy] = this.stick;
    const pad = navigator.getGamepads?.().find(Boolean);
    if (pad) {
      const dead = (v) => (Math.abs(v) < 0.2 ? 0 : v);
      if (dead(pad.axes[0]) || dead(pad.axes[1])) [ix, iy] = [dead(pad.axes[0]), -dead(pad.axes[1])];
      this.look = [this.look[0] + dead(pad.axes[2] ?? 0) * 14, this.look[1] + dead(pad.axes[3] ?? 0) * 8];
      for (const [i, a] of Object.entries(PAD)) {
        const is = pad.buttons[i]?.pressed;
        if (is && !this.padWas[i]) this.press(a);
        this.padWas[i] = is;
      }
    }
    const n = Math.max(1, Math.hypot(ix, iy));
    const out = { ix: ix / n, iy: iy / n };
    for (const a of this.pressed) out[a] = true;
    this.pressed.clear();
    return out;
  }
  takeLook() {
    const l = this.look;
    this.look = [0, 0];
    return l;
  }
}
