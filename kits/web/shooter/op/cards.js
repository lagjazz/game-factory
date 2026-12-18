// Intel cards: before a sortie the player picks one of three. Each changes the risk AND the reward of the sortie,
// never only a number in the player's favour (docs/ASHFALL_REPLAY_DESIGN.md). Pure: returns new objects.
import { SIGHT } from "../sense.js";

export const CARDS = {
  night: { name: "Night raid", text: "Go in after dark. They see 30% less far; so do you.", risk: 1, reward: 1.3 },
  armour: { name: "Armoured company", text: "A tank holds the last street. Twice the spoils.", risk: 2, reward: 1.8 },
  veterans: { name: "Veteran garrison", text: "Old hands: they aim faster and react sooner. Half again the spoils.", risk: 1, reward: 1.5 },
  alone: { name: "Lone wolf", text: "Your second stays behind: no one covers you. Half again the spoils.", risk: 2, reward: 1.6 },
  airdrop: { name: "Air drop", text: "Start with the rocket launcher and two rockets. Smaller pay.", risk: -1, reward: 0.8 },
  supply: { name: "Supply line", text: "A supply crate in every street. Smaller pay.", risk: -1, reward: 0.85 },
  recon: { name: "Recon photos", text: "No surprises: nothing changes. Ordinary pay.", risk: 0, reward: 1 },
};

/** Three different cards, chosen by the dice. */
export function deal(rnd, n = 3) {
  const ids = Object.keys(CARDS);
  const out = [];
  while (out.length < Math.min(n, ids.length)) {
    const id = ids[Math.floor(rnd() * ids.length)];
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

const enemies = (game) => Object.entries(game.units).filter(([name, u]) => !["player", "ally"].includes(name) && !u.vehicle);
const mapUnits = (game, f) => ({ ...game, units: Object.fromEntries(Object.entries(game.units).map(([n, u]) => [n, enemies(game).some(([e]) => e === n) ? f(u) : u])) });
const fightCells = (brief) => brief.rows.flatMap((row, r) => row.map((cell, c) => ({ cell, r, c }))).filter((x) => x.cell.fight);
const withCell = (brief, r, c, cell) => ({ ...brief, rows: brief.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? cell : x)) : row)) });

/** {game, brief} as the card changes them; lighting when it changes the light. */
export function applyCard(id, { game, brief }) {
  if (id && !CARDS[id]) throw new Error(`no intel card ${id}`);
  let out = { game, brief, lighting: null };
  if (id === "night") out = { ...out, lighting: "night", game: mapUnits(game, (u) => ({ ...u, sight: (u.sight ?? SIGHT.range) * 0.7 })) };
  if (id === "armour" && brief.rows) {
    const last = fightCells(brief).at(-1);
    if (last) out.brief = withCell(brief, last.r, last.c, { ...last.cell, fight: { ...last.cell.fight, tank: (last.cell.fight.tank ?? 0) + 1 } });
  }
  if (id === "veterans") out.game = mapUnits(game, (u) => ({ ...u, skill: Math.min(0.95, (u.skill ?? 0.4) + 0.15), react: Math.max(0.15, (u.react ?? 0.6) - 0.15) }));
  if (id === "alone") out.alone = true;
  if (id === "airdrop" && game.weapons.launcher) out.carry = { weapon: "launcher", rounds: 2 };
  if (id === "supply" && brief.rows) out.brief = { ...brief, rows: brief.rows.map((row) => row.map((c) => (c.fight ? c : { ...c, supply: true }))) };
  return out;
}
