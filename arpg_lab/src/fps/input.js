// Unified FPS Input: Keyboard/Mouse (PointerLock), Gamepad API, and Landscape Mobile Touch Controls.

export class FpsInput {
  constructor(stage, touchRoot) {
    this.stage = stage;
    this.keys = new Set();
    this.mouseDown = [false, false, false];
    this.lookDX = 0;
    this.lookDY = 0;
    this.queued = {
      jump: false,
      slide: false,
      quickSwap: false,
      weaponSlot: -1,
      reload: false,
      grenade: false,
      melee: false,
      overdrive: false,
      pause: false,
    };
    this.touchMove = { x: 0, y: 0 };
    this.touchButtons = { fire: false, ads: false, sprint: false, crouch: false };
    this.locked = false;
    this.prevPadButtons = [];

    this._bindKeyboard();
    this._bindMouse();
    if (touchRoot) this._buildTouchUi(touchRoot);
  }

  requestLock() {
    if (document.pointerLockElement !== this.stage && this.stage.requestPointerLock) {
      try { this.stage.requestPointerLock(); } catch {}
    }
  }

  exitLock() {
    if (document.pointerLockElement && document.exitPointerLock) {
      this._suppressUnlockPause = true;
      try { document.exitPointerLock(); } catch {}
    }
  }

