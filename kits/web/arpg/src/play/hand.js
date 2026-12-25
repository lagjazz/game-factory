// Gamepad first (Xbox layout), keyboard and mouse, touch: -> {mx, my, attack, heavy, dodge, fire, frost, venom, whirl, flask, menu, left, right, ok}
const PAD = { 0: ["dodge", "ok"], 1: ["dodge", "back"], 2: ["attack"], 3: ["heavy"], 4: ["s2"], 5: ["s1"], 6: ["s3"], 7: ["s4"], 8: ["book"], 10: ["great"], 11: ["great"], 9: ["menu", "ok"], 12: ["flask", "up"], 13: ["flask", "down"], 14: ["left"], 15: ["right"] };
const KEY = { KeyJ: ["attack"], KeyK: ["heavy"], Space: ["dodge", "ok"], KeyL: ["dodge"], Digit1: ["s1"], Digit2: ["s2"], Digit3: ["s3"], Digit4: ["s4"], KeyR: ["great"], KeyB: ["book"], Tab: ["book"], ArrowUp: ["up"], ArrowDown: ["down"], KeyW: ["up"], KeyS: ["down"], KeyQ: ["flask"], Escape: ["menu"], Enter: ["ok"], ArrowLeft: ["left"], ArrowRight: ["right"], KeyA: ["left"], KeyD: ["right"] };
export const NAMES = {
  pad: { attack: "X", heavy: "Y", dodge: "A", s1: "RB", s2: "LB", s3: "LT", s4: "RT", great: "按下摇杆", book: "View", flask: "十字键", ok: "A", menu: "Start" },
  keys: { attack: "J", heavy: "K", dodge: "空格", s1: "1", s2: "2", s3: "3", s4: "4", great: "R", book: "B", flask: "Q", ok: "回车", menu: "Esc" },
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
      const lift = long > 0.6 && Math.abs(ay) > 0.6 ? Math.sign(ay) : 0;
      if (lift && lift !== this.lift) this.fresh.add(lift < 0 ? "up" : "down");
      this.lift = lift;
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
    const b = [["attack", "剑", 24, 104], ["heavy", "重", 104, 52], ["dodge", "滚", 24, 24], ["s1", "一", 178, 24], ["s2", "二", 178, 96], ["s3", "三", 104, 128], ["s4", "四", 24, 184], ["great", "钟", 24, 264], ["flask", "药", 104, 204]];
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
