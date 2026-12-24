// Gamepad first (Xbox layout), keyboard and mouse, touch: -> {mx, my, attack, heavy, dodge, fire, frost, venom, whirl, flask, menu, left, right, ok}
const PAD = { 0: ["dodge", "ok"], 1: ["dodge", "back"], 2: ["attack"], 3: ["heavy"], 4: ["frost"], 5: ["fire"], 6: ["venom"], 7: ["whirl"], 9: ["menu", "ok"], 12: ["flask"], 13: ["flask"], 14: ["left"], 15: ["right"] };
const KEY = { KeyJ: ["attack"], KeyK: ["heavy"], Space: ["dodge", "ok"], KeyL: ["dodge"], Digit1: ["fire"], Digit2: ["frost"], Digit3: ["venom"], Digit4: ["whirl"], KeyQ: ["flask"], Escape: ["menu"], Enter: ["ok"], ArrowLeft: ["left"], ArrowRight: ["right"], KeyA: ["left"], KeyD: ["right"] };
export const NAMES = {
  pad: { attack: "X", heavy: "Y", dodge: "A", fire: "RB", frost: "LB", venom: "LT", whirl: "RT", flask: "十字键", ok: "A", menu: "Start" },
  keys: { attack: "J", heavy: "K", dodge: "空格", fire: "1", frost: "2", venom: "3", whirl: "4", flask: "Q", ok: "回车", menu: "Esc" },
};

export class Hand {
  constructor(stage) {
    this.down = new Set();
    this.fresh = new Set();
    this.was = {};
    this.device = [...(navigator.getGamepads?.() ?? [])].some(Boolean) ? "pad" : "keys";
    addEventListener("gamepadconnected", () => (this.device = "pad"));
    addEventListener("keydown", (e) => {
      if (/^(Space|Arrow|Tab)/.test(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.device = "keys";
      this.down.add(e.code);
      for (const a of KEY[e.code] ?? []) this.fresh.add(a);
    });
    addEventListener("keyup", (e) => this.down.delete(e.code));
    addEventListener("blur", () => this.down.clear());
    stage.addEventListener("contextmenu", (e) => e.preventDefault());
    stage.addEventListener("pointerdown", (e) => { if (e.pointerType !== "touch") { this.device = "keys"; this.fresh.add(e.button === 2 ? "heavy" : "attack"); } });
  }
  press(a) { this.fresh.add(a); }
  read() {
    const on = (...c) => c.some((k) => this.down.has(k)), out = {};
    let x = on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft"), y = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown");
    if (this.stick) [x, y] = this.stick;
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
    if (pad) {
      const [ax, ay] = pad.axes, long = Math.hypot(ax, ay);
      if (long > 0.22) { x = ax; y = -ay; this.device = "pad"; }
      for (const [i, names] of Object.entries(PAD)) {
        const is = pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.4;
        if (is && !this.was[i]) { this.device = "pad"; for (const a of names) this.fresh.add(a); }
        this.was[i] = is;
      }
      const flick = long > 0.6 && Math.abs(ax) > 0.6 ? Math.sign(ax) : 0;        // the stick moves through a menu too
      if (flick && flick !== this.flick) this.fresh.add(flick < 0 ? "left" : "right");
      this.flick = flick;
    }
    const n = Math.max(1, Math.hypot(x, y));
    out.mx = x / n; out.my = y / n;
    for (const a of this.fresh) out[a] = true;
    this.fresh.clear();
    return out;
  }
  rumble(strong, weak, ms) { if (this.device === "pad") [...navigator.getGamepads()].find((p) => p?.connected)?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {}); }
  touch(root) {
    const el = document.createElement("div");
    el.className = "touch";
    const b = [["attack", "剑", 24, 104], ["heavy", "重", 104, 52], ["dodge", "滚", 24, 24], ["fire", "火", 178, 24], ["frost", "冰", 178, 96], ["venom", "毒", 104, 128], ["whirl", "旋", 24, 184], ["flask", "药", 104, 204]];
    el.innerHTML = '<div class="stick"><b></b></div>' + b.map(([a, t, r, y]) => `<button data-a="${a}" style="right:${r}px;bottom:${y}px">${t}</button>`).join("");
    root.append(el);
    const s = el.querySelector(".stick"), knob = s.firstChild;
    const drag = (e) => { const r = s.getBoundingClientRect(), dx = (e.clientX - r.left - r.width / 2) / (r.width / 2), dy = (e.clientY - r.top - r.height / 2) / (r.height / 2), n = Math.max(1, Math.hypot(dx, dy)); this.stick = [dx / n, -dy / n]; knob.style.transform = `translate(${(dx / n) * 40}px,${(dy / n) * 40}px)`; };
    s.addEventListener("pointerdown", (e) => { s.setPointerCapture(e.pointerId); drag(e); });
    s.addEventListener("pointermove", (e) => s.hasPointerCapture(e.pointerId) && drag(e));
    for (const k of ["pointerup", "pointercancel"]) s.addEventListener(k, () => { this.stick = null; knob.style.transform = ""; });
    for (const q of el.querySelectorAll("button")) q.addEventListener("pointerdown", (e) => { e.preventDefault(); this.press(q.dataset.a); });
  }
}
