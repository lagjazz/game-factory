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

/** The game with `key` as the player; the same game when it already is, or `key` is not a hero. */
export function withHero(game, key) {
  if (key === game.player || !heroesOf(game).includes(key)) return game;
  return { ...game, player: key };
}
