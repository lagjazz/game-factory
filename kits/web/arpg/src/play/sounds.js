// name -> takes. Fetched from the asset library by assets.sh.
const T = (n, c) => Array.from({ length: c }, (_, i) => `./assets/sfx/${n}_${String(i + 1).padStart(2, "0")}.ogg`);
export const SOUNDS = {
  swing: T("whiff_light", 4), whoosh: T("sword_swing", 4), whoosh_big: T("whiff_heavy", 4), hit: T("blade_hit_body", 6), metal: T("blade_hit_metal", 5), armor: T("armor_break", 4), thud: T("thud_deep", 6), hurt: T("gore_hit", 2),
  volt: T("scifi_arc", 3), ice: T("prop_smash", 4), drain: T("scifi_drain", 1), fall_star: T("jet_flyby", 2),
  fall: T("body_fall", 3), dodge: T("slide_whoosh", 4), step: T("footstep_stone", 6), rise: T("debris_fall", 3), boom: T("war_boom", 5), roar: T("boss_braam", 1), cast: T("ki_fire", 1), fire: T("missile_launch", 3), frost: T("slide_whoosh", 4), venom: T("whiff_heavy", 4),
  soul: T("ki_blast", 1), fizzle: T("whiff_light", 4), heal: T("style_up", 3), bell: T("church_bell", 2), gong: T("temple_gong", 2), deny: T("ui_deny", 1), burning: T("campfire", 1), ambience: T("wind_storm", 1),
};
