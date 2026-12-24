// Life, mana, spells, numbers, cards, title and end. Plain DOM over the picture; every key shown is the one of the device in hand.
import { NAMES } from "./hand.js";
import { AREAS, GIFTS, HERO, SPELLS } from "./rules.js";

const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; };
const ICON = {
  fire: '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-6 1-10z"/>', frost: '<path d="M11 2h2v5l3-2 1 2-4 3v1l1 .5 4-2 .3-4.500 2 0-.2 3.500 3 1.500-1 2-3-1.500-3.500 1.500 3.500 2 3-1.500 1 1.800-3 1.700.2 3.500h-2l-.3-4.500-4-2-1 .5v1l4 3-1 2-3-2v5h-2v-5l-3 2-1-2 4-3v-1l-1-.5-4 2-.3 4.500h-2l.2-3.500-3-1.700 1-1.800 3 1.500 3.500-2-3.500-1.500-3 1.500-1-2 3-1.500L2 5.500h2l.3 4.500 4 2 1-.5v-1L5.300 7.500l1-2 3 2z" transform="scale(.92) translate(1 1)"/>',
  venom: '<path d="M3 21 15 9l-2-2 8-4-4 8-2-2L5 23z"/><circle cx="6" cy="9" r="2"/><circle cx="17" cy="18" r="2.500"/>', whirl: '<path d="M12 3a9 9 0 1 1-8.500 6l2.800 1A6 6 0 1 0 12 6v3L6.500 4.500 12 0z"/>', flask: '<path d="M9 2h6v2h-1v4l5 9a3 3 0 0 1-3 5H8a3 3 0 0 1-3-5l5-9V4H9zm-.5 13h7L13 10h-2z"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

export class Hud {
  constructor(root, hand) {
    this.hand = hand;
    this.root = root;
    root.innerHTML = `<header><b class="where"></b><span class="dots"></span><span class="left"></span></header>
      <div class="boss" hidden><b></b><div class="bar"><i class="slow"></i><i></i></div></div>
      <div class="combo"></div><div class="say"></div>
      <footer><div class="vital"><div class="bar life"><i class="slow"></i><i></i><em></em></div><div class="bar mana"><i></i></div></div>
      <div class="spells">${Object.keys(SPELLS).map((k) => `<div class="slot ${k}">${svg(k)}<u></u><kbd></kbd><small>${SPELLS[k].name}</small></div>`).join("")}<div class="slot flask">${svg("flask")}<b></b><kbd></kbd><small>药</small></div></div></footer>
      <div class="floor"></div><div class="panel" hidden></div>`;
    this.q = (s) => root.querySelector(s);
    this.floor = this.q(".floor");
    this.bars = new Map();
    this.last = {};
  }
  key(a) { return NAMES[this.hand.device][a]; }
  set(name, value, put) { if (this.last[name] !== value) { this.last[name] = value; put(value); } }
  area(area, i) { this.q(".where").textContent = area.name; this.place = i; }
  say(text, small = "", long = 2.6) {
    const s = this.q(".say");
    s.innerHTML = "";
    s.append(el(`<b>${text}</b>`));
    if (small) s.append(el(`<p>${small}</p>`));
    s.classList.remove("on"); void s.offsetWidth; s.classList.add("on");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => s.classList.remove("on"), long * 1000);
  }
  number(at, text, kind) {
    if (!at || this.floor.childElementCount > 40) return;
    const n = el(`<span class="num ${kind}">${text}</span>`);
    n.style.left = `${at.x + (Math.random() - 0.5) * 30}px`; n.style.top = `${at.y - 8 * Math.random()}px`;
    this.floor.append(n);
    n.addEventListener("animationend", () => n.remove());
  }
  hurt(k) { this.root.style.setProperty("--hurt", Math.min(1, k)); clearTimeout(this.red); this.red = setTimeout(() => this.root.style.setProperty("--hurt", 0), 60); }

  update(sim, toScreen) {
    const p = sim.player, life = p.hp / sim.most;
    this.set("life", life, () => { for (const i of this.root.querySelectorAll(".life i")) i.style.transform = `scaleX(${life})`; this.root.classList.toggle("low", life < 0.3 && life > 0); });
    this.set("hp", `${Math.ceil(p.hp)} / ${sim.most}`, (v) => (this.q(".life em").textContent = v));
    this.set("mana", Math.round(p.mana), (v) => (this.q(".mana i").style.transform = `scaleX(${v / HERO.mana})`));
    for (const k of Object.keys(SPELLS)) {
      const wait = Math.ceil(((p.waits[k] ?? 0) / SPELLS[k].wait) * 20) / 20;
      this.set(`w${k}`, wait, (v) => (this.q(`.${k} u`).style.transform = `scaleY(${v})`));
      this.set(`c${k}`, p.mana >= sim.costOf(k), (v) => this.q(`.slot.${k}`).classList.toggle("dry", !v));
    }
    this.set("flasks", sim.flasks, (v) => (this.q(".slot.flask b").textContent = v));
    this.set("device", this.hand.device, () => { for (const k of [...Object.keys(SPELLS), "flask"]) this.q(`.slot.${k} kbd`).textContent = this.key(k); });
    this.set("dots", `${sim.wave}/${sim.phase}`, () => (this.q(".dots").innerHTML = sim.area.waves.map((_, i) => `<i class="${i < sim.wave || (i === sim.wave && sim.phase !== "fight") ? "done" : i === sim.wave ? "now" : ""}"></i>`).join("")));
    this.set("left", sim.phase === "fight" ? sim.foesLeft : 0, (v) => (this.q(".left").textContent = v > 0 ? `剩余 ${v}` : ""));
    const n = sim.time < sim.combo.until && sim.combo.n > 2 ? sim.combo.n : 0;
    this.set("combo", n, (v) => { const c = this.q(".combo"); c.innerHTML = v ? `<b>${v}</b> 连击` : ""; c.classList.remove("hit"); if (v) { void c.offsetWidth; c.classList.add("hit"); } });
    const boss = sim.fighters.find((f) => f.def.boss);
    this.set("boss", !!boss && boss.hp > 0, (v) => { this.q(".boss").hidden = !v; if (v) this.q(".boss b").textContent = boss.def.boss; });
    if (boss) this.set("bosshp", boss.hp, (v) => { for (const i of this.root.querySelectorAll(".boss i")) i.style.transform = `scaleX(${v / boss.def.hp})`; });
    for (const f of sim.fighters) {
      if (f.team !== "enemy" || f.def.boss) continue;
      let b = this.bars.get(f.id);
      if (!b) { b = el('<div class="foe"><i></i></div>'); this.floor.before(b); this.bars.set(f.id, b); }
      const at = f.hp > 0 && f.hp < f.def.hp ? toScreen(f.x, f.y, f.height + 0.3) : null;
      b.style.opacity = at ? 1 : 0;
      if (at) { b.style.transform = `translate(${at.x}px,${at.y}px)`; b.firstChild.style.transform = `scaleX(${f.hp / f.def.hp})`; }
    }
    for (const [id, b] of this.bars) if (!sim.fighters.some((f) => f.id === id)) { b.remove(); this.bars.delete(id); }
  }
  clear() { for (const b of this.bars.values()) b.remove(); this.bars.clear(); this.last = {}; this.floor.innerHTML = ""; }

  // ---------------------------------------------------------- panels: one at a time; act(input) is called while one is open
  open(html, kind = "") { const p = this.q(".panel"); p.className = `panel ${kind}`; p.innerHTML = html; p.hidden = false; return p; }
  close() { this.q(".panel").hidden = true; this.act = null; }
  help() {
    const k = (a) => `<kbd>${this.key(a)}</kbd>`, move = this.hand.device === "pad" ? "<kbd>左摇杆</kbd>" : "<kbd>W A S D</kbd>";
    return `<ul class="help"><li>${move}移动</li><li>${k("attack")}挥剑，连按三段</li><li>${k("heavy")}重劈</li><li>${k("dodge")}翻滚，能穿过攻击</li><li>${k("fire")}火雨</li><li>${k("frost")}寒潮，冻慢敌人</li><li>${k("venom")}毒矛，穿透</li><li>${k("whirl")}旋风斩</li><li>${k("flask")}喝药</li></ul><p class="tip">挥剑砍中敌人会恢复法力。对准飞来的蓝色魂火挥剑，能把它打回去。</p>`;
  }
  title(ready) {
    return new Promise((done) => {
      const draw = () => this.open(`<h1>修道院之门</h1><p class="lead">三天前钟声停了。去把锤声的源头找出来。</p>${this.help()}<p class="go">${ready() ? `按 <kbd>${this.key("ok")}</kbd> 开始` : "正在准备……"}</p>`, "title");
      let shown = "";
      draw();
      this.act = (i) => { const now = `${this.hand.device}${ready()}`; if (now !== shown) { shown = now; draw(); } if (ready() && (i.ok || i.attack)) { this.close(); done(); } };
    });
  }
  choose(offers, has) {
    return new Promise((done) => {
      let at = 1;
      const p = this.open(`<h2>选一样带上</h2><div class="cards">${offers.map((g, i) => `<button data-i="${i}"><b>${GIFTS[g].name}</b><span>${GIFTS[g].text}</span><small>${has(g) ? `已有 ${has(g)}` : ""}</small></button>`).join("")}</div><p class="go"></p>`, "gift");
      const cards = [...p.querySelectorAll("button")], mark = () => cards.forEach((c, i) => c.classList.toggle("on", i === at));
      const pick = (i) => { this.close(); done(offers[i]); };
      cards.forEach((c, i) => { c.addEventListener("pointerenter", () => { at = i; mark(); }); c.addEventListener("click", () => pick(i)); });
      mark();
      const from = performance.now();
      this.act = (i) => {
        p.querySelector(".go").innerHTML = `<kbd>${this.hand.device === "pad" ? "左摇杆" : "← →"}</kbd> 选　<kbd>${this.key("ok")}</kbd> 拿走`;
        if (i.left) at = (at + offers.length - 1) % offers.length;
        if (i.right) at = (at + 1) % offers.length;
        if (i.left || i.right) mark();
        if (i.ok && performance.now() - from > 450) pick(at);          // not with the press that ended the fight
      };
    });
  }
  pause() { return new Promise((done) => { this.open(`<h2>暂停</h2>${this.help()}<p class="go">按 <kbd>${this.key("menu")}</kbd> 继续</p>`, "title"); this.act = (i) => { if (i.menu || i.ok) { this.close(); done(); } }; }); }
  end(win, sim) {
    const t = Math.round(sim.before + sim.time), time = `${Math.floor(t / 60)} 分 ${String(t % 60).padStart(2, "0")} 秒`;
    return new Promise((done) => {
      this.open(`<h1>${win ? "锤声停了" : "倒在石板上"}</h1><p class="lead">${win ? "天亮时，山下又响起了钟声。" : AREAS[this.place].name}</p><dl><div><dt>用时</dt><dd>${time}</dd></div><div><dt>击败</dt><dd>${sim.killed}</dd></div><div><dt>受伤</dt><dd>${sim.stats.hurt} 次</dd></div></dl><p class="go">按 <kbd>${this.key("ok")}</kbd> ${win ? "从头再来" : "重打这一关"}</p>`, win ? "won" : "lost");
      const from = performance.now();
      this.act = (i) => { if (i.ok && performance.now() - from > 700) { this.close(); done(); } };
    });
  }
}
