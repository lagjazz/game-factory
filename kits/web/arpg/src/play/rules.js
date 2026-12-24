// The numbers of the game: who fights, with what, where, and what one can become. Seconds, metres, points of life.
export const HERO = {
  char: "arpg_knight", hp: 120, speed: 5.2, radius: 0.36, mana: 100,
  hurtClips: { left: "hurt_l", right: "hurt_r", back: "hurt_back", front: "hurt" },
  attacks: [{ clip: "attack1", damage: 15, knock: 2.6, hitstop: 0.06 }, { clip: "attack2", damage: 17, knock: 3, hitstop: 0.07 }, { clip: "attack3", damage: 28, knock: 6, hitstop: 0.11, big: true }],
  heavy: { clip: "heavy", damage: 36, knock: 7, hitstop: 0.13, big: true },
};
// begin / release / end: seconds in the casting clip (it is long; only its raising and its blow are played)
export const CASTS = { arpg_knight: { begin: 0.95, release: 1.44, end: 1.95 }, arpg_skeleton: { begin: 1.0, release: 2.15, end: 2.9 }, arpg_demon: { begin: 0.9, release: 2.35, end: 3.4 } };
export const SPELLS = {
  fire: { name: "火雨", cost: 24, wait: 1.2, damage: 17 }, frost: { name: "寒潮", cost: 26, wait: 3, damage: 15, slow: 3 },
  venom: { name: "毒矛", cost: 20, wait: 2, damage: 12, each: 7, seconds: 5 }, whirl: { name: "旋风斩", cost: 30, wait: 2.5, damage: 34, reach: 2.7 },
};
export const FOES = {
  skeleton: { char: "arpg_skeleton", hp: 48, speed: 2.1, radius: 0.36, aggro: 40, cooldown: 1.5, attacks: [{ clip: "attack1", damage: 12, knock: 3 }, { clip: "attack2", damage: 15, knock: 4 }] },
  mage: { char: "arpg_skeleton", hp: 36, speed: 1.8, radius: 0.36, tint: "#7fb4ff", mind: "mage", bolt: 14, wait: 3.4, attacks: [{ clip: "attack2", damage: 9 }] },
  brute: { char: "arpg_brute", hp: 170, speed: 1.9, radius: 0.55, aggro: 40, cooldown: 1.9, poise: 60, scale: 1, attacks: [{ clip: "attack1", damage: 24, knock: 7, hitstop: 0.1, big: true }, { clip: "attack2", damage: 20, knock: 6, big: true }] },
  demon: { char: "arpg_demon", hp: 1700, speed: 2.5, radius: 0.85, poise: 190, boss: "锤魔 巴尔戈", mind: "demon", attacks: [{ clip: "attack1", damage: 30, knock: 9, hitstop: 0.12, slam: true, big: true }, { clip: "attack2", damage: 24, knock: 8, hitstop: 0.1, big: true }] },
};
export const AREAS = [
  { scene: "monastery", name: "修道院之门", text: "钟声停了三天。骸骨从石板下爬了出来。", attackers: 1, tough: 1, waves: [{ skeleton: 3 }, { skeleton: 5, mage: 1 }, { skeleton: 6, mage: 2 }, { skeleton: 4, mage: 1, brute: 1 }] },
  { scene: "drowned", name: "沉没墓园", text: "绿火照着水面，水下还有人在走。", attackers: 2, tough: 1.25, waves: [{ skeleton: 6, mage: 2 }, { skeleton: 4, brute: 2 }, { skeleton: 7, mage: 3 }, { skeleton: 6, mage: 2, brute: 2 }] },
  { scene: "snowaltar", name: "雪顶祭坛", text: "锤声从山顶传来。那就是源头。", attackers: 2, tough: 1.45, waves: [{ skeleton: 7, mage: 2, brute: 1 }, { skeleton: 4, mage: 2, brute: 3 }, { demon: 1 }] },
];
/** What one may choose between two waves; each can be taken more than once. */
export const GIFTS = {
  blade: { name: "利刃", text: "剑的伤害 +20%" }, bone: { name: "铁骨", text: "生命上限 +25，并立刻补上" }, ember: { name: "余烬", text: "火雨多两发，伤害 +15%" },
  winter: { name: "寒冬", text: "冰冻多 1.5 秒，寒潮伤害 +60%" }, plague: { name: "瘟疫", text: "中毒的敌人死去时，毒传给身边的敌人" }, blood: { name: "饮血", text: "每杀一个敌人回 5 点生命" },
  calm: { name: "静心", text: "法力恢复快 60%" }, dance: { name: "狂舞", text: "旋风斩范围 +25%，少耗 8 点法力" }, hunter: { name: "猎手", text: "暴击机会 +15%" }, flask: { name: "药囊", text: "多两瓶药" },
};
export const FLASK = { heal: 50, start: 3 };
export const ORB = { heal: 14, mana: 24, life: 14, pull: 2.4 };
