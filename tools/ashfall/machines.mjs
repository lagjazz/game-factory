// The machines of Ashfall's second half (levels 10 to 19): who they are, what they carry, their bosses, what one finds.
// tools/ashfall/works.mjs writes them into game.json.
const GUN = (n) => `lib:guns/${n}.glb`;
const TEAL = [0.5, 3.6, 4.4];
const VIOLET = [3.0, 0.9, 5.0];
const EMBER = [6.0, 1.9, 0.35];
const gun = (name, damage, rate, spread, range, speed, model, more = {}) => ({ name, damage, rate, spread, range, speed, ...(model ? { model: GUN(model) } : {}), ...more });

export const WEAPONS = {
  // found
  plasma: gun("Plasma rifle", 34, 5.5, [0.8, 4], 36, 48, "assault_rifle_12", { bloom: 0.5, recover: 9, mag: 28, ammo: 196, reload: 1.9, laser: 3, glow: TEAL }),
  arc: gun("Arc gun", 30, 3.2, [2, 5], 17, 85, "automatic_gun_3", { bloom: 0.4, recover: 8, mag: 18, ammo: 126, reload: 2.0, chain: 3, laser: 2, glow: VIOLET }),
  // the machines one climbs into, the guns that stand on the map
  walker_gun: gun("Walker cannon", 30, 9, [0.8, 3], 40, 80, null, { bloom: 0.15, recover: 9, laser: 5 }),
  walker_shells: gun("Walker shells", 0, 1.1, [0.4, 1], 40, 45, null, { splash: 3.2, blast: 150, pierce: true, laser: 6 }),
  heavygun: gun("Heavy gun", 38, 9, [0.8, 3], 46, 90, "mp_hmg_m2hb", { bloom: 0.12, recover: 8, laser: 6 }),
  sentry_gun: gun("Sentry gun", 13, 8, [1.5, 4], 26, 70, null, { bloom: 0.2, recover: 8 }),
  // theirs
  e_plasma: gun("Pulse rifle", 5.5, 3.6, [2.5, 7], 28, 27, "assault_rifle_12", { bloom: 0.6, recover: 6, mag: 24, reload: 2.4, glow: TEAL }),
  e_lance: gun("Lance", 30, 0.4, [0, 0.2], 50, 150, "sniper_rifle_6", { mag: 5, reload: 3.0, laser: 45, through: true, glow: TEAL }),
  e_globe: gun("Globe thrower", 0, 0.45, [1.5, 3], 24, 18, "rocket_launcher_2", { mag: 4, reload: 4.0, arc: true, splash: 2.3, blast: 26, glow: VIOLET }),
  e_sting: gun("Stinger", 2.6, 6, [3, 8], 22, 34, null, { bloom: 0.5, recover: 7, glow: TEAL }),
  e_repeater: gun("Repeater", 2.4, 10, [3, 7], 26, 42, null, { bloom: 0.2, recover: 8, glow: EMBER }),
  b_repeater: gun("Heavy repeater", 2.6, 12, [3, 8], 34, 44, null, { bloom: 0.2, recover: 8, glow: EMBER }),
  b_globes: gun("Globes", 0, 0.5, [2, 3], 26, 18, null, { pellets: 3, arc: true, splash: 2.3, blast: 26, glow: VIOLET }),
  b_fire: gun("Slag thrower", 0.9, 15, [4, 8], 10, 17, null, { burn: 7 }),
  b_bolts: gun("Star bolts", 5.5, 5, [2, 9], 38, 24, null, { bloom: 0.5, recover: 6, glow: [5.5, 4.0, 1.4] }),
};

const man = (name, hp, speed, weapon, char, more = {}) => ({ name, hp, speed, weapon, char, machine: true, ...more });
const mech = (name, hp, speed, weapon, model, more = {}) => ({ name, hp, speed, ...(weapon ? { weapon } : {}), mech: model, vehicle: true, nimble: true, machine: true, ...more });
const add = (below, unit, count) => ({ below, unit, count });

