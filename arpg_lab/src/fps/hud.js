// Tactical English HUD, Style Rank & HUD Spark Particles, Sharp Blood-Red Edge Vignette,
// Directional Damage Arcs, Between-Wave Stackable Augment Picker, Title/Pause/GameOver Overlays.

export const AUGMENTS = [
  { id: "dmg",    name: "Tungsten Rounds",   desc: "+18% weapon & explosive damage (stacks).",     apply: (a) => { a.dmgMult *= 1.18; } },
  { id: "rof",    name: "Hair Trigger",      desc: "+20% fire rate across all weapons (stacks).",  apply: (a) => { a.rofMult *= 1.20; } },
  { id: "armor",  name: "Reactive Plating",  desc: "+35 max armor and +20/s recharge rate.",       apply: (a) => { a.armorBonus += 35; a.armorRegenBonus += 20; } },
  { id: "mag",    name: "Extended Drums",    desc: "+25% magazine capacity and +15% blast radius.",apply: (a) => { a.magMult *= 1.25; a.splashMult *= 1.15; } },
  { id: "speed",  name: "Servo Greaves",     desc: "+14% sprint & slide speed, +10% jump height.", apply: (a) => { a.speedMult *= 1.14; } },
  { id: "siphon", name: "Combat Siphon",     desc: "Kills instantly restore +16 HP and +22 Armor.",apply: (a) => { a.siphonHp += 16; a.siphonArmor += 22; } },
];

const RANKS = [
  [0, "D", "DISPATCH"],
  [80, "C", "CLEAN"],
  [180, "B", "BRUTAL"],
  [310, "A", "APEX"],
  [460, "S", "SAVAGE"],
  [650, "SS", "STORM"],
  [880, "SSS", "IRON RIFT"],
];

