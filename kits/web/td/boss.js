// Bosses: one big enemy in the middle of a wave, with room on the road around it, that may mend itself and call escorts.
// game.json: enemies.X.boss = {regen, escort: {enemy, every, count}, room}; waves[i].boss = "X" or {enemy: "X", hp: 1.5}

const ROOM = 3; // seconds of road kept clear before and after a boss

// the boss of a wave, written either way, or null
export function bossOf(game, wave) {
  const b = game.waves[wave]?.boss;
  if (!b) return null;
  return typeof b === "string" ? { enemy: b } : { ...b };
}

// a wave's spawn list with the boss in the middle; whoever was due near it comes later instead
export function withBoss(list, boss, def, road) {
  if (!boss) return list;
  const room = def.boss?.room ?? ROOM;
  const times = list.map((e) => e.at);
  const mid = times.length ? (Math.min(...times) + Math.max(...times)) / 2 : 0;
  const out = list.map((e) => (e.at >= mid - room ? { ...e, at: e.at + 2 * room } : e));
  out.push({ at: mid, g: { enemy: boss.enemy, hp: boss.hp ?? 1, boss: true }, road });
  return out;
}

// metres a ground enemy keeps behind a boss on the same road
export const gapBehind = (boss) => 3 + (boss.def.size ?? 1) * 1.5;

// how fast an enemy may go: nobody drives up into the back of a living boss
export function speedOf(e, bosses) {
  let v = e.def.speed;
  if (e.def.air || e.boss) return v;
  for (const b of bosses) if (b.route === e.route && b.d > e.d && b.d - e.d < gapBehind(b)) v = Math.min(v, b.def.speed * 0.95);
  return v;
}

// a boss's own turn: mend, and now and then drop escorts just behind itself
export function bossTurn(sim, b, step) {
  const { regen, escort } = b.def.boss ?? {};
  if (regen) b.hp = Math.min(b.max, b.hp + b.max * regen * step);
  if (!escort) return;
  b.escortDue = (b.escortDue ?? escort.every) - step;
  if (b.escortDue > 0) return;
  b.escortDue = escort.every;
  for (let i = 0; i < escort.count; i++) {
    const e = sim.spawn({ g: { enemy: escort.enemy }, road: b.road });
    e.escort = true;
    e.d = Math.max(0, b.d - gapBehind(b) - 0.5 - i * 1.2);
    Object.assign(e, e.route.at(e.d, e.side));
    sim.waveSize += 1;
  }
}
