// Life, mana, spells, numbers, cards, title and end. Plain DOM over the picture; every key shown is the one of the device in hand.
import { NAMES } from "./hand.js";
import { areaAt, AREAS, GIFTS, GREAT, HERO, SHARDS, SPELL_TEXT, SPELLS, STORY } from "./rules.js";

const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; };
const ICON = {
  fire: '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-6 1-10z"/>', frost: '<path d="M11 2h2v5l3-2 1 2-4 3v1l1 .5 4-2 .3-4.500 2 0-.2 3.500 3 1.500-1 2-3-1.500-3.500 1.500 3.500 2 3-1.500 1 1.800-3 1.700.2 3.500h-2l-.3-4.500-4-2-1 .5v1l4 3-1 2-3-2v5h-2v-5l-3 2-1-2 4-3v-1l-1-.5-4 2-.3 4.500h-2l.2-3.500-3-1.700 1-1.800 3 1.500 3.500-2-3.500-1.500-3 1.500-1-2 3-1.500L2 5.500h2l.3 4.500 4 2 1-.5v-1L5.300 7.500l1-2 3 2z" transform="scale(.92) translate(1 1)"/>',
  venom: '<path d="M3 21 15 9l-2-2 8-4-4 8-2-2L5 23z"/><circle cx="6" cy="9" r="2"/><circle cx="17" cy="18" r="2.500"/>', whirl: '<path d="M12 3a9 9 0 1 1-8.500 6l2.800 1A6 6 0 1 0 12 6v3L6.500 4.500 12 0z"/>', flask: '<path d="M9 2h6v2h-1v4l5 9a3 3 0 0 1-3 5H8a3 3 0 0 1-3-5l5-9V4H9zm-.5 13h7L13 10h-2z"/>',
};
Object.assign(ICON, {
  chain: '<path d="M13 1 4 13h6l-2 10L20 9h-7z"/>', spikes: '<path d="M2 22 6 9l3 13zM8 22l4-20 4 20zM15 22l4-11 3 11z"/>', blades: '<path d="M11 2h2v13h3v2h-3v5h-2v-5H8v-2h3zM4 5h1.500v9H7v1.500H5.500V19H4v-3.500H2.500V14H4zM18.500 5H20v9h1.500v1.500H20V19h-1.500v-3.500H17V14h1.500z"/>',
  hole: '<circle cx="12" cy="12" r="4"/><path d="M12 3a9 9 0 0 1 9 9h-2a7 7 0 0 0-7-7zM12 21a9 9 0 0 1-9-9h2a7 7 0 0 0 7 7zM1 12C1 9 6 7 12 7v1.500C7 8.500 3 10 3 12zM23 12c0 3-5 5-11 5v-1.500c5 0 9-1.500 9-3.500z"/>',
  phoenix: '<path d="M12 7c1-2 2-3 4-3l-1 2c3 0 6-1 8-4 0 6-3 10-8 11l1 3-2-1-2 8-2-8-2 1 1-3C4 12 1 8 1 2c2 3 5 4 8 4L8 4c2 0 3 1 4 3z"/>', star: '<path d="m2 2 9 6 1-2 2 4 5-1-3 4 4 3-5 .5-.500 5-3-4-4 3 1-5-5-1 4-2.500z"/>',
  still: '<path d="M5 2h14v2l-1 1c0 4-3 5-4 7 1 2 4 3 4 7l1 1v2H5v-2l1-1c0-4 3-5 4-7-1-2-4-3-4-7L5 4zm3 3c0 2 2 4 4 5 2-1 4-3 4-5z"/>', great: '<path d="M12 1a2 2 0 0 1 2 2c4 1 5 5 5 10l2 4H3l2-4c0-5 1-9 5-10a2 2 0 0 1 2-2zM9 19h6a3 3 0 0 1-6 0z"/>',
});
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

