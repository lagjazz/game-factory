// Text and bars over the fight (kits/web/brawler): health with a falling damage trail, the three-bar meter, the boss
// bar, small bars over thugs, the combo counter, round and VS banners, the super's name, K.O., boon cards, the move
// list, an input display, and the title and end screens. Plain DOM.
import { gamepad, Y } from "./pad.js";
import { PICK, canArm, within } from "./arms.js";
import "./style.css";
import { A, LEFT, MENU, RIGHT, watcher } from "./pad.js";
import { METER_MAX } from "./rules.js";
import { fightsOf } from "./level.js";
import { ChapterMap } from "./map.js";
import { ARROW, easy, notation } from "./notation.js";
import { heroesOf, nextHero } from "./heroes.js";
import { throwable } from "./grapple.js";

export { easy, notation };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export class Hud {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    document.title = game.title;
    this.zh = /[\u3400-\u9fff]/.test(game.level?.name ?? ""); // a chapter named in Chinese speaks Chinese
    root.classList.toggle("bw-zh", this.zh);
    const p = game.fighters[game.player];
    root.innerHTML = `
      <div class="bw-me">
        <div class="bw-name" data-myname><b>${esc(p.name)}</b><span>${esc(p.title ?? "")}</span></div>
        <div class="bw-hp"><i class="trail" data-trail></i><i class="fill" data-hp></i></div>
        <div class="bw-stun"><i data-stun></i></div>
      </div>
      <div class="bw-meter"><div class="bars" data-meter><i></i><i></i><i></i></div><b data-stock>0</b><span>SUPER</span></div>
      <div class="bw-boss" data-boss hidden><div class="bw-name"><b data-bname></b><span data-btitle></span></div>
        <div class="bw-hp big"><i class="trail" data-btrail></i><i class="fill" data-bhp></i></div></div>
      <div class="bw-wave" data-wavebar></div>
      <div class="bw-overs" data-overs></div>
      <div class="bw-combo" data-combo><b data-hits></b><span>HITS</span><em data-cdmg></em></div>
      <div class="bw-inputs" data-inputs></div>
      <div class="bw-banner" data-banner></div>
      <div class="bw-super" data-super><div class="band"><b data-sname></b><span data-scn></span></div></div>
      <div class="bw-ko" data-ko>K.O.</div>
      <div class="bw-hurt" data-hurt></div>
      <div class="bw-boons" data-boons hidden></div>
      <div class="bw-moves" data-moves hidden></div>
      <div class="bw-screen" data-screen hidden></div>
      <div class="bw-hint">U I punch · J K kick · O special · Space jump · C crouch · L guard (+ U throw) · Shift run · M / Esc moves</div>`;
    this.q = (s) => root.querySelector(s);
    this.trail = 1;
    this.btrail = 1;
    this.comboT = 0;
    this.overs = new Map();
    this.boss = null;
    this.map = game.level ? new ChapterMap(root, game.level) : null;
    this.moves();
    root.classList.add("bw-pre"); // nothing over the title but the title
  }

  /** Another hero chosen on the title screen: the game with it as the player (heroes.js withHero); its name and moves. */
  setHero(game) {
    this.game = game;
    const p = game.fighters[game.player];
    this.q("[data-myname]").innerHTML = `<b>${esc(p.name)}</b><span>${esc(p.title ?? "")}</span>`;
    this.moves();
  }

  /** The move list, from game.json: names, the stick and button, what it does. */
  moves() {
    const p = this.game.fighters[this.game.player];
    const list = this.game.movesets[p.moves];
    const group = (kind, title) => {
      const rows = Object.values(list).filter((m) => m.kind === kind);
      if (!rows.length) return "";
      return `<h3>${title}</h3>${rows.map((m) => `<div class="row"><b>${esc(m.name)}</b><code>${esc(notation(m.input))}${easy(m) ? ` <em>or ${esc(easy(m))}</em>` : ""}</code>
        <span>${esc([m.guard, m.on_hit === "stun" ? "" : m.on_hit, m.meter ? `${m.meter / 100} bar` : "", m.projectile ? "projectile" : "", m.invuln ? "invincible start" : "",
          m.ex ? `EX: both ${/K$/.test(m.input) ? "kicks" : "punches"}, ½ bar` : ""].filter(Boolean).join(" · "))}</span></div>`).join("")}`;
    };
    const routes = (p.routes ?? []).length ? `<h3>Combo routes</h3>${p.routes.map((r) => `<div class="row"><b>${esc(r.note ?? "")}</b>
      <code>${esc(r.how)}</code><span></span></div>`).join("")}` : "";
    const tools = `<h3>Combo tools</h3>
      <div class="row"><b>EX special</b><code>motion + LP+HP</code><span>stronger version, ½ bar</span></div>
      <div class="row"><b>Rush cancel</b><code>blow lands ▸ → →</code><span>½ bar; next blow stuns longer</span></div>
      <div class="row"><b>Counter / jump-in</b><code>hit its wind-up</code><span>stuns longer: link a heavy</span></div>`;
    const combos = (p.combos ?? []).length ? `<h3>Target combos (+10% damage)</h3>${p.combos.map((c) => `<div class="row"><b>${esc(c.name)}</b>
      <code>${c.seq.map((k) => esc(notation(list[k]?.input))).join(" ▸ ")}</code><span>${esc(c.note ?? c.seq.map((k) => list[k]?.name ?? k).join(" › "))}</span></div>`).join("")}` : "";
    const chains = `<h3>Chains</h3><div class="row"><b>Light ▸ heavier</b><code>LP ▸ LP ▸ HP</code><span>lights chain 3×, then heavier</span></div>
      <div class="row"><b>Cancel</b><code>HP ▸ ↓↘→ P</code><span>landed normal ▸ special / super</span></div>`;
    this.q("[data-moves]").innerHTML = `<div class="card"><h2>${esc(p.name)} · Move list</h2>
      ${group("super", "Super arts")}${group("special", "Special moves")}${combos}${chains}${tools}${routes}${group("throw", "Throw")}${group("normal", "Normals")}
      <p class="note">O (pad RT) is the special button: alone, toward the foe, away from it, or crouching with a full bar for the super, no motion needed.
      Motions are relative to where you face your target: → is toward it. ↓↘→ means sweep the stick from your side round to the foe.
      Point the stick at the foe you want: attacks go where the stick points, not at the nearest foe.
      Guard: hold L / RB (or hold away from the foe); crouch-guard for low blows. A guard takes no damage from rushes and fireballs.
      Throw 背摔: guard + light punch up close (RB + Ⓧ, or L + U). A foe about to rush shouts first; guard it and he stands open: light punch alone throws him.</p>
      ${this.game.music ? `<p class="tune"><button type="button" data-tune>♪ 换一首 · another take</button> <span data-tunename>T / pad X</span></p>` : ""}
      <p class="go">M, R3, Esc or click to close</p></div>`;
    this.q("[data-moves]").onclick = () => this.toggleMoves(false);
    const tune = this.q("[data-tune]");
    if (tune) tune.onclick = (e) => {
      e.stopPropagation(); // the list closes on a click; this one only changes the tune
      this.changeTune();
    };
  }

  /** A cutscene's line at the bottom between black bars (scenes.js), or none: who speaks, what, how to go on. */
  line(e) {
    let el = this.root.querySelector(".bw-scene");
    if (!el) {
      el = document.createElement("div");
      el.className = "bw-scene";
      el.innerHTML = `<i class="bar top"></i><i class="bar bottom"></i><div class="say"><b></b><p></p><span>${this.zh ? "Ⓐ 或任意攻击键 下一句 · View / Tab 跳过" : "Ⓐ / any attack next · View / Tab skip"}</span></div>`;
      this.root.append(el);
    }
    el.classList.toggle("on", !!e);
    this.root.classList.toggle("bw-film", !!e); // bars, map and banners stay off a film's picture
    if (!e) return this.panel("");
    if (e.line?.panel !== undefined) this.panel(e.line.panel);
    if (e.line?.title) this.chapterCard(e.line.title);
    el.classList.toggle("wordless", !e.say);
    el.classList.toggle("narrator", e.who === "narrator");
    el.querySelector("b").textContent = e.who === "narrator" ? "" : e.name;
    const text = el.querySelector("p");
    text.textContent = e.say;
    text.classList.remove("in");
    void text.offsetWidth;
    text.classList.add("in");
  }

  /** An illustration over the whole picture, slowly pushed in on (a scene's "panel"); "" lets the street back in. */
  panel(name) {
    const url = name ? this.game.panels?.[name] : null;
    this.pics ??= [];
    if (this.panelNow === (url ?? "")) return;
    this.panelNow = url ?? "";
    for (const old of this.pics) (old.classList.remove("on"), setTimeout(() => old.remove(), 1400));
    this.pics = [];
    if (!url) return;
    const el = document.createElement("div");
    el.className = "bw-panel";
    el.innerHTML = `<i style="background-image:url('${url}')"></i>`;
    this.root.prepend(el);
    void el.offsetWidth;
    el.classList.add("on");
    this.pics.push(el);
  }

  /** The chapter's name over a scene, in brush letters. */
  chapterCard(text) {
    const [big, small] = text.split("|");
    const el = document.createElement("div");
    el.className = "bw-chapter";
    el.innerHTML = `<b>${esc(big)}</b><span>${esc(small ?? "")}</span>`;
    this.root.append(el);
    setTimeout(() => el.remove(), 4200);
  }

  /** A special's or a super's Chinese name, thrown on the picture in one brush stroke beside the hero. */
  brush(move, at, big) {
    const name = /[\u3400-\u9fff]+/.exec(move.name ?? "")?.[0];
    if (!name || !at) return;
    const el = document.createElement("div");
    el.className = `bw-brush${big ? " big" : ""}`;
    el.textContent = name;
    if (!big) Object.assign(el.style, { left: `${at.x}px`, top: `${at.y}px` });
    this.root.append(el);
    setTimeout(() => el.remove(), big ? 1500 : 850);
  }

  /** The demo's caption: which move, how it is done, how slow. */
  caption(demo, speed) {
    let el = this.root.querySelector(".bw-demo");
    if (!el) {
      el = document.createElement("div");
      el.className = "bw-demo";
      this.root.append(el);
    }
    const e = demo.entry;
    const text = e ? `${demo.index + 1} / ${demo.list.length} · ${e.title}|${e.how}` : "";
    const key = `${text}|${speed}`;
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    const [title, how] = text.split("|");
    el.innerHTML = `<b>${esc(title)}</b><code>${esc(how ?? "")}</code>
      <span>×${speed} speed · pad: LB / RB slower / faster · → next · ← back · Ⓐ again · Menu pause</span>
      <span>keys: [ ] speed · N next · B back · R again · P pause</span>`;
  }

  /** Another take of the music now playing (main.js gives onMusic). */
  changeTune() {
    const t = this.onMusic?.();
    const at = this.q("[data-tunename]");
    if (t && at) at.textContent = `${{ title: "片头", street: "街头", fight: "群战", boss: "Boss", finale: "还伞" }[t.cue] ?? t.cue}：第 ${t.take} / ${t.of} 版`;
  }

  toggleMoves(show) {
    const m = this.q("[data-moves]");
    m.hidden = show === undefined ? !m.hidden : !show;
    return !m.hidden;
  }

  /** A sim event that needs a sign on the screen. */
  event(e, sim, view) {
    const p = sim.player;
    if (e.type === "line") this.line(e);
    if (e.type === "scene_end") this.line(null);
    if (e.type === "hit" && e.att === p && e.combo >= 2) {
      this.q("[data-hits]").textContent = e.combo;
      this.q("[data-cdmg]").textContent = e.o.comboDamage;
      const c = this.q("[data-combo]");
      c.classList.remove("pop");
      void c.offsetWidth;
      c.classList.add("pop", "on");
      this.comboT = 1.6;
    }
    if (e.type === "hit" && e.damage > 0) this.number(e, p, view);
    if (e.type === "hit" && e.counter && e.att === p) this.toast("COUNTER", view.toScreen(e.o.x, e.o.y, 2.1));
    else if (e.type === "hit" && e.punish && e.att === p) this.toast("PUNISH", view.toScreen(e.o.x, e.o.y, 2.1));
    if (e.type === "hit" && e.o === p) {
      const h = this.q("[data-hurt]");
      h.classList.remove("on");
      void h.offsetWidth;
      h.classList.add("on");
    }
    // the first few times a foe is about to rush, how to meet it
    if (e.type === "warn" && !this.met) this.toast(`${gamepad() ? "RB" : "L"} 按住防住`, view.toScreen(e.f.x, e.f.y, 2.5), "long");
    if (e.type === "open") this.met = (this.met ?? 0) + 1;
    if (e.type === "hit" && e.throw && e.att === p) this.toast(this.zh ? "背摔" : "THROW", view.toScreen(e.o.x, e.o.y, 2.1));
    if (e.type === "target" && e.f === p) this.toast(String(e.name).toUpperCase(), view.toScreen(e.o.x, e.o.y, 2.5));
    if (e.type === "dizzy") this.toast("DIZZY", view.toScreen(e.f.x, e.f.y, 2.3));
    if (e.type === "ex" && e.f === p) this.toast("EX", view.toScreen(e.f.x, e.f.y, 2.3));
    if (e.type === "rush" && e.f === p) this.toast("RUSH", view.toScreen(e.f.x, e.f.y, 2.3));
    if (e.type === "startup" && e.f === p && e.move.kind === "special") this.brush(e.move, view.toScreen(p.x, p.y, 2.5), false);
    if (e.type === "super") {
      this.brush(e.move, { x: 0, y: 0 }, true);
      const s = this.q("[data-super]");
      const [en, cn] = String(e.move.name ?? e.key).split(/\s+(?=[\u3400-\u9fff])/);
      this.q("[data-sname]").textContent = en;
      this.q("[data-scn]").textContent = cn ?? "";
      s.classList.remove("on", "foe");
      void s.offsetWidth;
      s.classList.add("on");
      if (e.f !== p) s.classList.add("foe");
    }
    if (e.type === "wave") this.wave(e);
    if (e.type === "section") this.section(e);
    if (e.type === "cleared") {
      const lv = this.game.level;
      this.q("[data-wavebar]").textContent = `${lv.name ?? "Chapter"} · ${e.wave + 1} / ${lv.encounters.length}`;
      this.banner(`<small>${esc(e.name ?? "")}</small><b>${this.zh ? "打完收工" : "CLEARED"}</b><p>${this.zh ? "往前走" : "ONWARD"}</p>`);
    }
    if (e.type === "ko" && (e.last || e.o === p || e.o.def.boss)) {
      const k = this.q("[data-ko]");
      k.classList.remove("on");
      void k.offsetWidth;
      k.classList.add("on");
    }
  }

  banner(html) {
    const b = this.q("[data-banner]");
    b.className = "bw-banner";
    void b.offsetWidth;
    b.innerHTML = html;
    b.classList.add("on");
  }

  /** A chapter begins, or the hero is back at a checkpoint. */
  section(e) {
    const lv = this.game.level;
    this.q("[data-wavebar]").textContent = `${lv.name ?? "Chapter"} · ${e.wave} / ${lv.encounters.length}`;
    if (e.wave === 0) this.banner(`<small>${esc(lv.chapter ?? "")}</small><b>${esc(lv.name ?? "")}</b>`);
    else this.banner(`<small>Checkpoint</small><b>${esc(lv.encounters[e.wave - 1].name ?? "")}</b>`);
  }

  wave(e) {
    const p = this.game.fighters[this.game.player];
    const n = fightsOf(this.game).length;
    const word = this.zh ? "第" : e.encounter ? "Fight" : "Trial";
    this.q("[data-wavebar]").textContent = e.encounter ? `${this.game.level.name ?? "Chapter"} · ${word} ${e.wave + 1} / ${n}` : `${word} ${e.wave + 1} / ${n}`;
    const b = this.q("[data-banner]");
    b.className = "bw-banner";
    void b.offsetWidth;
    if (e.boss) {
      b.innerHTML = `<div class="vs"><div class="l"><b>${esc(p.name)}</b><span>${esc(p.title ?? "")}</span></div><em>VS</em>
        <div class="r"><b>${esc(e.boss.name)}</b><span>${esc(e.boss.title ?? "")}</span></div></div>${e.name !== e.boss.title ? `<p class="small">${esc(e.name)}</p>` : ""}`;
      b.classList.add("on", "boss");
    } else {
      b.innerHTML = `<small>${word} ${e.wave + 1}${this.zh ? " 战" : ""}</small><b>${esc(e.name)}</b><p>${this.zh ? "开打" : "FIGHT"}</p>`;
      b.classList.add("on");
    }
  }

  toast(text, at, how = "") {
    if (!at) return;
    const t = document.createElement("div");
    t.className = `bw-toast ${how}`.trim();
    t.textContent = text;
    t.style.left = `${at.x}px`;
    t.style.top = `${at.y}px`;
    this.root.append(t);
    setTimeout(() => t.remove(), how === "long" ? 1500 : 900);
  }

  /** A damage number that pops out of the blow and bounces up: bigger and gold for heavy blows, red when the hero
   * is the one hit. A pool of elements, so a flurry makes no garbage. */
  number(e, p, view) {
    const at = view.toScreen(e.at[0], e.at[1], (e.at[2] ?? 1) + 0.3);
    if (!at) return;
    this.nums ??= Array.from({ length: 16 }, () => {
      const el = document.createElement("div");
      el.className = "bw-num";
      this.root.append(el);
      return el;
    });
    this.numAt = ((this.numAt ?? -1) + 1) % this.nums.length;
    const el = this.nums[this.numAt];
    el.textContent = Math.round(e.damage);
    el.className = `bw-num ${e.o === p ? "hurt" : e.tier}${e.counter || e.punish ? " counter" : ""}`;
    el.style.left = `${at.x + (Math.random() - 0.5) * 30}px`;
    el.style.top = `${at.y}px`;
    void el.offsetWidth; // restart the bounce
    el.classList.add("go");
  }

  /** Every frame: bars follow the fighters' numbers. */
  update(sim, view, dt) {
    const p = sim.player;
    const hp = p.hp / p.hpMax;
    this.trail = Math.max(hp, this.trail - dt * (this.trail - hp > 0.002 && p.state !== "hitstun" ? 0.35 : 0));
    this.q("[data-hp]").style.width = `${hp * 100}%`;
    this.q("[data-trail]").style.width = `${this.trail * 100}%`;
    this.q("[data-hp]").classList.toggle("low", hp < 0.3);
    this.q("[data-stun]").style.width = `${Math.min(1, p.stun / (p.def.stun ?? 100)) * 100}%`;
    const bars = this.q("[data-meter]").children;
    for (let i = 0; i < 3; i++) {
      const v = Math.max(0, Math.min(1, (p.meter - i * 100) / 100));
      bars[i].style.setProperty("--v", v);
      bars[i].classList.toggle("full", v >= 1);
    }
    this.q("[data-stock]").textContent = Math.floor(p.meter / 100);
    this.q(".bw-meter").classList.toggle("max", p.meter >= METER_MAX);
    // the boss, or the one we fight, gets the big bar
    const boss = sim.fighters.find((f) => f.team === "enemy" && f.def.boss);
    const box = this.q("[data-boss]");
    box.hidden = !boss;
    if (boss) {
      if (this.boss !== boss.id) {
        this.boss = boss.id;
        this.btrail = 1;
        this.q("[data-bname]").textContent = boss.name;
        this.q("[data-btitle]").textContent = boss.def.title ?? "";
      }
      const bh = boss.hp / boss.hpMax;
      this.btrail = Math.max(bh, this.btrail - dt * (["hitstun", "launched"].includes(boss.state) ? 0 : 0.35));
      this.q("[data-bhp]").style.width = `${bh * 100}%`;
      this.q("[data-btrail]").style.width = `${this.btrail * 100}%`;
    }
    this.overHeads(sim, view);
    this.lying(sim, view);
    this.grip(sim, view);
    this.map?.update(sim, view);
    this.comboT -= dt;
    if (this.comboT <= 0) this.q("[data-combo]").classList.remove("on");
    this.inputs(p);
  }

  /** Beside something to swing, with empty hands: the button that picks it up, over it. */
  lying(sim, view) {
    const p = sim.player;
    const it = p && !p.arm && canArm(p) && ["idle", "walk", "run", "crouch"].includes(p.state) && sim.state === "fight" ? within(sim.arms, p, PICK.reach) : null;
    const at = it && view.toScreen(it.x, it.y, 0.55);
    if (!this.pick) {
      this.pick = document.createElement("div");
      this.pick.className = "bw-over";
      this.q("[data-overs]").append(this.pick);
    }
    this.pick.hidden = !at;
    if (!at) return;
    const text = `${gamepad() ? "Ⓧ" : "U"} 捡起${{ pole: "扁担", bamboo: "竹篙", bench: "条凳", umbrella: "油纸伞", spear: "红缨枪", blades: "单刀" }[it.kind] ?? ""}`;
    if (this.pick.textContent !== text) this.pick.textContent = text;
    this.pick.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
  }

  /** A man left open by a blocked rush: the button that throws him, large over his head. Up close to one behind his
   *  guard: the same throw's other way in, small. */
  grip(sim, view) {
    const p = sim.player;
    const ready = p && sim.state === "fight" && !p.holding && ["idle", "walk", "run", "crouch", "block", "blockstun"].includes(p.state);
    const on = ready ? throwable(sim, p) : null;
    const show = on && (on.open || on.o.state === "block" || on.o.guarding) ? on : null;
    if (!this.grab) {
      this.grab = document.createElement("div");
      this.q("[data-overs]").append(this.grab);
    }
    const at = show && view.toScreen(show.o.x, show.o.y, show.o.z + show.o.height + 0.3);
    this.grab.hidden = !at;
    if (!at) return;
    const pad = gamepad();
    const cls = show.open ? "bw-over bw-grip open" : "bw-over bw-grip";
    if (this.grab.className !== cls) this.grab.className = cls;
    const text = show.open ? `${pad ? "Ⓧ" : "U"} 背摔` : `${pad ? "RB + Ⓧ" : "L + U"} 背摔`;
    if (this.grab.textContent !== text) this.grab.textContent = text;
    this.grab.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, calc(-100% - 26px))`; // clear of his name and health;
  }

  overHeads(sim, view) {
    const layer = this.q("[data-overs]");
    const seen = new Set();
    for (const f of sim.fighters) {
      if (f.team === "player" || f.def.boss || f.state === "ko") continue;
      const at = view.toScreen(f.x, f.y, f.z + f.height + 0.35);
      if (!at) continue;
      seen.add(f.id);
      let b = this.overs.get(f.id);
      if (!b) {
        b = document.createElement("div");
        b.className = "bw-over";
        b.innerHTML = `<span>${esc(f.name)}</span><div><i></i></div>`;
        layer.append(b);
        this.overs.set(f.id, b);
      }
      b.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
      b.querySelector("i").style.width = `${(f.hp / f.hpMax) * 100}%`;
      b.classList.toggle("target", sim.player.target === f.id);
    }
    for (const [id, b] of this.overs)
      if (!seen.has(id)) {
        b.remove();
        this.overs.delete(id);
      }
  }

  /** The last few things the hands did, as arrows and buttons: a training-mode strip. */
  inputs(p) {
    const fr = p.input.frames;
    const out = [];
    let last = null;
    for (let i = fr.length - 1; i >= 0 && out.length < 10; i--) {
      const f = fr[i];
      const btn = [...f.pressed].join("+");
      const key = `${f.d}${btn}`;
      if (key === last && !btn) continue;
      last = key;
      if (f.d === 5 && !btn) continue;
      out.push(`<span>${ARROW[f.d] ?? ""}${btn ? `<b>${btn}</b>` : ""}</span>`);
    }
    const html = out.join("");
    if (html !== this.lastInputs) this.q("[data-inputs]").innerHTML = this.lastInputs = html;
  }

  /** Three boon cards; resolves with the chosen id (click, or keys 1–3). */
  boons(choices, taken) {
    const box = this.q("[data-boons]");
    box.hidden = false;
    box.innerHTML = `<h2>Choose a boon <small>keeps for the rest of the trial</small></h2><div class="cards">${choices.map((b, i) => `
      <button class="card" data-pick="${esc(b.id)}"><kbd>${i + 1}</kbd><b>${esc(b.name)}</b><p>${esc(b.text)}</p></button>`).join("")}</div>
      ${taken.length ? `<p class="have">Taken: ${taken.map((id) => esc(this.game.boons.find((b) => b.id === id)?.name ?? id)).join(" · ")}</p>` : ""}
      <p class="pad-hint">Pad: ◀ ▶ to choose, Ⓐ to take</p>`;
    const cards = [...box.querySelectorAll("[data-pick]")];
    let at = 0;
    cards[0]?.focus();
    return new Promise((done) => {
      const finish = (id) => {
        box.hidden = true;
        this.pick = null;
        stop();
        done(id);
      };
      this.pick = (i) => {
        if (choices[i]) finish(choices[i].id);
      };
      cards.forEach((el) => (el.onclick = () => finish(el.dataset.pick)));
      const stop = this.padLoop((fresh) => {
        if (fresh.has(LEFT) || fresh.has(RIGHT)) {
          at = (at + (fresh.has(RIGHT) ? 1 : cards.length - 1)) % cards.length;
          cards[at].focus();
        }
        if (fresh.has(A)) finish(cards[at].dataset.pick);
      });
    });
  }

  /** Calls fn with the pad buttons newly pressed, every frame, until the returned stop() is called. */
  padLoop(fn) {
    const fresh = watcher();
    let live = true;
    const tick = () => {
      if (!live) return;
      fn(fresh());
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return () => (live = false);
  }

  /** A full screen: the title, a result. Resolves on a click or a key. */
  screen(html, cls = "") {
    const s = this.q("[data-screen]");
    s.className = `bw-screen ${cls}`;
    s.innerHTML = html;
    s.hidden = false;
    return new Promise((done) => {
      let stop = () => {};
      const go = (e) => {
        if (e.type === "keydown" && !["Enter", "Space"].includes(e.code)) return;
        if (e.target?.closest?.("[data-nogo]")) return;
        removeEventListener("keydown", go);
        s.removeEventListener("click", go);
        stop();
        s.hidden = true;
        done();
      };
      setTimeout(() => {
        addEventListener("keydown", go);
        s.addEventListener("click", go);
        stop = this.padLoop((fresh) => (fresh.has(A) || fresh.has(MENU)) && go({ type: "pad" })); // Ⓐ or Menu
      }, 300);
    });
  }

  /** The title screen; with more than one hero (game.heroes) a choice of them: ← → (A D, the d-pad or the stick) or a
   *  click on a hero changes it, Enter / Ⓐ / a click elsewhere begins. Resolves with the hero chosen.
   *  gift: {on} when the reward (game.reward) is earned: E, Ⓨ or a click takes it along or leaves it; its `on` changes. */
  title(first = this.game.player, gift = null) {
    const g = this.game;
    const heroes = heroesOf(g);
    let pick = heroes.includes(first) ? first : g.player;
    const [en, cn] = g.title.split(/\s+(?=[\u3400-\u9fff])/);
    const card = (key) => {
      const p = g.fighters[key];
      const star = Object.values(g.movesets[p.moves]).filter((m) => m.kind === "special" || m.kind === "super")
        .map((m) => `<li><b>${esc(m.name)}</b><code>${esc(notation(m.input))}</code></li>`).join("");
      return `<h3>${esc(p.name)}${p.title ? ` <em>${esc(p.title)}</em>` : ""} — signature moves</h3><ul class="star">${star}</ul>`;
    };
    const choice = heroes.length < 2 ? "" : `<div class="heroes" data-nogo>${heroes.map((k) =>
      `<button type="button" data-hero="${esc(k)}" class="${k === pick ? "on" : ""}">${esc(g.fighters[k].name)}</button>`).join("")}
      <span class="hint">← → choose your fighter</span></div>`;
    const reward = !gift ? "" : `<div class="gift" data-nogo><button type="button" data-gift>${esc(g.reward.name)}</button>
      <span class="hint">${esc(g.reward.note ?? "")} · Ⓨ / E</span></div>`;
    const shown = this.screen(`<div class="title-card">
      <h1>${esc(en)}<em>${esc(cn ?? "")}</em></h1>
      <p class="sub">${esc(g.subtitle ?? "")}</p>
      ${choice}${reward}
      <div class="cols">
        <div><h3>Controls</h3><ul class="keys">
          <li><kbd>W A S D</kbd> move — the stick turns with your target: → is toward the foe</li>
          <li><kbd>U</kbd> <kbd>I</kbd> light / heavy punch · <kbd>J</kbd> <kbd>K</kbd> light / heavy kick</li>
          <li><kbd>C</kbd> crouch · <kbd>Space</kbd> jump · <kbd>Shift</kbd> run · tap twice: dash</li>
          <li><kbd>L</kbd> or hold away from the foe: guard · <kbd>L</kbd> + <kbd>U</kbd> up close: throw 背摔 · <kbd>Tab</kbd> next target</li>
          <li><kbd>M</kbd> full move list · <kbd>Esc</kbd> pause</li></ul>
        <h3>Xbox controller</h3><ul class="keys">
          <li>left stick / d-pad move · <kbd>X</kbd> <kbd>Y</kbd> light / heavy punch · <kbd>A</kbd> <kbd>B</kbd> light / heavy kick</li>
          <li><kbd>LB</kbd> jump · <kbd>RB</kbd> guard · <kbd>RB</kbd> + <kbd>X</kbd> up close: throw 背摔 · <kbd>LT</kbd> crouch · <kbd>RT</kbd> run · <kbd>View</kbd> next target</li>
          <li><kbd>Menu</kbd> pause · <kbd>R3</kbd> move list · any button while down: quick rise</li></ul></div>
        <div data-signature>${card(pick)}</div>
      </div>
      <p class="go">Click, press Enter or Ⓐ to begin the trial</p></div>`, "title");
    const root = this.q("[data-screen]");
    const show = (key) => {
      pick = key;
      root.querySelector("[data-signature]").innerHTML = card(key);
      for (const b of root.querySelectorAll("[data-hero]")) b.classList.toggle("on", b.dataset.hero === key);
      this.root.dataset.hero = key;
    };
    const step = (dir) => show(nextHero(g, pick, dir));
    const wear = (change) => {
      if (!gift) return;
      if (change) gift.on = !gift.on;
      const b = root.querySelector("[data-gift]");
      b.classList.toggle("on", gift.on);
      b.textContent = `${gift.on ? "带着" : "不带"} ${g.reward.name}`;
    };
    wear(false);
    const keys = (e) => {
      if (e.code === "KeyE") wear(true);
      if (["ArrowLeft", "KeyA"].includes(e.code)) step(-1);
      if (["ArrowRight", "KeyD"].includes(e.code)) step(1);
    };
    const click = (e) => {
      const b = e.target.closest?.("[data-hero]");
      if (b) show(b.dataset.hero);
      if (e.target.closest?.("[data-gift]")) wear(true);
    };
    const picks = heroes.length > 1 || gift;
    if (picks) {
      addEventListener("keydown", keys);
      root.addEventListener("click", click);
    }
    const stop = picks ? this.padLoop((fresh) => (fresh.has(Y) ? wear(true) : fresh.has(LEFT) ? step(-1) : fresh.has(RIGHT) && step(1))) : () => {};
    this.root.dataset.hero = pick;
    return shown.then(() => {
      removeEventListener("keydown", keys);
      root.removeEventListener("click", click);
      stop();
      this.root.classList.remove("bw-pre");
      return pick;
    });
  }

}
