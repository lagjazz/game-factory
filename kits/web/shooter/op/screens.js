// The operation's screens, plain DOM over everything (the loading box too): the war map with the squad, the
// briefing (card, soldiers, gun), and the debrief (grade, spoils, ranks). Each screen resolves with what was chosen.
import "./op.css";
import { CARDS } from "./cards.js";
import { HEAL_COST, openNodes } from "./war.js";
import { fitOnes, pairFor, RANK_NAMES, RANKS, rankOf, SKILLS } from "./squad.js";

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const stars = (n) => "★".repeat(n) + "☆".repeat(Math.max(0, 3 - n));

function layer() {
  const root = document.createElement("div");
  root.className = "op";
  document.body.append(root);
  return root;
}

/** A weapon's name for people. */
const gunName = (game, w) => game.weapons[w]?.name ?? w;

function soldierCard(s, { war, choosing = true }) {
  const rank = rankOf(s.xp);
  const next = RANKS[rank] ?? null;
  const fill = next === null ? 1 : (s.xp - RANKS[rank - 1]) / (next - RANKS[rank - 1]);
  const pair = choosing ? pairFor(s) : null;
  const skills = s.skills.map((k) => `<span class="skill" title="${esc(SKILLS[k].text)}">${esc(SKILLS[k].name)}</span>`).join("");
  return `<div class="soldier${s.wounded ? " hurt" : ""}">
    <div class="who"><b>${esc(s.name)}</b><em>${RANK_NAMES[rank - 1]}</em></div>
    <div class="xp"><i style="width:${Math.round(fill * 100)}%"></i></div>
    <div class="skills">${skills || '<span class="none">no skills yet</span>'}</div>
    ${s.wounded ? `<div class="wound">Wounded: out for ${s.wounded} sortie${s.wounded > 1 ? "s" : ""} ${war.parts >= HEAL_COST ? `<button data-heal="${s.id}">Patch up (${HEAL_COST} parts)</button>` : ""}</div>` : ""}
    ${pair ? `<div class="rankup">Promoted! Choose one:${pair.map((k) => `<button data-skill="${k}" data-who="${s.id}"><b>${esc(SKILLS[k].name)}</b><small>${esc(SKILLS[k].text)}</small></button>`).join("")}</div>` : ""}
  </div>`;
}

