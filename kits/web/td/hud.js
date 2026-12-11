// Everything that is text or buttons. Plain DOM over the canvas.
import { levelOf, REFUND, EARLY_PAY } from "./sim.js";

const AIM = { first: "最前", strong: "最强", near: "最近" };
const WHY = { money: "钱不够", road: "不能建在路上", blocked: "这里不能建", taken: "已经有了", outside: "超出战区", cooldown: "还在冷却" };
const KIND = { ground: "对地", air: "对空" };

const ICON = {
  mg: '<path d="M4 15h11v4H4zM15 16h11v2H15zM8 19l-3 7M11 19l3 7" />',
  gun: '<path d="M6 22h12M4 24a4 4 0 108 0 4 4 0 10-8 0M9 18l16-9 2 3-15 9z" />',
  at: '<path d="M5 12h16l6 3-6 3H5zM5 20h16l6 3-6 3H5zM10 4l3 5" />',
  aa: '<path d="M8 25h14M15 25v-6M11 19h8M13 17L22 4M17 17L26 6M7 8a6 6 0 010 8" />',
  strike: '<path d="M16 3l2 9 10 6v3l-10-3-1 6 3 3v2l-4-1-4 1v-2l3-3-1-6-10 3v-3l10-6z" />',
};
const icon = (name) => `<svg viewBox="0 0 32 32" aria-hidden="true">${ICON[name] ?? ICON.mg}</svg>`;