export class FpsHud {
  constructor(root, game, audio) {
    this.root = root;
    this.game = game;
    this.audio = audio;
    this.el = document.createElement("div");
    this.el.className = "ir-root";
    this.el.innerHTML = `
      <div class="ir-vignette" data-vig></div>
      <div class="ir-armor-flash" data-aflash></div>
      <div class="ir-overdrive-rim" data-orim></div>
      <canvas class="ir-particles" data-pcanvas></canvas>
      <div class="ir-crosshair" data-xhair><span class="t"></span><span class="b"></span><span class="l"></span><span class="r"></span></div>
      <div class="ir-hitmark" data-hitmark>
        <svg viewBox="0 0 24 24"><path d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"/></svg>
      </div>
      <div class="ir-dmg-arcs" data-arcs></div>

      <div class="ir-top">
        <div class="ir-pill">
          <span>MODE <strong data-mode>SURVIVAL</strong></span>
          <span>WAVE <strong data-wave>1 / 8</strong></span>
          <span>HOSTILES <strong data-left>0</strong></span>
          <span>SCORE <strong data-score>0</strong></span>
        </div>
        <div class="ir-pill">
          <span>KILLS <strong data-kills>0</strong></span>
          <span>AUGMENTS <strong data-augs>0</strong></span>
        </div>
      </div>

      <div class="ir-bossbar" data-bossbar>
        <div class="row"><span data-bname>IRON WARDEN — PHASE 1</span><span data-bhp>100%</span></div>
        <div class="track"><div class="fill" data-bfill></div></div>
      </div>

      <div class="ir-killfeed" data-kfeed></div>

      <div class="ir-style">
        <div class="ir-rank" data-rank>D</div>
        <div class="ir-style-label" data-rlabel>DISPATCH</div>
        <div class="ir-style-feed" data-sfeed></div>
      </div>

      <div class="ir-bottom">
        <div class="ir-vitals">
          <div class="ir-bar-row">
            <div class="ir-bar-hdr"><span>HEALTH</span><span data-hp>100</span></div>
            <div class="ir-bar-track"><div class="ir-bar-fill hp" data-hpfill style="width:100%"></div></div>
          </div>
          <div class="ir-bar-row">
            <div class="ir-bar-hdr"><span>ARMOR <em class="ir-status-tag" data-astat></em></span><span data-armor>150</span></div>
            <div class="ir-bar-track"><div class="ir-bar-fill armor" data-armorfill style="width:100%"></div></div>
          </div>
          <div class="ir-bar-row">
            <div class="ir-bar-hdr"><span>OVERDRIVE [X]</span><span data-over>0%</span></div>
            <div class="ir-bar-track"><div class="ir-bar-fill over" data-overfill style="width:0%"></div></div>
          </div>
        </div>
        <div class="ir-weapons">
          <div class="ir-ammo-big"><b data-ammo>32</b> <span data-res>/ 192</span></div>
          <div style="font-size:12px;color:#b6c2ce;margin-top:3px;">GRENADES [G]: <b data-gren>3</b> &nbsp;|&nbsp; MELEE [V] &nbsp;|&nbsp; QUICK SWAP [Q]</div>
          <div class="ir-wslots">
            <div class="ir-wslot active" data-ws="0">1 RIFLE (RED DOT)</div>
            <div class="ir-wslot" data-ws="1">2 SHOTGUN</div>
            <div class="ir-wslot" data-ws="2">3 ROCKET</div>
          </div>
        </div>
      </div>

      <div class="ir-overlay title-bg" data-title>
        <h1 class="ir-title">${game.title || "IRON RIFT"}</h1>
        <p class="ir-sub">Sunset Container Terminal Tactical FPS — Fight masked mercenaries, white humanoid androids, turret robot hounds and the 3-phase Iron Warden exoskeleton.</p>
        <div class="ir-btn-row">
          <button class="ir-btn" data-start="survival">PLAY SURVIVAL (8 WAVES + BOSS)</button>
          <button class="ir-btn sec" data-start="ffa">OFFLINE 6-BOT FREE-FOR-ALL</button>
        </div>
        <div class="ir-controls-hint">
          <b>WASD</b> Move &nbsp;·&nbsp; <b>Shift</b> Sprint &nbsp;·&nbsp; <b>Space</b> Jump &nbsp;·&nbsp; <b>Shift+C / Ctrl</b> Slide &nbsp;·&nbsp; <b>Hold C</b> Crouch Cover &nbsp;·&nbsp; <b>RMB</b> True Optic ADS &nbsp;·&nbsp; <b>Q</b> Quick-Swap &nbsp;·&nbsp; <b>G</b> Grenade &nbsp;·&nbsp; <b>V</b> Melee &nbsp;·&nbsp; <b>X</b> Overdrive &nbsp;·&nbsp; <b>Esc</b> Pause &nbsp;·&nbsp; Full Gamepad &amp; Landscape Touch Supported
        </div>
      </div>

      <div class="ir-overlay" data-pause hidden>
        <h1 class="ir-title" style="font-size:42px;">PAUSED</h1>
        <p class="ir-sub">World audio &amp; music silenced. Click Resume to return to the terminal.</p>
        <div class="ir-btn-row">
          <button class="ir-btn" data-resume>RESUME</button>
          <button class="ir-btn sec" data-restart>RESTART</button>
          <button class="ir-btn sec" data-menu>MAIN MENU</button>
        </div>
      </div>

      <div class="ir-overlay" data-augment hidden>
        <h1 class="ir-title" style="font-size:36px;">WAVE CLEARED — CHOOSE AUGMENT</h1>
        <p class="ir-sub">All tactical augments stack across waves.</p>
        <div class="ir-cards" data-augcards></div>
      </div>

      <div class="ir-overlay" data-end hidden>
        <h1 class="ir-title" data-endtitle>MISSION FAILED</h1>
        <p class="ir-sub" data-endsub></p>
        <div class="ir-btn-row">
          <button class="ir-btn" data-restart>PLAY AGAIN</button>
          <button class="ir-btn sec" data-menu>MAIN MENU</button>
        </div>
      </div>
    `;
    root.appendChild(this.el);

    if (game.ui?.loadingBg) {
      this.q("[data-title]").style.backgroundImage = `url(${game.ui.loadingBg})`;
    }
    if (game.ui?.favicon) {
      let link = document.querySelector("link[rel='icon']");
      if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
      link.href = game.ui.favicon;
    }

    this.pCanvas = this.q("[data-pcanvas]");
    this.pCtx = this.pCanvas.getContext("2d");
    this.particles = [];
    this.dmgArcs = [];
    this.styleLines = [];
    this.hitmarkTimer = 0;
    this.aFlashTimer = 0;
    this._resize();
    addEventListener("resize", () => this._resize());
  }

