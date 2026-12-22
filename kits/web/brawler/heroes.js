// The heroes a player may choose on the title screen: game.json "heroes" (fighter keys, the default "player" among
// them; factory/pipelines/web_brawler.py checks it). Choosing makes a new game with that hero as the player.

/** @param {{heroes?: string[], player: string}} game @returns {string[]} */
export const heroesOf = (game) => game.heroes ?? [game.player];

/** The hero `dir` steps (1 or -1) round the list from `key`. */
export function nextHero(game, key, dir) {
  const list = heroesOf(game);
  const i = Math.max(0, list.indexOf(key));
  return list[(i + dir + list.length) % list.length];
}

/** Has the player earned game.reward {arm, name, after (the chapter to win)}? won: the chapters won so far. */
export const earned = (game, won) => !!game.reward && won.includes(game.reward.after);

/** The game with every hero carrying the reward, or as it was. */
export function carrying(game, on) {
  if (!on || !game.reward) return game;
  const heroes = heroesOf(game);
  const fighters = Object.fromEntries(Object.entries(game.fighters).map(([k, f]) => [k, heroes.includes(k) ? { ...f, arm: game.reward.arm } : f]));
  return { ...game, fighters };
}

/** The game with `key` as the player; the same game when it already is, or `key` is not a hero. */
export function withHero(game, key) {
  if (key === game.player || !heroesOf(game).includes(key)) return game;
  return { ...game, player: key };
}