export const UNITS = {
  synth: man("Synth", 58, 3.1, "e_plasma", "synth", { skill: 0.4, react: 0.5 }),
  synth_lancer: man("Lancer", 52, 2.8, "e_lance", "synth_dark", { role: "sniper", lock: 1.3, skill: 0.8, react: 0.4, sight: 30, most: 1 }),
  synth_lobber: man("Lobber", 70, 2.7, "e_globe", "synth_heavy", { role: "grenadier", skill: 0.5, react: 0.5, most: 1 }),
  synth_flicker: man("Flicker", 58, 3.4, "e_plasma", "synth_dark", { role: "blinker", skill: 0.45, react: 0.45, most: 1, arts: [{ kind: "blink", every: 5.5 }] }),
  synth_bulwark: man("Bulwark", 80, 2.3, "e_plasma", "synth_heavy", { role: "shield", shield: 130, close: 5, skill: 0.35, react: 0.6, most: 1 }),
  wasp: mech("Wasp", 30, 3.6, "e_sting", "drone", { role: "drone", fly: 2.8, radius: 0.55, height: 0.7, keep: [7, 10], skill: 0.35, react: 0.5, most: 2 }),
  stalker: mech("Stalker", 130, 2.6, "e_repeater", "smelter", { role: "rusher", close: 7, radius: 0.6, height: 1.45, muzzle: 1.0, armor: 0.2, skill: 0.4, react: 0.5, most: 1 }),
  sentry: mech("Sentry", 85, 0, "e_repeater", "smelter", { role: "sentry", radius: 0.6, height: 1.45, muzzle: 1.0, armor: 0.2, skill: 0.45, react: 0.4, lock: 0.9, run: 1.5, sight: 20, turn: 140 }),
  node: { name: "Field node", hp: 80, speed: 0, role: "still", node: true, vehicle: true, nimble: true, machine: true, radius: 0.55, height: 2.0 },
  sentry_us: mech("Sentry gun", 160, 0, "sentry_gun", "smelter", { role: "sentry", radius: 0.55, height: 1.45, muzzle: 1.0, skill: 0.75, react: 0.1, lock: 0.15, run: 2.4, sight: 24, turn: 260, tint: [0.5, 1.0, 0.62] }),
  ride_strider: mech("Strider", 650, 3.0, null, "strider", { weapons: ["walker_gun", "walker_shells"], radius: 1.1, height: 3.3, muzzle: 2.0, scale: 0.8, armor: 0.15, turn: 260 }),
  ride_gun: { name: "Heavy gun", hp: 420, speed: 0, weapons: ["heavygun"], vehicle: true, nimble: true, fixed: true, radius: 0.6, height: 1.6, muzzle: 1.15, turn: 200 },

  boss_strider: mech("Gallows", 520, 2.3, "b_repeater", "strider", { role: "exo", weapon2: "mortar", radius: 1.5, height: 3.6, muzzle: 2.3, armor: 0.3, keep: [7, 13], skill: 0.45, react: 0.5, sight: 26, turn: 90, tint: [1.05, 0.72, 0.5],
    arts: [{ kind: "stomp", every: 5, warn: 0.95, r: 4.2, damage: 34, reach: 6 }], boss: { rage: 0.3, adds: [add(0.65, "trooper", 2), add(0.35, "dog", 2)] } }),
  boss_burrower: mech("Trapdoor", 470, 2.6, "b_repeater", "burrower", { role: "exo", weapon2: "b_globes", radius: 1.3, height: 1.7, muzzle: 1.3, armor: 0.25, keep: [6, 12], skill: 0.45, react: 0.5, sight: 26, turn: 120, tint: [2.6, 2.2, 1.7],
    arts: [{ kind: "dive", every: 11, first: 9, under: 2.6, warn: 0.95, r: 3.0, damage: 38 }], boss: { rage: 0.3, adds: [add(0.7, "wasp", 2), add(0.35, "wasp", 2)] } }),
  boss_smelter: mech("Crucible", 560, 2.1, "b_fire", "smelter", { role: "exo", weapon2: "mortar", radius: 1.4, height: 3.0, muzzle: 1.7, scale: 2.1, armor: 0.3, keep: [5, 9], skill: 0.5, react: 0.4, sight: 26, turn: 80, tint: [2.0, 0.85, 0.42],
    arts: [{ kind: "strike", every: 7, warn: 1.15, r: 2.3, damage: 30, n: 5, wide: 4, gap: 0.2, what: "slag" }], boss: { rage: 0.35, adds: [add(0.6, "synth", 2), add(0.3, "stalker", 1)] } }),
  boss_mirage: man("Mirage", 430, 3.3, "e_plasma", "mirage", { role: "blinker", height: 2.1, armor: 0.2, skill: 0.6, react: 0.35, sight: 28,
    arts: [{ kind: "blink", every: 3.6 }, { kind: "strike", every: 6.5, warn: 1.05, r: 2.2, damage: 26, n: 2, wide: 3 }], boss: { rage: 0.35, adds: [add(0.7, "synth_flicker", 1), add(0.4, "synth_flicker", 2)] } }),
  boss_warden: mech("The Warden", 330, 2.4, "b_bolts", "warden", { role: "exo", weapon2: "b_globes", radius: 1.1, height: 3.6, muzzle: 2.2, armor: 0.25, keep: [6, 12], skill: 0.5, react: 0.4, sight: 28, turn: 160,
    arts: [{ kind: "ward" }, { kind: "strike", every: 6, warn: 1.1, r: 2.4, damage: 22, n: 3, wide: 3.5 }], boss: { rage: 0.35, adds: [add(0.55, "synth", 2)] } }),
  boss_hive: mech("Broodcarrier", 760, 4.4, "e_repeater", "drone", { role: "gunship", weapon2: "rockets", fly: 5.0, radius: 1.8, height: 2.2, scale: 3.4, keep: [10, 14], armor: 0.2, skill: 0.45, sight: 30, tint: [0.8, 0.85, 1.1],
    boss: { rage: 0.3, adds: [add(0.85, "wasp", 2), add(0.6, "wasp", 3), add(0.3, "wasp", 3)] } }),
  boss_matron: mech("Rootmother", 540, 2.4, "b_repeater", "burrower", { role: "exo", weapon2: "b_globes", scale: 1.4, radius: 1.7, height: 2.5, muzzle: 1.9, armor: 0.25, keep: [5, 11], skill: 0.5, react: 0.5, sight: 26, turn: 110, tint: [1.3, 3.0, 1.7], grown: true,
    arts: [{ kind: "strike", every: 5.5, warn: 1.1, r: 2.0, damage: 24, n: 6, wide: 5, gap: 0.12, what: "roots" }], boss: { rage: 0.35, adds: [add(0.7, "dog", 2), add(0.4, "wasp", 3)] } }),
  boss_twin_a: mech("Castor", 280, 3.0, "b_repeater", "tracks", { role: "exo", weapon2: "mortar", radius: 1.3, height: 2.2, muzzle: 1.7, armor: 0.3, keep: [6, 11], skill: 0.45, react: 0.4, sight: 28, turn: 120, tint: [2.6, 1.3, 0.7],
    arts: [{ kind: "stomp", every: 6, warn: 0.95, r: 3.4, damage: 28, reach: 5 }], boss: { rage: 0.4 } }),
  boss_twin_b: mech("Pollux", 240, 2.6, "b_bolts", "tracks", { role: "exo", weapon2: "b_globes", radius: 1.3, height: 2.2, muzzle: 1.7, armor: 0.3, keep: [9, 15], skill: 0.5, react: 0.4, sight: 28, turn: 120, tint: [0.9, 1.7, 2.6],
    arts: [{ kind: "strike", every: 6.5, warn: 1.1, r: 2.2, damage: 26, n: 3, wide: 3.5 }], boss: { rage: 0.4, adds: [add(0.5, "synth", 2)] } }),
  boss_goliath: mech("Colossus", 800, 2.1, "b_repeater", "goliath", { role: "exo", weapon2: "rockets", radius: 1.5, height: 5.0, muzzle: 3.4, armor: 0.35, keep: [6, 13], skill: 0.5, react: 0.5, sight: 30, turn: 80,
    arts: [{ kind: "stomp", every: 5.5, warn: 1.05, r: 5.0, damage: 32, reach: 7 }, { kind: "strike", every: 7, warn: 1.2, r: 2.6, damage: 24, n: 4, wide: 4.5, below: 0.7 }], boss: { rage: 0.3, adds: [add(0.7, "synth", 2), add(0.4, "stalker", 1)] } }),
  boss_overmind: { name: "The Overmind", hp: 900, speed: 0, weapon: "b_bolts", weapon2: "b_globes", role: "core", vehicle: true, nimble: true, machine: true, radius: 1.7, height: 3.6, muzzle: 1.7, armor: 0.3, skill: 0.5, sight: 34, turn: 300,
    arts: [{ kind: "beams", n: 2, len: 17, turn: 24, damage: 22, on: 5.5, off: 5 }, { kind: "strike", every: 6, warn: 1.15, r: 2.5, damage: 28, n: 4, wide: 4, below: 0.6 }], boss: { rage: 0.35, adds: [add(0.75, "synth", 3), add(0.5, "synth_flicker", 2), add(0.25, "stalker", 1)] } },
};

