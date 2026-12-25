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
  chain: { name: "雷链", cost: 26, wait: 2.4, damage: 24, hops: 5, far: 5.5 }, spikes: { name: "冰棘", cost: 28, wait: 4, damage: 28, slow: 2.4 },
  blades: { name: "幻剑", cost: 32, wait: 6, damage: 17, many: 8 }, hole: { name: "黑洞", cost: 40, wait: 10, damage: 5, seconds: 2.6, reach: 5.2, end: 55 },
  phoenix: { name: "火凤", cost: 38, wait: 9, damage: 52 }, star: { name: "陨星", cost: 44, wait: 11, damage: 95 },
  still: { name: "时停", cost: 45, wait: 18, seconds: 3.4 },
};
/** What each is made of: decides what happens when two meet on one body. */
export const ELEMENT = { fire: "fire", phoenix: "fire", star: "fire", frost: "ice", spikes: "ice", chain: "volt", venom: "venom" };
export const SPELL_TEXT = {
  fire: "五发火弹扇形飞出，落地爆开", frost: "一道寒潮贴地冲出，冻慢敌人", venom: "穿透一切的毒矛，留下毒迹", whirl: "转身一斩，扫开四周",
  chain: "闪电在敌人之间跳五次。脚下有水会多跳两次", spikes: "冰晶一排排破土而出，把人顶起来", blades: "八把光剑绕身一圈，再各自飞向敌人", hole: "把周围的一切吸进去，再炸开",
  phoenix: "火鸟从身后掠过战场，烧穿一条路", star: "天上砸下陨星，一大三小", still: "时间停住三秒，只有你能动",
};
/** The great one: filled by hurting foes, not by mana. */
export const GREAT = { name: "钟鸣", damage: 46, tolls: 3, full: 100, text: "召来大钟，连敲三声" };
export const FIRST = ["fire", "frost", "venom", "whirl"];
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