export class Hud {
  constructor(root, hand) {
    this.hand = hand;
    this.root = root;
    root.innerHTML = `<header><b class="where"></b><span class="dots"></span><span class="shards"></span><span class="left"></span></header>
      <div class="boss" hidden><b></b><div class="bar"><i class="slow"></i><i></i></div></div>
      <div class="combo"></div><div class="say"></div>
      <footer><div class="vital"><div class="bar life"><i class="slow"></i><i></i><em></em></div><div class="bar mana"><i></i></div></div>
      <div class="spells">${[1, 2, 3, 4].map((i) => `<div class="slot s${i}"><span></span><u></u><kbd></kbd><small></small></div>`).join("")}<div class="slot great">${svg("great")}<u></u><kbd></kbd><small>${GREAT.name}</small></div><div class="slot flask">${svg("flask")}<b></b><kbd></kbd><small>药</small></div></div></footer>
      <div class="floor"></div><div class="panel" hidden></div>`;
    this.q = (s) => root.querySelector(s);
    this.floor = this.q(".floor");
    this.bars = new Map();
    this.last = {};
  }
  key(a) { return NAMES[this.hand.device][a]; }
  set(name, value, put) { if (this.last[name] !== value) { this.last[name] = value; put(value); } }
  area(area, i) { this.q(".where").textContent = area.name; this.place = i; this.shards(AREAS.slice(0, i).map((a) => a.shard)); }
  /** Seven pieces of the bell; those found are lit in the colour of their magic. */
  shards(found) { this.q(".shards").innerHTML = Object.keys(SHARDS).map((k) => `<i class="${found.includes(k) ? k : ""}"></i>`).join(""); }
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
    sim.slots.forEach((k, i) => {
      const s = `s${i + 1}`;
      this.set(s, k, () => { const e = this.q(`.slot.${s}`); e.className = `slot ${s} ${k ?? ""}`; e.querySelector("span").innerHTML = k ? svg(k) : ""; e.querySelector("small").textContent = k ? SPELLS[k].name : ""; this.last[`c${s}`] = undefined; });
      if (!k) return;
      this.set(`w${s}`, Math.ceil(((p.waits[k] ?? 0) / SPELLS[k].wait) * 20) / 20, (v) => (this.q(`.${s} u`).style.transform = `scaleY(${v})`));
      this.set(`c${s}`, p.mana >= sim.costOf(k), (v) => this.q(`.slot.${s}`).classList.toggle("dry", !v));
    });
    this.set("charge", Math.floor(sim.charge), (v) => { this.q(".great u").style.transform = `scaleY(${1 - v / GREAT.full})`; this.q(".slot.great").classList.toggle("full", v >= GREAT.full); });
    this.set("flasks", sim.flasks, (v) => (this.q(".slot.flask b").textContent = v));
    this.set("device", this.hand.device, () => { for (const k of ["s1", "s2", "s3", "s4", "great", "flask"]) this.q(`.slot.${k} kbd`).textContent = this.key(k); });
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
    return `<ul class="help"><li>${move}移动</li><li>${k("attack")}挥剑，连按三段</li><li>${k("heavy")}重劈</li><li>${k("dodge")}翻滚，能穿过攻击</li><li>${k("s1")}${k("s2")}${k("s3")}${k("s4")}四个魔法</li><li>${k("great")}钟鸣，攒满才能用</li><li>${k("book")}魔法书，换魔法</li><li>${k("flask")}喝药</li></ul><p class="tip">挥剑砍中敌人会恢复法力。对准飞来的蓝色魂火挥剑，能把它打回去。先冻住再打雷，先中毒再点火，会有意外的效果。</p>`;
  }
  title(ready) {
    return new Promise((done) => {
      const draw = () => this.open(`<h1>${STORY.title}</h1><p class="lead">${STORY.lead}</p>${this.help()}<p class="go">${ready() ? `按 <kbd>${this.key("ok")}</kbd> 开始` : "正在准备……"}</p>`, "title");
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
  /** A piece of the bell, and the magic asleep in it. */
  shard(spell) {
    return new Promise((done) => {
      const n = Object.keys(SHARDS).indexOf(spell) + 1;
      this.shards(Object.keys(SHARDS).slice(0, n));
      this.open(`<div class="piece ${spell}"><i></i>${svg(spell)}</div><h2>第${"一二三四五六七"[n - 1]}片碎钟</h2><p class="lead">${SHARDS[spell]}</p><p class="what"><b>${SPELLS[spell].name}</b>${SPELL_TEXT[spell]}</p><p class="go">按 <kbd>${this.key("ok")}</kbd> 收下，放进魔法书</p>`, "shard");
      const from = performance.now();
      this.act = (i) => { if (i.ok && performance.now() - from > 700) { this.close(); done(); } };
    });
  }
  /** The book: four places above, every known spell below. -> the places */
  book(known, slots, fresh = null) {
    return new Promise((done) => {
      const now = [...slots]; let at = 0, on = Math.max(0, known.indexOf(fresh ?? slots[0]));
      const draw = () => {
        const p = this.open(`<h2>魔法书</h2><div class="places">${now.map((k, i) => `<button data-s="${i}" class="${k ?? ""} ${i === at ? "on" : ""}">${k ? svg(k) : ""}<kbd>${this.key(`s${i + 1}`)}</kbd></button>`).join("")}</div>
          <div class="known">${known.map((k, i) => `<button data-k="${i}" class="${k} ${i === on ? "on" : ""} ${now.includes(k) ? "used" : ""}">${svg(k)}<small>${SPELLS[k].name}</small></button>`).join("")}</div>
          <p class="what"><b>${SPELLS[known[on]].name}</b>${SPELL_TEXT[known[on]]}。耗 ${SPELLS[known[on]].cost} 法力，隔 ${SPELLS[known[on]].wait} 秒</p>
          <p class="go"><kbd>${this.hand.device === "pad" ? "左摇杆" : "方向键"}</kbd> 选魔法　<kbd>${this.key("s1")}</kbd><kbd>${this.key("s2")}</kbd><kbd>${this.key("s3")}</kbd><kbd>${this.key("s4")}</kbd> 放进这个键　<kbd>${this.key("ok")}</kbd> 好了</p>`, "bookpage");
        for (const b of p.querySelectorAll("[data-k]")) b.addEventListener("click", () => { on = +b.dataset.k; put(at); });
        for (const b of p.querySelectorAll("[data-s]")) b.addEventListener("click", () => { at = +b.dataset.s; draw(); });
      };
      const put = (i) => { const k = known[on], was = now.indexOf(k); if (was >= 0) now[was] = now[i]; now[i] = k; at = i; draw(); };
      draw();
      const from = performance.now(), row = 6;
      this.act = (i) => {
        const go = (i.right ? 1 : 0) - (i.left ? 1 : 0) + ((i.down ? row : 0) - (i.up ? row : 0));
        if (go) { on = Math.min(known.length - 1, Math.max(0, on + go)); draw(); }
        for (let q = 0; q < 4; q++) if (i[`s${q + 1}`]) put(q);
        if ((i.ok || i.menu || i.book) && performance.now() - from > 350) { this.close(); done(now); }
      };
    });
  }
  pause() { return new Promise((done) => { this.open(`<h2>暂停</h2>${this.help()}<p class="go">按 <kbd>${this.key("menu")}</kbd> 继续</p>`, "title"); this.act = (i) => { if (i.menu || i.ok) { this.close(); done(); } }; }); }
  end(win, sim) {
    const t = Math.round(sim.before + sim.time), time = `${Math.floor(t / 60)} 分 ${String(t % 60).padStart(2, "0")} 秒`;
    return new Promise((done) => {
      this.open(`<h1>${win ? STORY.title : "倒在石板上"}</h1><p class="lead">${win ? STORY.end : areaAt(this.place).name}</p><dl><div><dt>用时</dt><dd>${time}</dd></div><div><dt>击败</dt><dd>${sim.killed}</dd></div><div><dt>受伤</dt><dd>${sim.stats.hurt} 次</dd></div></dl><p class="go">按 <kbd>${this.key("ok")}</kbd> ${win ? "从头再来" : "重打这一关"}</p>`, win ? "won" : "lost");
      const from = performance.now();
      this.act = (i) => { if (i.ok && performance.now() - from > 700) { this.close(); done(); } };
    });
  }
}
