// The squad: soldiers with names, experience and wounds. Each rank brings a choice of two skills that change how
// one plays (reload faster OR carry more grenades), never a plain "+5% damage". Pure: returns new objects.

export const RANKS = [0, 4, 9, 15]; // experience at rank 1, 2, 3, 4
export const RANK_NAMES = ["Private", "Corporal", "Sergeant", "Staff sergeant"];
export const PAIRS = [
  ["quick_hands", "grenadier"], // the choice at rank 2
  ["tough", "ghost"], // rank 3
  ["marksman", "runner"], // rank 4
];
export const SKILLS = {
  quick_hands: { name: "Quick hands", text: "Reloads take 30% less time." },
  grenadier: { name: "Grenadier", text: "Carries two more grenades." },
  tough: { name: "Tough", text: "30 more health: can stay up longer, not hit harder." },
  ghost: { name: "Ghost", text: "Enemies notice you from 25% less far." },
  marksman: { name: "Marksman", text: "Rounds spread 30% less." },
  runner: { name: "Runner", text: "Moves 0.4 m/s faster: the flank is closer." },
};
const FIRST = ["Arlo", "Bex", "Cato", "Dara", "Emil", "Fenn", "Greta", "Hollis", "Ines", "Jory", "Kit", "Lev", "Mara", "Nils", "Oona", "Pike", "Rhea", "Sol", "Tamsin", "Vik"];
const LAST = ["Vance", "Okoro", "Lind", "Marsh", "Quill", "Hale", "Brandt", "Sato", "Reyes", "Ivers", "Dunmore", "Falk", "Achebe", "Rourke", "Penn"];

export const rankOf = (xp) => RANKS.filter((r) => xp >= r).length;
export const fitOnes = (squad) => squad.filter((s) => !s.wounded);

/** A new soldier whose name is not yet in `taken`. */
export function recruit(rnd, taken) {
  for (let i = 0; i < 200; i++) {
    const name = `${FIRST[Math.floor(rnd() * FIRST.length)]} ${LAST[Math.floor(rnd() * LAST.length)]}`;
    if (!taken.includes(name)) return { id: `s${Math.floor(rnd() * 1e9)}`, name, xp: 0, skills: [], pending: 0, wounded: 0, sorties: 0 };
  }
  throw new Error("no free name for a recruit");
}

export function newSquad(rnd, n = 3) {
  const out = [];
  while (out.length < n) out.push(recruit(rnd, out.map((s) => s.name)));
  return out;
}

/** After a sortie: experience (and ranks earned, each a skill to pick), new wounds, or a sortie's rest. */
export function afterSortie(s, { xp = 0, wounded = 0, rested = false }) {
  const rankBefore = rankOf(s.xp);
  const next = { ...s, xp: s.xp + xp, sorties: s.sorties + (rested ? 0 : 1) };
  next.pending = s.pending + Math.max(0, rankOf(next.xp) - rankBefore);
  next.wounded = rested ? Math.max(0, s.wounded - 1) : Math.max(s.wounded, wounded);
  return next;
}

/** The skill pair the soldier chooses from now (or null). */
export const pairFor = (s) => (s.pending ? PAIRS[s.skills.length] ?? null : null);

export function choose(s, skill) {
  const pair = pairFor(s);
  if (!pair || !pair.includes(skill)) throw new Error(`${s.name} cannot take ${skill} now`);
  return { ...s, skills: [...s.skills, skill], pending: s.pending - 1 };
}

const has = (s, k) => Boolean(s?.skills.includes(k));

function skilled(def, weapons, s, names) {
  const d = { ...def, name: s.name };
  const w = { ...weapons };
  if (has(s, "grenadier")) d.grenades = (d.grenades ?? 0) + 2;
  if (has(s, "tough")) d.hp += 30;
  if (has(s, "ghost")) d.stealth = 0.75;
  if (has(s, "runner")) d.speed += 0.4;
  for (const n of names) {
    if (!w[n]) continue;
    if (has(s, "quick_hands") && w[n].reload) w[n] = { ...w[n], reload: +(w[n].reload * 0.7).toFixed(2) };
    if (has(s, "marksman") && w[n].spread) w[n] = { ...w[n], spread: w[n].spread.map((v) => +(v * 0.7).toFixed(2)) };
  }
  return { def: d, weapons: w };
}

/** The game with the leader as the player and the second as the ally (their names and skills). */
export function withSquad(game, leader, second) {
  const theirs = new Set(Object.entries(game.units).filter(([n]) => n !== "player" && n !== "ally").flatMap(([, u]) => [u.weapon, u.weapon2, ...(u.weapons ?? [])]));
  const mine = (u) => (u.weapons ?? [u.weapon]).filter((n) => n && !theirs.has(n));
  const playerGuns = [...new Set([...mine(game.units.player), ...Object.keys(game.weapons).filter((n) => !theirs.has(n) && n !== game.units.ally?.weapon)])];
  const p = skilled(game.units.player, game.weapons, leader, playerGuns);
  let units = { ...game.units, player: p.def };
  let weapons = p.weapons;
  if (game.units.ally && second) {
    const a = skilled(game.units.ally, weapons, second, mine(game.units.ally));
    units = { ...units, ally: a.def };
    weapons = a.weapons;
  }
  return { ...game, units, weapons };
}
