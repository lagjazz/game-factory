// Levels: level 1 is game.json itself; each entry of game.levels is a later level that changes only what it names
// (title, intro, lighting, money, lives, rest, map, waves). Winning a level opens the next; the browser remembers.

export const levelCount = (game) => 1 + (game.levels?.length ?? 0);

/** The whole game as level n (1-based) plays it. */
export function levelOf(game, n) {
  const { levels = [], ...first } = game;
  const k = Math.min(Math.max(1, Math.floor(n) || 1), levelCount(game));
  return k === 1 ? first : { ...first, ...levels[k - 2] };
}

const key = (game) => `gf-td:${game.title}:won`;

function read(game, store) {
  try {
    return Number(store?.getItem(key(game))) || 0;
  } catch {
    return 0; // private browsing or a blocked store: play from level 1
  }
}

/** The highest level the player may choose. */
export const reached = (game, store) => Math.min(levelCount(game), read(game, store) + 1);

export function markWon(game, n, store) {
  try {
    if (n > read(game, store)) store?.setItem(key(game), String(n));
  } catch {
    // nothing to keep it in; the next visit starts at level 1 again
  }
}

// A perfect win: the level won without losing one life. It earns a gold star and more money for the next level.
export const PERFECT_BONUS = 0.2;
const starKey = (game) => `gf-td:${game.title}:perfect`;

export const isPerfect = (game, result, lives) => result === "win" && lives >= game.lives;

/** The levels won perfectly, in order. */
export function stars(game, store) {
  try {
    const list = JSON.parse(store?.getItem(starKey(game)) ?? "[]");
    return Array.isArray(list) ? list.filter(Number.isInteger).sort((a, b) => a - b) : [];
  } catch {
    return [];
  }
}

export function markPerfect(game, n, store) {
  try {
    const now = stars(game, store);
    if (!now.includes(n)) store?.setItem(starKey(game), JSON.stringify([...now, n]));
  } catch {
    // nowhere to keep it
  }
}

/** Money at the start of level n: more after a perfect win of the level before. */
export function startMoney(game, n, store) {
  const money = levelOf(game, n).money;
  return stars(game, store).includes(n - 1) ? Math.round(money * (1 + PERFECT_BONUS)) : money;
}