  _bindKeyboard() {
    addEventListener("keydown", (e) => {
      if (e.repeat && ["KeyQ", "KeyR", "KeyG", "KeyV", "KeyF", "KeyX", "KeyE", "Digit1", "Digit2", "Digit3", "Escape"].includes(e.code)) return;
      this.keys.add(e.code);
      if (e.code === "Space") this.queued.jump = true;
      if (e.code === "KeyQ") this.queued.quickSwap = true;
      if (e.code === "Digit1") this.queued.weaponSlot = 0;
      if (e.code === "Digit2") this.queued.weaponSlot = 1;
      if (e.code === "Digit3") this.queued.weaponSlot = 2;
      if (e.code === "KeyR") this.queued.reload = true;
      if (e.code === "KeyG") this.queued.grenade = true;
      if (e.code === "KeyV" || e.code === "KeyF") this.queued.melee = true;
      if (e.code === "KeyX" || e.code === "KeyE") this.queued.overdrive = true;
      if (e.code === "ControlLeft" || (e.code === "KeyC" && this.keys.has("ShiftLeft"))) this.queued.slide = true;
      if (e.code === "Escape") this.queued.pause = true;
    });
    addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });
    addEventListener("blur", () => {
      this.keys.clear();
      this.mouseDown = [false, false, false];
    });
  }

  _bindMouse() {
    this._lastClientX = null;
    this._lastClientY = null;
    this.canAutoLock = () => false;

    document.addEventListener("pointerlockchange", () => {
      const wasLocked = this.locked;
      this.locked = document.pointerLockElement === this.stage;
      this._lastClientX = null;
      this._lastClientY = null;
      if (wasLocked && !this.locked) {
        if (this._suppressUnlockPause) this._suppressUnlockPause = false;
        else this.queued.pause = true;
      }
    });
    addEventListener("mousemove", (e) => {
      if (this.locked) {
        this.lookDX += e.movementX || 0;
        this.lookDY += e.movementY || 0;
      } else if (this.canAutoLock()) {
        // Smooth fallback look even before PointerLock engages (or on browsers restricting PointerLock over LAN HTTP)
        const dx = e.movementX || (this._lastClientX !== null ? e.clientX - this._lastClientX : 0);
        const dy = e.movementY || (this._lastClientY !== null ? e.clientY - this._lastClientY : 0);
        this._lastClientX = e.clientX;
        this._lastClientY = e.clientY;
        if (Math.abs(dx) < 120 && Math.abs(dy) < 120) {
          this.lookDX += dx;
          this.lookDY += dy;
        }
      }
    });
    this.stage.addEventListener("mousedown", (e) => {
      this.mouseDown[e.button] = true;
      if (!this.locked && this.canAutoLock()) this.requestLock();
    });
    addEventListener("mouseup", (e) => {
      this.mouseDown[e.button] = false;
    });
    this.stage.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("wheel", (e) => {
      if (!this.locked && !this.canAutoLock()) return;
      if (Math.abs(e.deltaY) > 4) this.queued.quickSwap = true;
    }, { passive: true });
  }

  _buildTouchUi(root) {
    const isTouch = matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
    const wrap = document.createElement("div");
    wrap.className = "ir-touch" + (isTouch ? " active" : "");
    wrap.innerHTML = `
      <div class="ir-stick" data-stick><div class="ir-knob"></div></div>
      <div class="ir-lookpad" data-look></div>
      <div class="ir-tbtns">
        <button data-act="fire" class="big">FIRE</button>
        <button data-act="ads">ADS</button>
        <button data-act="jump">JUMP</button>
        <button data-act="slide">SLIDE</button>
        <button data-act="crouch">CROUCH</button>
        <button data-act="swap">Q</button>
        <button data-act="grenade">GREN</button>
        <button data-act="melee">MELEE</button>
        <button data-act="overdrive" class="accent">OVER</button>
        <button data-act="pause">II</button>
      </div>
    `;
    root.appendChild(wrap);

    const stick = wrap.querySelector("[data-stick]");
    const knob = stick.querySelector(".ir-knob");
    let stickId = null, sx = 0, sy = 0;
    stick.addEventListener("touchstart", (e) => {
      const t = e.changedTouches[0];
      stickId = t.identifier;
      const r = stick.getBoundingClientRect();
      sx = r.left + r.width / 2;
      sy = r.top + r.height / 2;
    }, { passive: true });
    stick.addEventListener("touchmove", (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== stickId) continue;
        const dx = t.clientX - sx, dy = t.clientY - sy;
        const max = 42;
        const len = Math.hypot(dx, dy) || 1;
        const c = Math.min(max, len);
        const nx = (dx / len) * (c / max);
        const ny = (dy / len) * (c / max);
        this.touchMove.x = nx;
        this.touchMove.y = -ny;
        this.touchButtons.sprint = c / max > 0.85 && -ny > 0.5;
        knob.style.transform = `translate(${nx * max}px, ${ny * max}px)`;
      }
    }, { passive: true });
    const endStick = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          stickId = null;
          this.touchMove.x = this.touchMove.y = 0;
          this.touchButtons.sprint = false;
          knob.style.transform = "";
        }
      }
    };
    stick.addEventListener("touchend", endStick, { passive: true });
    stick.addEventListener("touchcancel", endStick, { passive: true });

    const look = wrap.querySelector("[data-look]");
    let lookId = null, lx = 0, ly = 0;
    look.addEventListener("touchstart", (e) => {
      const t = e.changedTouches[0];
      lookId = t.identifier; lx = t.clientX; ly = t.clientY;
    }, { passive: true });
    look.addEventListener("touchmove", (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== lookId) continue;
        this.lookDX += (t.clientX - lx) * 1.9;
        this.lookDY += (t.clientY - ly) * 1.9;
        lx = t.clientX; ly = t.clientY;
      }
    }, { passive: true });
    look.addEventListener("touchend", (e) => {
      for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null;
    }, { passive: true });

    wrap.querySelectorAll("[data-act]").forEach((btn) => {
      const act = btn.dataset.act;
      btn.addEventListener("touchstart", (e) => {
        e.preventDefault();
        if (act === "fire") this.touchButtons.fire = true;
        else if (act === "ads") this.touchButtons.ads = !this.touchButtons.ads;
        else if (act === "crouch") this.touchButtons.crouch = !this.touchButtons.crouch;
        else if (act === "jump") this.queued.jump = true;
        else if (act === "slide") this.queued.slide = true;
        else if (act === "swap") this.queued.quickSwap = true;
        else if (act === "grenade") this.queued.grenade = true;
        else if (act === "melee") this.queued.melee = true;
        else if (act === "overdrive") this.queued.overdrive = true;
        else if (act === "pause") this.queued.pause = true;
      });
      btn.addEventListener("touchend", () => {
        if (act === "fire") this.touchButtons.fire = false;
      });
    });
  }

  _pollGamepad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && Array.from(pads).find((p) => p && p.connected);
    if (!pad) return { mx: 0, my: 0, fire: false, ads: false, sprint: false, crouch: false };
    const dz = (v) => (Math.abs(v) < 0.16 ? 0 : v);
    const mx = dz(pad.axes[0] || 0);
    const my = -dz(pad.axes[1] || 0);
    const rx = dz(pad.axes[2] || 0);
    const ry = dz(pad.axes[3] || 0);
    this.lookDX += rx * 520 * dt;
    this.lookDY += ry * 380 * dt;
    const pressed = (i) => Boolean(pad.buttons[i]?.pressed || (pad.buttons[i]?.value ?? 0) > 0.35);
    const edge = (i) => pressed(i) && !this.prevPadButtons[i];
    if (edge(0)) this.queued.jump = true;         // A
    if (edge(1)) this.queued.slide = true;        // B
    if (edge(2)) this.queued.reload = true;       // X
    if (edge(3)) this.queued.quickSwap = true;    // Y
    if (edge(4)) this.queued.grenade = true;      // LB
    if (edge(5)) this.queued.melee = true;        // RB
    if (edge(9)) this.queued.pause = true;        // Start
    if (edge(11)) this.queued.overdrive = true;   // R3
    const out = {
      mx, my,
      fire: pressed(7),                           // RT
      ads: pressed(6),                            // LT
      sprint: pressed(10),                        // L3
      crouch: pressed(1),                         // B hold
    };
    this.prevPadButtons = pad.buttons.map((_, i) => pressed(i));
    return out;
  }

  sample(dt) {
    const gp = this._pollGamepad(dt);
    let mx = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0) + this.touchMove.x + gp.mx;
    let my = (this.keys.has("KeyW") ? 1 : 0) - (this.keys.has("KeyS") ? 1 : 0) + this.touchMove.y + gp.my;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    const snap = {
      mx,
      my,
      lookDX: this.lookDX,
      lookDY: this.lookDY,
      fire: this.mouseDown[0] || this.touchButtons.fire || gp.fire,
      ads: this.mouseDown[2] || this.touchButtons.ads || gp.ads,
      sprint: this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touchButtons.sprint || gp.sprint,
      crouch: this.keys.has("KeyC") || this.touchButtons.crouch || gp.crouch,
      ...this.queued,
    };
    this.lookDX = 0;
    this.lookDY = 0;
    this.queued = {
      jump: false, slide: false, quickSwap: false, weaponSlot: -1,
      reload: false, grenade: false, melee: false, overdrive: false, pause: false,
    };
    return snap;
  }
}