  q(sel) { return this.el.querySelector(sel); }

  _resize() {
    this.pCanvas.width = innerWidth;
    this.pCanvas.height = innerHeight;
  }

  burstHudParticles(count = 14, color = "#ffb84d") {
    const cx = innerWidth * 0.5, cy = innerHeight * 0.5;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 220;
      this.particles.push({ x: cx, y: cy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, life: 0.45, age: 0, color });
    }
  }

  flashHit(isCrit, isHead = false) {
    this.hitmarkTimer = isHead ? 0.22 : 0.14;
    const hm = this.q("[data-hitmark]");
    hm.classList.add("show");
    hm.classList.toggle("crit", !!isCrit);
    hm.classList.toggle("head", !!isHead);
    this.burstHudParticles(isHead ? 18 : isCrit ? 12 : 5, isHead ? "#ffd84a" : isCrit ? "#ff9f2e" : "#ffffff");
  }

  flashArmor(broken) {
    this.aFlashTimer = 0.35;
    const f = this.q("[data-aflash]");
    f.style.boxShadow = broken
      ? "inset 0 0 95px rgba(255, 72, 48, 0.85)"
      : "inset 0 0 75px rgba(74, 180, 255, 0.7)";
    f.style.opacity = "1";
  }

  addDamageArc(angleRad) {
    this.dmgArcs.push({ angle: angleRad, life: 0.75, age: 0 });
  }

  addStyleCallout(text) {
    this.styleLines.unshift({ text, age: 0 });
    if (this.styleLines.length > 4) this.styleLines.pop();
  }

  addKillfeed(text) {
    const box = this.q("[data-kfeed]");
    const div = document.createElement("div");
    div.className = "line";
    div.textContent = text;
    box.prepend(div);
    while (box.children.length > 5) box.lastChild.remove();
    setTimeout(() => div.remove(), 5500);
  }

  showAugmentPicker(onPick) {
    const overlay = this.q("[data-augment]");
    const cards = this.q("[data-augcards]");
    cards.innerHTML = "";
    const pool = [...AUGMENTS].sort(() => Math.random() - 0.5).slice(0, 3);
    for (const aug of pool) {
      const card = document.createElement("div");
      card.className = "ir-card";
      card.innerHTML = `<h3>${aug.name}</h3><p>${aug.desc}</p>`;
      card.onclick = () => {
        this.audio.playUi("click", 0.7);
        overlay.hidden = true;
        onPick(aug);
      };
      cards.appendChild(card);
    }
    overlay.hidden = false;
  }

  showEnd(won, summary) {
    this.q("[data-endtitle]").textContent = won ? "TERMINAL SECURED" : "OPERATOR DOWN";
    this.q("[data-endsub]").textContent = summary;
    this.q("[data-end]").hidden = false;
  }

  update(dt, state) {
    // Low-health sharp blood-red edge vignette (ZERO blur!)
    const hpRatio = state.hp / Math.max(1, state.hpMax);
    const vig = hpRatio < 0.5 ? (1 - hpRatio / 0.5) * 0.92 : 0;
    this.q("[data-vig]").style.opacity = String(Math.max(vig, state.hurtFlash * 0.65));

    // Armor flash decay & Overdrive rim
    if (this.aFlashTimer > 0) {
      this.aFlashTimer -= dt;
      if (this.aFlashTimer <= 0) this.q("[data-aflash]").style.opacity = "0";
    }
    this.q("[data-orim]").style.opacity = state.overdriveTimer > 0 ? "1" : "0";

    // Crosshair hides when aiming through real 3D rifle optic or shotgun iron sights!
    this.q("[data-xhair]").style.opacity = state.adsBlend > 0.55 ? "0" : "1";

    if (this.hitmarkTimer > 0) {
      this.hitmarkTimer -= dt;
      if (this.hitmarkTimer <= 0) this.q("[data-hitmark]").classList.remove("show");
    }

    // Vitals & bars
    this.q("[data-hp]").textContent = Math.ceil(state.hp);
    this.q("[data-hpfill]").style.width = `${Math.max(0, Math.min(100, hpRatio * 100))}%`;
    this.q("[data-armor]").textContent = Math.ceil(state.armor);
    this.q("[data-armorfill]").style.width = `${Math.max(0, Math.min(100, (state.armor / state.armorMax) * 100))}%`;
    const astat = this.q("[data-astat]");
    if (state.armor <= 0) { astat.textContent = "BROKEN"; astat.className = "ir-status-tag warn"; }
    else if (state.armorRecharging) { astat.textContent = "RECHARGING +55/s"; astat.className = "ir-status-tag"; }
    else { astat.textContent = ""; }

    const overPct = state.overdriveTimer > 0 ? (state.overdriveTimer / 8) * 100 : state.overdriveCharge;
    this.q("[data-over]").textContent = state.overdriveTimer > 0 ? `${state.overdriveTimer.toFixed(1)}s ACTIVE` : `${Math.floor(overPct)}%`;
    this.q("[data-overfill]").style.width = `${Math.min(100, overPct)}%`;

    // Top bar & weapons
    this.q("[data-mode]").textContent = state.mode === "ffa" ? "6-BOT FFA" : "SURVIVAL";
    this.q("[data-wave]").textContent = state.mode === "ffa" ? `${state.kills} / 20` : `${state.wave} / ${state.totalWaves}`;
    this.q("[data-left]").textContent = state.hostiles;
    this.q("[data-score]").textContent = state.score;
    this.q("[data-kills]").textContent = state.kills;
    this.q("[data-augs]").textContent = state.augmentCount;

    this.q("[data-ammo]").textContent = state.overdriveTimer > 0 ? "∞" : state.ammo;
    this.q("[data-res]").textContent = `/ ${state.reserve}`;
    this.q("[data-gren]").textContent = state.grenades;
    this.el.querySelectorAll("[data-ws]").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.ws) === state.slot);
    });

    // Boss bar
    const bb = this.q("[data-bossbar]");
    if (state.boss) {
      bb.classList.add("show");
      this.q("[data-bname]").textContent = `IRON WARDEN EXOSKELETON — PHASE ${state.boss.phase} / 3`;
      const pct = Math.max(0, (state.boss.hp / state.boss.maxHp) * 100);
      this.q("[data-bhp]").textContent = `${Math.ceil(pct)}%`;
      this.q("[data-bfill]").style.width = `${pct}%`;
    } else {
      bb.classList.remove("show");
    }

    // Style rank
    let rk = RANKS[0];
    for (const r of RANKS) if (state.stylePoints >= r[0]) rk = r;
    this.q("[data-rank]").textContent = rk[1];
    this.q("[data-rlabel]").textContent = rk[2];
    const sfeed = this.q("[data-sfeed]");
    sfeed.innerHTML = "";
    for (let i = this.styleLines.length - 1; i >= 0; i--) {
      this.styleLines[i].age += dt;
      if (this.styleLines[i].age > 2.4) this.styleLines.splice(i, 1);
    }
    for (const l of this.styleLines) {
      const d = document.createElement("div");
      d.textContent = l.text;
      sfeed.appendChild(d);
    }

    // Directional damage arcs
    const arcBox = this.q("[data-arcs]");
    arcBox.innerHTML = "";
    for (let i = this.dmgArcs.length - 1; i >= 0; i--) {
      const a = this.dmgArcs[i];
      a.age += dt;
      if (a.age >= a.life) { this.dmgArcs.splice(i, 1); continue; }
      const d = document.createElement("div");
      d.className = "ir-dmg-arc";
      d.style.opacity = String(1 - a.age / a.life);
      d.style.transform = `rotate(${(a.angle * 180) / Math.PI}deg)`;
      arcBox.appendChild(d);
    }

    // Lively HUD spark particles
    const ctx = this.pCtx;
    ctx.clearRect(0, 0, this.pCanvas.width, this.pCanvas.height);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      ctx.globalAlpha = 1 - p.age / p.life;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }
}
