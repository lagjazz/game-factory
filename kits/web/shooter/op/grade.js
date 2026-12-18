// The extraction grade: why one more go could be better. Five parts, each shown on the debrief screen.

export const XP = { S: 5, A: 4, B: 3, C: 2, D: 1, "-": 1 }; // experience each soldier sent earns
export const SPOILS = { S: 6, A: 5, B: 4, C: 3, D: 2, "-": 0 }; // parts, before the card and the threat
const WEIGHT = { time: 25, accuracy: 25, health: 25, ally: 15, intel: 10 };
const clamp = (v) => Math.max(0, Math.min(1, v));

/** {won, seconds, par, shots, hits, hurt, hp, allyAlive, intel} -> {score 0..100, letter S..D or "-", parts}. */
export function grade({ won, seconds = 0, par = 600, shots = 0, hits = 0, hurt = 0, hp = 100, allyAlive = false, intel = false }) {
  const share = {
    time: clamp(1.5 - seconds / par), // at par or faster than two thirds of it: most of the points
    accuracy: clamp((shots ? hits / shots : 0) / 0.45), // 45% of rounds on target is a perfect hand
    health: clamp(1 - hurt / (hp * 2)), // the damage taken over the whole sortie, against two lives' worth
    ally: allyAlive ? 1 : 0,
    intel: intel ? 1 : 0,
  };
  const parts = Object.fromEntries(Object.entries(share).map(([k, v]) => [k, Math.round(v * WEIGHT[k])]));
  const score = Object.values(parts).reduce((a, b) => a + b, 0);
  if (!won) return { score, letter: "-", parts };
  const letter = score >= 85 ? "S" : score >= 70 ? "A" : score >= 55 ? "B" : score >= 40 ? "C" : "D";
  return { score, letter, parts };
}