export const CHARS = Object.fromEntries(["synth", "synth_dark", "synth_heavy", "mirage"].map((c) => [c, `kits/web/chars/soldier_${c}.json`]));
export const MECHS = Object.fromEntries(["strider", "burrower", "smelter", "warden", "drone", "tracks", "goliath", "lander"].map((m) => [m, `lib:vehicles/mech_${m}.glb`]));
export const ARSENAL = { shotgun: { shotgun: 2, arc: 4, smg: 1, flamer: 1 }, sniper: { rail: 2, plasma: 4, lmg: 1.5, glauncher: 1 } };

const men = (plain, kinds) => ({ trooper: { trooper: plain, ...kinds } });
const synths = (plain, kinds) => ({ synth: { synth: plain, ...kinds } });
const S = { synth_lancer: 1, synth_lobber: 1, synth_flicker: 0.8, synth_bulwark: 1, wasp: 1.4, stalker: 0.7 };
// level by level: who may come, what lies about, what one is given at the start, machines and heavy guns
export const LEVELS = {
  10: { mix: men(12, { breacher: 1, sniper: 1.4, grenadier: 1, medic: 1, drone: 1 }), loot: { medkit: 6, vest: 2, radio: 1 }, drums: 1, gadget: "dome", rides: [{ at: [-22, -34], unit: "ride_gun", yaw: 0 }] },
  11: { mix: men(15, { breacher: 1.6, shield: 1.2, flamer: 1, medic: 1, dog: 1.2 }), loot: { medkit: 6, vest: 2, stim: 1 }, drums: 1, gadget: "emp", rides: [] },
  12: { mix: { ...men(12, { breacher: 1, shield: 1, grenadier: 1, flamer: 1.4, medic: 1 }), ...synths(8, { wasp: 1 }) }, loot: { medkit: 7, vest: 2, stim: 1, radio: 1 }, drums: 2, gadget: "sentry", rides: [{ at: [27, 28], unit: "ride_strider", yaw: -90 }] },
  13: { mix: { ...men(12, { sniper: 1, shield: 1, medic: 1, drone: 1 }), ...synths(8, { synth_flicker: 1, wasp: 1 }) }, loot: { medkit: 7, vest: 2, stim: 1 }, drums: 1, gadget: "blink", rides: [] },
  14: { mix: { ...men(10, { sniper: 1, grenadier: 1, shield: 1, medic: 1 }), ...synths(9, S) }, loot: { medkit: 7, vest: 2, radio: 1 }, drums: 0, gadget: "emp", rides: [] },
  15: { mix: { ...men(10, { breacher: 1, sniper: 1, shield: 1, medic: 1, dog: 1 }), ...synths(9, S) }, loot: { medkit: 7, vest: 2, stim: 1, radio: 1 }, drums: 1, gadget: "sentry", rides: [{ at: [20, -13], unit: "ride_gun", yaw: 0 }, { at: [54, -9], unit: "ride_gun", yaw: 60 }] },
  16: { mix: { ...men(10, { flamer: 1, medic: 1, sniper: 1 }), ...synths(9, { ...S, wasp: 2 }) }, loot: { medkit: 7, vest: 2, stim: 1, radio: 1 }, drums: 0, gadget: "dome", rides: [] },
  17: { mix: { ...men(12, { breacher: 1, medic: 1 }), ...synths(12, { synth_flicker: 0.8, synth_bulwark: 0.8, wasp: 1.6, stalker: 0.6 }) }, loot: { medkit: 8, vest: 2, stim: 1, radio: 1 }, drums: 1, gadget: "blink", rides: [] },
  18: { mix: { ...men(10, { sniper: 1 }), ...synths(8, S) }, loot: { medkit: 7, vest: 2, stim: 1, radio: 1 }, drums: 0, gadget: "emp", rides: [{ at: [-24, -30], unit: "ride_gun", yaw: 90 }, { at: [-11, 37], unit: "ride_strider", yaw: 0 }] },
  19: { mix: { ...men(10, {}), ...synths(8, S) }, loot: { medkit: 8, vest: 3, stim: 1, radio: 1 }, drums: 0, gadget: "dome", rides: [{ at: [8, -26], unit: "ride_gun", yaw: 90 }] },
};