/** The war map: resolves {type: "node", id} | {type: "heal", id} | {type: "skill", id, skill} | {type: "reset"}. */
export function warMap(whole, war) {
  const op = whole.operation;
  const open = openNodes(op, war);
  const root = layer();
  const byId = Object.fromEntries(op.nodes.map((n) => [n.id, n]));
  const roads = new Set();
  const lines = op.nodes.flatMap((n) => n.links.filter((l) => byId[l]).map((l) => [n.id, l].sort().join("|"))).filter((k) => !roads.has(k) && roads.add(k));
  const state = (n) => (war.contested[n.id] !== undefined ? "contested" : war.taken.includes(n.id) ? "taken" : open.includes(n.id) ? "open" : "locked");
  const svg = `<svg viewBox="0 0 100 100" class="map">
    <defs><radialGradient id="opfog"><stop offset="0" stop-color="#2b2a24"/><stop offset="1" stop-color="#111"/></radialGradient></defs>
    <rect width="100" height="100" fill="url(#opfog)"/>
    <path d="M0 48 C 20 40, 30 56, 50 50 S 80 40, 100 52" class="river"/>
    ${lines.map((k) => { const [a, b] = k.split("|").map((i) => byId[i]); return `<line x1="${a.at[0]}" y1="${a.at[1]}" x2="${b.at[0]}" y2="${b.at[1]}" class="road ${war.taken.includes(a.id) && war.taken.includes(b.id) ? "held" : ""}"/>`; }).join("")}
    ${op.nodes.map((n) => `<g class="node ${state(n)}${n.final ? " final" : ""}" data-node="${n.id}" transform="translate(${n.at[0]} ${n.at[1]})">
      <circle r="${n.final ? 4.2 : 3.2}"/><text y="${n.final ? 8.5 : 7.5}">${esc(n.name)}</text>
      <text class="threat" y="-5">${stars(n.threat ?? 1)}</text>
      ${war.best[n.id] ? `<text class="best" x="5" y="1">${war.best[n.id].letter}</text>` : ""}
    </g>`).join("")}
  </svg>`;
  const pending = war.squad.some((s) => s.pending);
  root.innerHTML = `<div class="warmap">
    <header><h1>${esc(op.title ?? whole.title)}</h1><p>${esc(op.intro ?? "")}</p></header>
    <div class="board">${svg}<div class="tip" data-tip>${war.done ? "<b>The war is won.</b> Every stronghold is yours." : open.length ? "Click a <b>glowing</b> stronghold to plan a sortie. Red ones are under counter-attack: retake them in time." : "No stronghold can be reached."}</div></div>
    <aside>
      <section><h2>Squad</h2>${war.squad.map((s) => soldierCard(s, { war })).join("")}</section>
      <section class="row"><div><h2>Armory</h2>${war.armory.map((w) => `<span class="gun">${esc(gunName(whole, w))}</span>`).join("")}</div><div><h2>Parts</h2><span class="parts">${war.parts}</span></div></section>
      <section><h2>Reports</h2><ol class="log">${war.log.slice().reverse().map((l) => `<li>${esc(l)}</li>`).join("") || "<li>No sorties yet.</li>"}</ol></section>
      <button class="reset" data-reset>Start a new war</button>
    </aside>
  </div>`;
  const tip = root.querySelector("[data-tip]");
  for (const g of root.querySelectorAll("[data-node]")) {
    const n = byId[g.dataset.node];
    g.addEventListener("pointerenter", () => {
      const reward = [n.reward?.weapon ? `unlocks the ${gunName(whole, n.reward.weapon)}` : null, n.reward?.parts ? `${n.reward.parts} parts` : null, n.final ? "ends the war" : null].filter(Boolean).join(", ");
      tip.innerHTML = `<b>${esc(n.name)}</b> · threat ${stars(n.threat ?? 1)} · ${n.lighting === "night" ? "night" : "dusk"}${reward ? ` · ${esc(reward)}` : ""}${war.best[n.id] ? ` · best ${war.best[n.id].letter}` : ""}${n.final && state(n) === "locked" ? ` · needs ${n.needs ?? 1} neighbours taken` : ""}`;
    });
  }
  return new Promise((done) => {
    const finish = (v) => {
      root.remove();
      done(v);
    };
    root.addEventListener("click", (e) => {
      const node = e.target.closest("[data-node]");
      if (node && open.includes(node.dataset.node) && !pending) return finish({ type: "node", id: node.dataset.node });
      if (node && pending) tip.innerHTML = "<b>Promotions first:</b> choose a skill for each promoted soldier.";
      const heal = e.target.closest("[data-heal]");
      if (heal) return finish({ type: "heal", id: heal.dataset.heal });
      const skill = e.target.closest("[data-skill]");
      if (skill) return finish({ type: "skill", id: skill.dataset.who, skill: skill.dataset.skill });
      if (e.target.closest("[data-reset]") && confirm("Abandon this war and start a new one?")) return finish({ type: "reset" });
    });
  });
}

