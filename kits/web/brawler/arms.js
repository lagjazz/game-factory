// Things picked up off the street and swung: a carrying pole, a bamboo punt pole, a bench, a folded umbrella; and the
// spear of one who came with it (fighter "arm"). Armed, a fighter reaches further and hits harder; floored, he lets go,
// and it lies there for the next hand; a few blows landed and it breaks. Pure: sim.js holds them, armory.js draws them.
//
// Where they lie: arena.arms {spots: [[x, y]...], chance (0..1 each spot has one), kinds: [names]}: drawn afresh each game.

/** len: metres the weapon reaches past the fist. uses: blows it lasts. smash floors, swing staggers. */
export const ARMS = {
  pole: { len: 0.95, swing: 58, smash: 100, uses: 7, r: 0.16 },
  bamboo: { len: 1.35, swing: 50, smash: 88, uses: 6, r: 0.15 },
  bench: { len: 0.55, swing: 76, smash: 135, uses: 4, r: 0.26 },
  umbrella: { len: 0.7, swing: 46, smash: 82, uses: 8, r: 0.15 },
  spear: { len: 1.45, swing: 78, smash: 128, uses: Infinity, r: 0.15 },
  blades: { len: 0.66, swing: 54, smash: 96, uses: Infinity, r: 0.17, pair: true, set: "dual" }, // one in each fist, with clips of their own
  // the hero's own, mended (heroes.js carrying): opened by the guard it stops all that comes from the front till it is
  // battered down (umbrella.js), thrusts, and held open in the air it lets the body down slowly
  iron: { len: 0.7, swing: 52, smash: 92, thrust: 84, uses: Infinity, r: 0.16, shield: { arc: 170, breaks: 7, rest: 150 }, glide: 1.7, drift: 3.4, looks: "umbrella" },
};
export const PICK = { reach: 0.95, frames: 16 };
const SEEK = 6.5; // metres a foe will go for one
const CARE = 1.1; // not when the hero stands this near
const CLIPS = { idle: "idle", walk: "walk", walk_back: "walk", run: "run" };

/** The set of clips f uses for this kind: the weapon's own if f was baked with them, else the common ones. */
export function setOf(f, kind) {
  const own = ARMS[kind]?.set;
  return own && f.char.clips[`${own}_swing`] ? own : "arm";
}
const LETS_GO = new Set(["knockdown", "launched", "ko"]);

/** Can this character hold one (its clips were baked with a stick in the hands)? */
export const canArm = (f, kind) => !!f.char.clips[`${setOf(f, kind)}_swing`] && !!f.char.clips[`${setOf(f, kind)}_smash`];

/** The clip a fighter plays for `clip`, with something in its hands. */
export function armedClip(f, clip) {
  const held = f.arm && CLIPS[clip] && `${setOf(f, f.arm.kind)}_${CLIPS[clip]}`;
  return held && f.char.clips[held] ? held : clip;
}

/** The moves of a fighter with `kind` in hand: the weapon's two instead of its punches; the hero keeps kicks,
 *  specials and supers, a foe only what the weapon does, its rushes, and the specials it does with the weapon
 *  ("armed": true on the move: they reach as far as it does). */
export function armedMoves(base, kind, hero, tough = 1, set = "arm", clips = null) {
  const a = ARMS[kind];
  const kept = Object.entries(base).filter(([, m]) => (hero ? !["LP", "HP"].includes(m.input) : m.kind === "special" && (m.armed || (!m.projectile && (m.travel ?? 0) >= 2))));
  const of = (m) => ({ kind: "normal", tip: a.len, strike_r: a.r, armed: true, ...m });
  return {
    arm_swing: of({ clip: `${set}_swing`, input: "LP", damage: Math.round(a.swing * tough), tier: "medium", guard: "high", on_hit: "stun", travel: 0.35, push: 1.3, cancel: hero ? ["normal", "special", "super"] : [] }),
    arm_smash: of({ clip: `${set}_smash`, input: "HP", damage: Math.round(a.smash * tough), tier: "heavy", guard: "overhead", on_hit: "knockdown", travel: 0.7, cancel: hero ? ["super"] : [] }),
    // the stick pushed and the heavy button: a long lunge behind the point
    ...(a.thrust && (!clips || clips[`${set}_thrust`]) ? { arm_thrust: of({ clip: `${set}_thrust`, input: "6HP", damage: Math.round(a.thrust * tough), tier: "heavy", guard: "high", on_hit: "knockdown", travel: 1.5, push: 1.5, name: "Ribbed Thrust 伞骨刺", cancel: hero ? ["special", "super"] : [] }) } : {}),
    ...Object.fromEntries(kept.map(([k, m]) => [k, m.armed ? { ...m, tip: a.len, strike_r: a.r } : m])),
  };
}

const AIM = 0.12; // seconds a pointing clip takes to level the weapon, and to let it back
/** How far (0..1) what f holds is levelled straight ahead: a clip baked with "point" (a thrust). */
export function aimed(f) {
  const row = f.char.clips[f.clip];
  if (!row?.point) return 0;
  const k = Math.max(0, Math.min(1, f.t / AIM, (row.duration - f.t) / AIM));
  return k * k * (3 - 2 * k);
}

/** Which spots have what this game: [{id, kind, x, y, yaw, uses}]. */
export function scatter(spec, rand) {
  const kinds = spec?.kinds ?? [];
  if (!kinds.length) return [];
  return (spec.spots ?? []).flatMap(([x, y], id) => {
    const [lucky, which, yaw] = [rand(), rand(), rand()]; // always three draws, so one spot does not move the others
    if (lucky >= (spec.chance ?? 0.6)) return [];
    const kind = kinds[Math.floor(which * kinds.length)];
    return [{ id: id + 1, kind, x, y, yaw: (yaw - 0.5) * 1.2, uses: ARMS[kind].uses }];
  });
}

/** The nearest thing lying within `reach` of f. */
export function within(list, f, reach) {
  let best = null;
  for (const it of list) {
    const d = Math.hypot(it.x - f.x, it.y - f.y);
    if (d <= reach && (!best || d < best.d)) best = { it, d };
  }
  return best?.it ?? null;
}

/** f lost its footing: does it let go of what it holds? One who came with a weapon keeps it until he is beaten,
 *  the hero for good. */
export const letsGo = (f) => !!f.arm && LETS_GO.has(f.state) && (!f.arm.own || (f.state === "ko" && f.team !== "player"));

/** Where foe f is off to for a weapon, or null: one that lies near, that nobody else is going for. Rolled now and then,
 *  the bolder the likelier. */
export function seek(sim, f) {
  const b = f.memory;
  if (f.arm || f.def.boss || !canArm(f)) return null;
  const hero = sim.player;
  if (b.fetch) {
    const still = sim.arms.find((it) => it.id === b.fetch);
    if (still && Math.hypot(hero.x - still.x, hero.y - still.y) > CARE) return still;
    b.fetch = null;
    return null;
  }
  if (sim.frame < (b.seekAt ?? 0)) return null;
  b.seekAt = sim.frame + 50;
  if (sim.fighters.some((o) => o !== f && o.memory.fetch)) return null;
  const it = within(sim.arms, f, SEEK);
  if (!it || Math.hypot(hero.x - f.x, hero.y - f.y) < 1.6 || sim.rand() > 0.35 + 0.5 * (f.def.ai?.aggro ?? 0.6)) return null;
  b.fetch = it.id;
  return it;
}