export class Hud {
  constructor(root, game, act) {
    this.root = root;
    this.game = game;
    document.title = game.title;
    const cards = Object.entries(game.towers).map(([k, t], i) => `<button class="card" data-build="${k}"><kbd>${i + 1}</kbd>${icon(t.model)}<span class="name"></span><span class="cost">$${t.cost}</span></button>`);
    root.innerHTML = `
      <div class="top">
        <div class="stat lives" title="指挥部耐久"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l9 4v6c0 5-4 9-9 10-5-1-9-5-9-10V6z"/></svg><b data-lives></b></div>
        <div class="stat money"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M15 8h-4a2 2 0 000 4h2a2 2 0 010 4H8M12 6v12"/></svg><b data-money></b></div>
        <div class="stat wave"><small>波次</small><b data-wave></b></div>
        <div class="grow"></div>
        <button class="tool" data-do="pause" title="暂停 P">❚❚</button><button class="tool" data-do="speed" title="倍速 F">1×</button>
      </div>
      <div class="next"><div class="coming" data-coming></div><button data-do="wave"><span data-go></span><kbd>空格</kbd></button></div>
      <div class="bar">${cards.join("")}${game.strike ? `<button class="card strike" data-do="strike"><kbd>Q</kbd>${icon("strike")}<span class="name"></span><span class="cost" data-cool></span></button>` : ""}</div>
      <div class="tip" hidden></div><div class="panel" hidden></div><div class="toast" role="status"></div>
      <div class="banner"></div><div class="screen"><h1></h1><p class="text"></p><p class="go"></p></div>`;
    this.q = (s) => root.querySelector(s);
    for (const c of root.querySelectorAll("[data-build]")) {
      const t = game.towers[c.dataset.build];
      c.querySelector(".name").textContent = t.name;
      c.addEventListener("pointerenter", () => this.tip(t));
      c.addEventListener("pointerleave", () => this.tip(null));
    }
    if (game.strike) this.q(".strike .name").textContent = game.strike.name;
    this.screen = this.q(".screen");
    root.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      b.blur(); // or the space bar would press it again
      if (b.dataset.build) act.build(b.dataset.build);
      else act[b.dataset.do]?.();
    });
    this.was = {};
  }
  set(sel, text) {
    if (this.was[sel] === text) return;
    this.was[sel] = text;
    this.q(sel).textContent = text;
  }
  tip(t) {
    const el = this.q(".tip");
    el.hidden = !t;
    if (!t) return;
    const s = levelOf(t, 0);
    el.innerHTML = `<b></b><p></p><dl>${this.rows(s).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
    el.querySelector("b").textContent = t.name;
    el.querySelector("p").textContent = t.about ?? "";
  }
  rows(s, next) {
    const arrow = (k) => (next && next[k] !== s[k] ? `${s[k]} → <i>${next[k]}</i>` : `${s[k]}`);
    return [
      ["目标", s.targets.map((k) => KIND[k]).join("、")], ["伤害", arrow("damage")], ["射速", `${arrow("rate")}/秒`], ["射程", `${arrow("range")} 米`],
      ...(s.splash ? [["爆炸", `${arrow("splash")} 米`]] : []), ...(s.pierce || next?.pierce ? [["穿甲", arrow("pierce")]] : []),
    ];
  }
  panel(t, money) {
    const el = this.q(".panel");
    el.hidden = !t;
    const up = t?.def.upgrades?.[t.level];
    const key = t ? `${t.id} ${t.level} ${t.aim} ${t.kills} ${up && money >= up.cost}` : "";
    if (key === this.panelKey) return;
    this.panelKey = key;
    if (!t) return;
    const s = levelOf(t.def, t.level);
    el.innerHTML = `<header><b></b><button data-do="close" title="关闭">✕</button></header><small>${"★".repeat(t.level + 1)}　击毁 ${t.kills}</small>
      <dl>${this.rows(s, up && levelOf(t.def, t.level + 1)).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <button class="up" data-do="upgrade" ${!up || money < up.cost ? "disabled" : ""}></button>
      <div class="two"><button data-do="aim">优先：${AIM[t.aim]}</button><button data-do="sell">出售 $${Math.round(t.spent * REFUND)}</button></div>`;
    el.querySelector("b").textContent = t.level ? t.def.upgrades[t.level - 1].name : t.def.name;
    el.querySelector(".up").textContent = up ? `升级：${up.name}　$${up.cost}` : "已是最高级";
  }
  coming(sim) {
    const w = sim.game.waves[sim.wave + (sim.wave < 0 || sim.rest !== null ? 1 : 0)];
    if (!w) return "";
    const sum = {};
    for (const g of w.groups) sum[g.enemy] = (sum[g.enemy] ?? 0) + g.count;
    return Object.entries(sum).map(([k, n]) => `${sim.game.enemies[k].name} ${n}`).join("　");
  }
  update(sim, ui) {
    this.set("[data-lives]", String(sim.lives));
    this.set("[data-money]", String(sim.money));
    this.set("[data-wave]", `${Math.max(1, sim.wave + 1)} / ${sim.game.waves.length}`);
    const waiting = sim.wave < 0 || sim.rest !== null;
    this.set("[data-coming]", `${waiting ? "下一波" : "本波"}：${this.coming(sim)}`);
    this.set("[data-go]", sim.wave < 0 ? "开始进攻" : `提前开始 +$${Math.floor((sim.rest ?? 0) * EARLY_PAY)}（${Math.ceil(sim.rest ?? 0)}）`);
    this.q("[data-do=wave]").hidden = !sim.canCall;
    for (const c of this.root.querySelectorAll("[data-build]")) {
      c.classList.toggle("poor", sim.money < sim.game.towers[c.dataset.build].cost);
      c.classList.toggle("on", ui.placing === c.dataset.build);
    }
    if (sim.game.strike) {
      const card = this.q(".strike");
      card.classList.toggle("poor", sim.strikeReady > 0);
      card.classList.toggle("on", !!ui.striking);
      this.set("[data-cool]", sim.strikeReady > 0 ? `${Math.ceil(sim.strikeReady)} 秒` : "就绪");
    }
    this.set('[data-do="pause"]', ui.paused ? "▶" : "❚❚");
    this.set('[data-do="speed"]', `${ui.speed}×`);
    this.panel(ui.selected, sim.money);
  }
  toast(why) {
    const el = this.q(".toast");
    el.textContent = WHY[why] ?? why;
    el.classList.add("on");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove("on"), 1300);
  }
  banner(text) {
    const b = this.q(".banner");
    b.textContent = text;
    b.classList.add("on");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => b.classList.remove("on"), 1700);
  }
  float(at, text) {
    const n = document.createElement("div");
    n.className = "coin";
    n.textContent = text;
    n.style.left = `${at.x}px`;
    n.style.top = `${at.y}px`;
    this.root.append(n);
    setTimeout(() => n.remove(), 900);
  }
  hurt() {
    this.q(".lives").animate([{ background: "#c4301d" }, { background: "#14181acc" }], 700);
  }
  show(title, text, go) {
    this.q("h1").textContent = title;
    this.q(".text").innerText = text;
    this.q(".go").textContent = go;
    this.screen.hidden = false;
    return new Promise((done) => {
      const end = (e) => {
        if (e.type === "keydown" && e.repeat) return;
        e.preventDefault();
        removeEventListener("keydown", end, true);
        e.stopImmediatePropagation?.();
        this.screen.removeEventListener("click", end);
        this.screen.hidden = true;
        done();
      };
      addEventListener("keydown", end, true);
      this.screen.addEventListener("click", end);
    });
  }
}