/** The briefing: resolves {card, leader, second, sidearm} or null (back to the map). */
export function briefing(whole, war, id, cards) {
  const n = whole.operation.nodes.find((x) => x.id === id);
  const fit = fitOnes(war.squad);
  const pick = { card: cards[0], leader: fit[0]?.id, second: fit[1]?.id ?? null, sidearm: war.armory.find((w) => w !== war.armory[0]) ?? war.armory[0] };
  const root = layer();
  const draw = () => {
    const alone = pick.card === "alone";
    root.innerHTML = `<div class="brief">
      <h1>${esc(n.name)}</h1><p class="sub">Threat ${stars(n.threat ?? 1)} · ${n.lighting === "night" ? "night" : "dusk"} · a new map is drawn for this sortie</p>
      <h2>Intel: choose one</h2>
      <div class="cards">${cards.map((c) => `<button class="card${pick.card === c ? " on" : ""}" data-card="${c}"><b>${esc(CARDS[c].name)}</b><span>${esc(CARDS[c].text)}</span><em>${CARDS[c].risk > 0 ? "risk ▲" : CARDS[c].risk < 0 ? "risk ▼" : "risk ="} · spoils ×${CARDS[c].reward}</em></button>`).join("")}</div>
      <div class="pickrow">
        <div><h2>You play</h2>${fit.map((s) => `<button class="who${pick.leader === s.id ? " on" : ""}" data-lead="${s.id}">${esc(s.name)} <small>${RANK_NAMES[rankOf(s.xp) - 1]}${s.skills.length ? " · " + s.skills.map((k) => SKILLS[k].name).join(", ") : ""}</small></button>`).join("")}</div>
        <div><h2>Covering you</h2>${alone ? '<p class="none">Nobody: the card says you go alone.</p>' : fit.filter((s) => s.id !== pick.leader).map((s) => `<button class="who${pick.second === s.id ? " on" : ""}" data-second="${s.id}">${esc(s.name)} <small>${RANK_NAMES[rankOf(s.xp) - 1]}</small></button>`).join("")}</div>
        <div><h2>Second gun</h2>${war.armory.map((w) => `<button class="who${pick.sidearm === w ? " on" : ""}" data-gun="${w}">${esc(gunName(whole, w))}</button>`).join("")}</div>
      </div>
      <div class="actions"><button data-back>Back to the map</button><button class="go" data-go>Deploy</button></div>
    </div>`;
  };
  draw();
  return new Promise((done) => {
    root.addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.card) pick.card = t.dataset.card;
      if (t.dataset.lead) {
        pick.leader = t.dataset.lead;
        if (pick.second === pick.leader) pick.second = fit.find((s) => s.id !== pick.leader)?.id ?? null;
      }
      if (t.dataset.second) pick.second = t.dataset.second;
      if (t.dataset.gun) pick.sidearm = t.dataset.gun;
      if (t.dataset.back !== undefined || t.dataset.go !== undefined) {
        root.remove();
        return done(t.dataset.go !== undefined ? { ...pick, second: pick.card === "alone" ? null : pick.second } : null);
      }
      draw();
    });
  });
}

/** The debrief after a sortie; resolves when the player goes back to the map. */
export function debrief({ node, won, grade, pay, war, before, intel }) {
  const root = layer();
  const LABEL = { time: "Speed", accuracy: "Accuracy", health: "Health kept", ally: "Second alive", intel: "Intel taken" };
  const MAX = { time: 25, accuracy: 25, health: 25, ally: 15, intel: 10 };
  const promoted = war.squad.filter((s) => s.pending > (before.find((b) => b.id === s.id)?.pending ?? 0));
  root.innerHTML = `<div class="debrief">
    <h1>${won ? "Extracted" : "Fell back"} · ${esc(node.name)}</h1>
    <div class="grade g${grade.letter === "-" ? "x" : grade.letter}">${grade.letter === "-" ? "—" : grade.letter}</div>
    <div class="bars">${Object.entries(grade.parts).map(([k, v]) => `<div><span>${LABEL[k]}</span><i><b style="width:${Math.round((v / MAX[k]) * 100)}%"></b></i><em>${v}/${MAX[k]}</em></div>`).join("")}</div>
    <p class="spoils">${won ? `+${pay} parts${intel ? " · the intel paid off" : ""}` : "No ground taken. The leader is wounded."}</p>
    ${promoted.length ? `<p class="promo">Promoted: ${promoted.map((s) => esc(s.name)).join(", ")}. Pick their skills on the war map.</p>` : ""}
    <ol class="log">${war.log.slice(-3).reverse().map((l) => `<li>${esc(l)}</li>`).join("")}</ol>
    <p class="go">Click to return to the war map</p>
  </div>`;
  return new Promise((done) => {
    setTimeout(() => root.addEventListener("click", () => {
      root.remove();
      done();
    }), 400);
  });
}

/** The war is won. */
export function victory(whole, war) {
  const root = layer();
  root.innerHTML = `<div class="debrief"><h1>The front is ours</h1><div class="grade gS">✦</div>
    <p class="spoils">${war.sorties} sorties · ${war.squad.length} soldiers on the roll</p>
    <ol class="log">${war.squad.map((s) => `<li>${esc(s.name)}, ${RANK_NAMES[rankOf(s.xp) - 1]}${s.skills.length ? ": " + s.skills.map((k) => SKILLS[k].name).join(", ") : ""}</li>`).join("")}</ol>
    <p class="go">Click to start a new war</p></div>`;
  return new Promise((done) => setTimeout(() => root.addEventListener("click", () => {
    root.remove();
    done();
  }), 400));
}
