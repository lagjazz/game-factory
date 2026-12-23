// Text and bars over the picture: health, the squad, gun and rounds, grenades, a crosshair that shows the spread,
// hit and kill marks, banners, and the start and end screens. Plain DOM. Do not edit: change game.json instead.
import "./style.css";
import { warded } from "./arts.js";
import { GADGETS } from "./gadgets.js";
import { objective } from "./gates.js";

const DO = { switch: (n) => `Throw the ${n}`, key: (n) => `Take the ${n}`, pad: () => "Step on the transfer pad", exit: () => "Reach the way out" };

export class Hud {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    document.title = game.title;
    root.innerHTML = `
      <div class="me"><div class="hp"><i data-hp></i><u data-vest></u></div><div class="kit" data-kit></div><div class="mates" data-mates></div></div>
      <div class="goal" data-goal></div>
      <div class="bosses" data-bosses></div>
      <div class="way" data-way><i></i><span></span></div>
      <div class="gadget" data-gadget hidden><kbd>V</kbd><b></b><i></i></div>
      <div class="prompt" data-prompt></div>
      <div class="film" data-film hidden><p></p></div>
      <div class="arms"><div class="gun"><b data-gun></b><span data-ammo></span><i class="reload"><i data-reload></i></i></div>
        <div class="nades"><span class="nade-icon"></span><b data-nades></b></div><div class="other" data-other></div></div>
      <div class="cross" data-cross><i></i><i></i><i></i><i></i><b class="mark" data-mark></b></div>
      <div class="hurt" data-hurt></div>
      <div class="marks" data-marks></div>
      <div class="dirs" data-dirs></div>
      <div class="stealth" data-stealth><b data-stance></b><span class="eye"><i data-eye></i></span><em data-seen></em></div>
      <div class="banner" data-banner></div>
      <div class="toast" data-toast></div>
      <div class="screen" data-screen><h1></h1><p class="text"></p><p class="go"></p></div>`;
    this.q = (s) => root.querySelector(s);
    this.markT = 0;
    this.hurtT = 0;
    this.marks = new Map(); // unit id -> the sign over its head
    this.bars = new Map(); // unit id -> its health bar, once it has been hit
    this.dirs = []; // where hits on us came from
  }

  /** Things that happened this step and need a sign on the screen. */
  event(e, sim) {
    const p = sim.player;
    if (e.type === "hit" && e.u === p) {
      this.hurt();
      if (e.by) this.dirs.push({ yaw: Math.atan2(e.by.y - p.y, e.by.x - p.x), t: 1.2 });
    }
    if (e.type === "hit" && e.by === p && e.u !== p) this.hit(e.kill);
  }

  /** ? over one getting suspicious, ! over one who found us, and "reloading" over a foe we can see changing magazines. */
  drawMarks(sim, view) {
    const layer = this.q("[data-marks]");
    const seen = new Set();
    for (const u of sim.units) {
      if (!u.alive || u.side === sim.player.side || !view.shown(u)) continue;
      const found = u.alert && sim.time - u.alertAt < 2.5;
      const unsure = !u.alert && u.aware > 0.12;
      const loading = u.alert && u.reloading && sim.sees(sim.player, u);
      if (!found && !unsure && !loading) continue;
      seen.add(u.id);
      let m = this.marks.get(u.id);
      if (!m) {
        m = document.createElement("div");
        layer.append(m);
        this.marks.set(u.id, m);
      }
      const at = view.toScreen(u.x, u.y, (u.def.fly ?? 0) + (u.def.height ?? 1.8) + (u.hp < u.def.hp ? 1.0 : 0.6));
      m.className = `mark-over ${found ? "found" : unsure ? "unsure" : "loading"}`;
      m.textContent = found ? "!" : unsure ? "?" : "reloading";
      m.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%) scale(${found ? 1 + Math.max(0, 0.6 - (sim.time - u.alertAt) * 2) : 1})`;
      m.style.setProperty("--fill", unsure ? u.aware.toFixed(2) : 1);
    }
    for (const [id, m] of this.marks)
      if (!seen.has(id)) {
        m.remove();
        this.marks.delete(id);
      }
    // a small health bar over every foe that has been hit, for as long as it lives
    const hurt = new Set();
    for (const u of sim.units) {
      if (!u.alive || u.side === sim.player.side || u.hp >= u.def.hp || u.def.boss || !view.shown(u)) continue;
      hurt.add(u.id);
      let b = this.bars.get(u.id);
      if (!b) {
        b = document.createElement("div");
        b.className = "bar-over";
        b.innerHTML = "<i></i>";
        layer.append(b);
        this.bars.set(u.id, b);
      }
      const at = view.toScreen(u.x, u.y, (u.def.fly ?? 0) + (u.def.height ?? 1.8) + 0.35);
      b.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
      b.style.width = `${u.def.vehicle ? 70 : 38}px`;
      b.firstChild.style.width = `${Math.max(0, (u.hp / u.def.hp) * 100)}%`;
      b.classList.toggle("fresh", sim.time - u.hurtAt < 0.15);
    }
    for (const [id, b] of this.bars)
      if (!hurt.has(id)) {
        b.remove();
        this.bars.delete(id);
      }
  }

  /** The boss of the fight that is on: his name and how much is left of him, across the top. */
  drawBoss(sim) {
    const all = sim.units.filter((o) => o.def.boss && o.alert && (o.alive || sim.time - o.diedAt < 1.5));
    const root = this.q("[data-bosses]");
    while (root.children.length < all.length) root.insertAdjacentHTML("beforeend", '<div class="boss"><b></b><div><i></i></div></div>');
    [...root.children].forEach((el, i) => {
      const u = all[i];
      el.hidden = !u;
      if (!u) return;
      const nodes = warded(sim, u) ? sim.units.filter((n) => n.alive && n.def.node && n.fight === u.fight).length : 0;
      const title = nodes ? `${u.def.name}  (shielded: break ${nodes} field node${nodes > 1 ? "s" : ""})` : u.def.name;
      const b = el.querySelector("b");
      if (b.textContent !== title) b.textContent = title;
      el.querySelector("i").style.width = `${Math.max(0, (u.hp / u.def.hp) * 100)}%`;
      el.classList.toggle("angry", Boolean(u.angry));
      el.classList.toggle("ward", nodes > 0);
      el.classList.toggle("fresh", sim.time - u.hurtAt < 0.12);
    });
  }

  /** On a map with gates: what to do next in words, an arrow round the player to where the way leads, what E and V do here. */
  drawWay(sim, view) {
    const p = sim.player;
    const el = this.q("[data-way]");
    const aim = this.next?.at;
    el.hidden = !aim || !p.alive;
    if (aim) {
      if (!this.leadAt || sim.time - this.leadAt > 0.4 || sim.time < this.leadAt) {
        this.leadAt = sim.time;
        this.lead = sim.nav.path(p.x, p.y, ...aim).find(([x, y]) => Math.hypot(x - p.x, y - p.y) > 3.5) ?? aim; // round the corner, not through the wall
      }
      const [a, b] = [view.toScreen(p.x, p.y, 0.6), view.toScreen(...this.lead, 0.6)];
      const turn = Math.atan2(b.y - a.y, b.x - a.x);
      const far = Math.hypot(aim[0] - p.x, aim[1] - p.y);
      el.style.transform = `translate(${a.x + Math.cos(turn) * 120}px, ${a.y + Math.sin(turn) * 96}px)`;
      el.querySelector("i").style.transform = `rotate(${turn}rad)`;
      el.querySelector("span").textContent = `${Math.round(far)} m`;
      el.style.opacity = far < 4 ? 0 : sim.units.some((u) => u.alive && u.alert && u.side !== p.side) ? 0.35 : 0.9;
    }
    const near = !p.ride && sim.rides.find((r) => !r.gone && !r.by && Math.hypot(r.x - p.x, r.y - p.y) < 1.6 + r.r);
    const say = p.ride ? `<kbd>E</kbd> ${p.ride.fixed ? "Leave the gun" : "Climb out"}` : near ? `<kbd>E</kbd> ${near.fixed ? "Man the heavy gun" : `Climb into the ${sim.unitDef(near.unit).name}`}` : "";
    if (this.said !== say) this.q("[data-prompt]").innerHTML = this.said = say;
    const g = this.q("[data-gadget]");
    g.hidden = !p.gadget;
    if (p.gadget) {
      const spec = GADGETS[p.gadget];
      if (g.dataset.kind !== p.gadget) (g.dataset.kind = p.gadget), (g.querySelector("b").textContent = spec.name);
      g.querySelector("i").style.width = `${100 - (p.gadgetWait / spec.wait) * 100}%`;
      g.classList.toggle("ready", !(p.gadgetWait > 0));
    }
  }

  update(sim, view, mouse, dt) {
    const p = sim.player;
    this.q("[data-hp]").style.width = `${Math.max(0, (p.hp / p.def.hp) * 100)}%`;
    this.q("[data-hp]").classList.toggle("low", p.hp < p.def.hp * 0.35);
    this.q("[data-vest]").style.width = `${Math.min(100, ((p.vest ?? 0) / 60) * 100)}%`;
    const kit = [p.stim > 0 ? `<span class="stim">Stimulant ${Math.ceil(p.stim)} s</span>` : "", p.strikes > 0 ? `<span class="radio"><kbd>E</kbd> Air strike${p.strikes > 1 ? ` × ${p.strikes}` : ""}</span>` : ""].join("");
    if (this.kitWas !== kit) this.q("[data-kit]").innerHTML = this.kitWas = kit;
    this.drawBoss(sim);
    const mates = sim.units.filter((u) => u.side === "us" && u !== p);
    this.q("[data-mates]").innerHTML = mates.map((u) => `<div class="mate ${u.alive ? "" : "down"}"><small>${u.def.name ?? "Squad"}</small><i style="width:${Math.max(0, (u.hp / u.def.hp) * 100)}%"></i></div>`).join("") + (sim.order ? '<div class="order">Holding position (F near you to call back)</div>' : "");
    const w = sim.weaponOf(p);
    const g = p.guns[p.gun];
    this.q("[data-gun]").textContent = w?.name ?? "";
    this.q("[data-ammo]").textContent = g ? `${g.mag} / ${g.spare === Infinity ? "∞" : g.spare}` : "";
    this.q("[data-ammo]").classList.toggle("low", Boolean(g && w?.mag && g.mag > 0 && g.mag <= w.mag * 0.25));
    this.q("[data-ammo]").classList.toggle("empty", g && g.mag === 0);
    this.q("[data-reload]").style.width = p.reload && w ? `${(1 - p.reload / w.reload) * 100}%` : "0%";
    this.q("[data-nades]").textContent = p.grenades;
    this.q("[data-other]").innerHTML = p.guns.length > 1 ? p.guns.map((x, i) => `<span class="${i === p.gun ? "on" : ""}">${i + 1} ${x.w.name}${x.w.ammo !== undefined ? ` (${x.mag + x.spare})` : ""}</span>`).join("   ") : "";
    // the crosshair opens with the spread of the next shot
    const cross = this.q("[data-cross]");
    cross.style.transform = `translate(${mouse.x}px, ${mouse.y}px)`;
    const d = Math.max(3, Math.hypot(...(p.aimAt ?? [p.x + 10, p.y]).map((v, i) => v - [p.x, p.y][i])));
    const spread = w ? Math.min(w.spread[1], w.spread[0] + p.bloom) * (Math.PI / 180) : 0.02;
    const near = view.toScreen(p.x, p.y, 1);
    const off = view.toScreen(p.x + d, p.y, 1);
    const px = Math.max(5, Math.min(70, Math.tan(spread) * Math.abs(off.x - near.x)));
    cross.style.setProperty("--gap", `${px}px`);
    this.markT = Math.max(0, this.markT - dt);
    this.q("[data-mark]").style.opacity = this.markT > 0 ? Math.min(1, this.markT * 6) : 0;
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.q("[data-hurt]").style.opacity = Math.min(0.85, this.hurtT * 2.5) + (p.hp < p.def.hp * 0.35 ? 0.25 : 0);
    // how near they are to finding us, and how we stand
    this.q("[data-stance]").textContent = p.crouching ? "CROUCHED" : "STANDING";
    const foes = sim.units.filter((u) => u.alive && u.side !== p.side);
    const hunted = foes.some((u) => u.alert && sim.sees(u, p));
    const unsure = Math.max(0, ...foes.filter((u) => !u.alert).map((u) => u.aware));
    this.q("[data-eye]").style.width = `${hunted ? 100 : unsure * 100}%`;
    this.q("[data-stealth]").className = `stealth ${hunted ? "hunted" : unsure > 0.12 ? "unsure" : foes.some((u) => u.alert) ? "fight" : "hidden"}`;
    this.q("[data-seen]").textContent = hunted ? "SEEN" : unsure > 0.12 ? "NOTICED" : foes.some((u) => u.alert) ? "OUT OF SIGHT" : "UNSEEN";
    this.drawMarks(sim, view);
    // red arcs at the edge of the screen, towards whoever hit us
    this.dirs = this.dirs.map((d) => ({ ...d, t: d.t - dt })).filter((d) => d.t > 0).slice(-6);
    this.q("[data-dirs]").innerHTML = this.dirs.map((d) => `<i style="transform: rotate(${(-d.yaw * 180) / Math.PI}deg); opacity: ${Math.min(1, d.t)}"></i>`).join("");
    if (sim.works && (!this.nextAt || sim.time - this.nextAt > 0.25 || sim.time < this.nextAt)) [this.nextAt, this.next] = [sim.time, objective(sim)];
    this.drawWay(sim, view);
    if (sim.works) {
      const o = this.next;
      const left = (f) => sim.units.filter((u) => u.alive && u.fight === f).length;
      const on = sim.fights.find((f) => f.state === "on" && left(f));
      const text = o?.kind === "hold" ? `Hold: ${o.name}   ${Math.ceil(o.left)} s` : on ? `Clear: ${on.name}   (${left(on)} left)` : o ? (DO[o.kind]?.(o.name) ?? `Advance: ${o.name ?? "onward"}`) : "";
      if (this.q("[data-goal]").textContent !== text) this.q("[data-goal]").textContent = text;
      return;
    }
    const next = sim.fights.find((f) => f.state !== "clear");
    this.q("[data-goal]").textContent = next ? (next.state === "on" ? `Clear: ${next.name}   (${sim.units.filter((u) => u.alive && u.fight === next).length} left)` : `Advance: ${next.name}${next.entered ? "   (they have not seen you)" : ""}`) : "Reach the extraction point";
  }

  hit(kill) {
    this.markT = kill ? 0.6 : 0.22;
    this.q("[data-mark]").classList.toggle("kill", kill);
  }

  hurt() {
    this.hurtT = Math.min(0.7, this.hurtT + 0.25);
  }

  banner(text, big = false) {
    const b = this.q("[data-banner]");
    b.textContent = text;
    b.className = `banner on${big ? " big" : ""}`;
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => (b.className = "banner"), 2600);
  }

  /** What was just picked up: a card rising over the place, the title and one line per thing, for 3 seconds. */
  pickup(title, lines, at) {
    const card = document.createElement("div");
    card.className = "pickup";
    card.innerHTML = `<b></b>${lines.map(() => "<span></span>").join("")}`;
    card.querySelector("b").textContent = title;
    card.querySelectorAll("span").forEach((el, i) => (el.textContent = lines[i]));
    const stacked = this.root.querySelectorAll(".pickup").length; // a second one in a row sits above the first
    card.style.left = `${at.x}px`;
    card.style.top = `${at.y - stacked * 70}px`;
    this.root.append(card);
    setTimeout(() => card.remove(), 3200);
  }

  toast(text) {
    const t = this.q("[data-toast]");
    t.textContent = text;
    t.classList.add("on");
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove("on"), 1600);
  }

  /** A full screen with a title and text; resolves on a click or a key. */
  show(title, text, go, art = null) {
    const s = this.q("[data-screen]");
    s.style.backgroundImage = art ? `linear-gradient(90deg, #05070bf2 0%, #05070bcc 38%, #05070b22 75%), url("./assets/${art}")` : "";
    s.classList.toggle("painted", Boolean(art));
    s.querySelector("h1").textContent = title;
    s.querySelector(".text").textContent = text;
    s.querySelector(".go").textContent = go;
    s.hidden = false;
    return new Promise((ok) => {
      const done = (e) => {
        if (e.type === "keydown" && !["Enter", "Space"].includes(e.code)) return;
        removeEventListener("keydown", done);
        s.removeEventListener("pointerdown", done);
        s.hidden = true;
        ok();
      };
      setTimeout(() => {
        addEventListener("keydown", done);
        s.addEventListener("pointerdown", done);
      }, 400);
    });
  }

  get screen() {
    return this.q("[data-screen]");
  }
}
