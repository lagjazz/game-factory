// Who and what a level can bring: only their models and guns are fetched and made ready. A game of twenty levels has more
// soldiers, machines and guns than one level needs. Do not edit: change game.json instead.

/** Names of the units a level can bring: its groups, whoever may be drawn in their place, a boss's men, machines to ride. */
export function unitsIn(game) {
  const seen = new Set();
  const add = (name) => {
    if (!name || seen.has(name) || !game.units[name]) return;
    seen.add(name);
    Object.keys(game.mix?.[name] ?? {}).forEach(add);
    (game.units[name].boss?.adds ?? []).forEach((a) => add(a.unit));
  };
  add(game.player?.unit ?? "player");
  (game.allies ?? []).forEach((a) => add(a.unit ?? "ally"));
  for (const f of game.fights ?? []) for (const g of [...(f.groups ?? []), ...(f.later ?? []).flatMap((l) => l.groups)]) add(g.unit);
  for (const s of game.map?.works?.switches ?? []) add(s.ambush?.unit);
  (game.rides ?? []).forEach((r) => add(r.unit));
  if (game.loot?.sentry || (game.gear ?? []).some((g) => g.kind === "sentry")) add("sentry_us");
  return seen;
}

/** Names of the guns those units carry and the level's cases may hold. */
export function weaponsIn(game) {
  const out = new Set();
  for (const name of unitsIn(game)) {
    const u = game.units[name];
    for (const w of [...(u.weapons ?? [u.weapon]), u.weapon2]) if (w) out.add(w);
  }
  for (const p of game.pickups ?? []) for (const w of [p.weapon, ...Object.keys(game.arsenal?.[p.weapon] ?? {})]) out.add(w);
  return out;
}
