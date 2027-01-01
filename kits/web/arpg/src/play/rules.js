// The numbers of the game: who fights, with what, where, and what one can become. Seconds, metres, points of life.
export const HERO = {
  char: "arpg_knight", hp: 120, speed: 5.2, radius: 0.36, mana: 100,
  hurtClips: { left: "hurt_l", right: "hurt_r", back: "hurt_back", front: "hurt" },
  attacks: [{ clip: "attack1", damage: 15, knock: 2.6, hitstop: 0.06 }, { clip: "attack2", damage: 17, knock: 3, hitstop: 0.07 }, { clip: "attack3", damage: 28, knock: 6, hitstop: 0.11, big: true }],
  heavy: { clip: "heavy", damage: 36, knock: 7, hitstop: 0.13, big: true },
};
// begin / release / end: seconds in the casting clip (it is long; only its raising and its blow are played)
export const CASTS = { arpg_knight: { begin: 0.95, release: 1.44, end: 1.95 }, arpg_skeleton: { begin: 1.0, release: 2.15, end: 2.9 }, arpg_demon: { begin: 0.9, release: 2.35, end: 3.4 }, arpg_tyrant: { begin: 0.9, release: 2.35, end: 3.3 }, arpg_ringer: { begin: 0.9, release: 2.35, end: 3.2 }, arpg_priest: { begin: 1, release: 2.15, end: 2.9 }, arpg_goldking: { begin: 0.9, release: 2.35, end: 3.2 }, arpg_bishop: { begin: 1, release: 2.15, end: 2.9 } };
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
const HIT = (clip, damage, knock, more) => ({ clip, damage, knock, ...more }), BIG = { big: true, hitstop: 0.1 };
export const FOES = {
  skeleton: { char: "arpg_skeleton", hp: 48, speed: 2.1, radius: 0.36, aggro: 40, cooldown: 1.5, attacks: [HIT("attack1", 12, 3), HIT("attack2", 15, 4)] },
  mage: { char: "arpg_skeleton", hp: 36, speed: 1.8, radius: 0.36, tint: "#7fb4ff", mind: "mage", bolt: 14, wait: 3.4, attacks: [HIT("attack2", 9, 3)] },
  ghoul: { char: "arpg_ghoul", hp: 40, speed: 4.1, radius: 0.36, aggro: 40, cooldown: 1.7, attacks: [HIT("attack1", 11, 3), HIT("attack2", 13, 3), HIT("leap", 16, 5, { far: 4.2 })] },
  wolf: { char: "arpg_wolf", hp: 95, speed: 4.4, radius: 0.55, aggro: 40, cooldown: 1.9, poise: 26, attacks: [HIT("attack1", 17, 5), HIT("attack2", 15, 4), HIT("leap", 22, 7, { far: 5, ...BIG })] },
  orc: { char: "arpg_orc", hp: 110, speed: 3.1, radius: 0.46, aggro: 40, cooldown: 1.8, poise: 34, attacks: [HIT("attack1", 20, 6, BIG), HIT("attack2", 18, 6, BIG)] },
  scale: { char: "arpg_scale", hp: 100, speed: 3.5, radius: 0.44, aggro: 40, cooldown: 1.6, poise: 28, attacks: [HIT("attack1", 18, 5), HIT("attack2", 20, 5, BIG)] },
  priest: { char: "arpg_priest", hp: 80, speed: 1.7, radius: 0.4, mind: "mage", bolt: 17, wait: 3.6, volley: 3, attacks: [HIT("attack1", 16, 5)] },
  brute: { char: "arpg_brute", hp: 170, speed: 1.9, radius: 0.55, aggro: 40, cooldown: 1.9, poise: 60, attacks: [HIT("attack1", 24, 7, BIG), HIT("attack2", 20, 6, BIG)] },
  guard: { char: "arpg_guard", lift: 1.1, hp: 210, speed: 1.9, radius: 0.6, aggro: 40, cooldown: 2, poise: 70, attacks: [HIT("attack1", 27, 8, BIG), HIT("attack2", 22, 6, BIG)] },
  // figures of the OpenGame character library (gcd.sh). leaves: what lies where it fell, slime or a fire that bursts a moment later
  gargoyle: { char: "arpg_gargoyle", hp: 100, speed: 4, radius: 0.46, aggro: 40, cooldown: 1.8, poise: 28, attacks: [HIT("attack1", 17, 5), HIT("attack2", 19, 6, BIG), HIT("leap", 24, 8, { far: 5, slam: "ring", ...BIG })] },
  minotaur: { char: "arpg_minotaur", lift: 2.3, hp: 230, speed: 2.9, radius: 0.6, aggro: 40, cooldown: 2, poise: 75, attacks: [HIT("attack1", 28, 9, { slam: "cracks", ...BIG }), HIT("attack2", 24, 8, BIG)] },
  mushroom: { char: "arpg_mushroom", hp: 62, speed: 2.3, radius: 0.42, aggro: 40, cooldown: 1.7, leaves: "pool", attacks: [HIT("attack1", 14, 4), HIT("attack2", 14, 4)] },
  treant: { char: "arpg_treant", hp: 260, speed: 1.9, radius: 0.65, aggro: 40, cooldown: 2.1, poise: 85, attacks: [HIT("attack1", 27, 8, { slam: "cracks", ...BIG }), HIT("attack2", 23, 8, BIG)] },
  toad: { char: "arpg_toad", hp: 85, speed: 3, radius: 0.48, aggro: 40, cooldown: 1.8, poise: 20, attacks: [HIT("attack1", 15, 5), HIT("attack2", 17, 5), HIT("leap", 21, 7, { far: 5, slam: "ring", ...BIG })] },
  pilgrim: { char: "arpg_pilgrim", lift: 3.8, hp: 78, speed: 3.7, radius: 0.38, aggro: 40, cooldown: 1.3, attacks: [HIT("attack1", 16, 4), HIT("attack2", 18, 5)] },
  salamander: { char: "arpg_salamander", lift: 3.6, hp: 115, speed: 3.3, radius: 0.46, aggro: 40, cooldown: 1.7, poise: 30, leaves: "ember", attacks: [HIT("attack1", 19, 5), HIT("attack2", 20, 6, BIG)] },
  frostgiant: { char: "arpg_frostgiant", lift: 1.6, hp: 300, speed: 2.1, radius: 0.7, aggro: 40, cooldown: 2.2, poise: 95, attacks: [HIT("attack1", 30, 9, { slam: "spikes", ...BIG }), HIT("attack2", 25, 8, BIG)] },
  drake: { char: "arpg_drake", hp: 125, speed: 3.4, radius: 0.46, aggro: 40, cooldown: 1.7, poise: 34, attacks: [HIT("attack1", 20, 5), HIT("attack2", 21, 6, BIG), HIT("leap", 25, 8, { far: 5, ...BIG })] },
  bishop: { char: "arpg_bishop", lift: 3.6, hp: 90, speed: 1.9, radius: 0.4, mind: "mage", bolt: 16, wait: 3.5, volley: 5, attacks: [HIT("attack1", 16, 5)] },
  // the masters. calls: whom they call for help at two thirds and one third of their life; far: what they do from a distance; often: chance of a far one up close
  spider: { char: "arpg_spider", lift: 1, hp: 1600, speed: 2.7, radius: 1.35, poise: 170, boss: "菌林蛛后", mind: "master", near: 3.4, breath: 1.3, calls: ["ghoul", 2], far: ["spit", "spit"], attacks: [HIT("attack1", 22, 6, BIG), HIT("attack2", 28, 8, { slam: "ring", ...BIG }), HIT("attack3", 26, 8, BIG)] },
  goldking: { char: "arpg_goldking", lift: 4, hp: 2050, speed: 2.7, radius: 0.75, poise: 200, boss: "金骨王", mind: "master", near: 3.6, breath: 1.15, calls: ["gargoyle", 2], far: ["souls", "blades", "spears"], attacks: [HIT("attack1", 30, 9, { slam: "cracks", ...BIG }), HIT("attack2", 25, 8, BIG), HIT("attack3", 27, 8, BIG)] },
  demon: { char: "arpg_demon", lift: 1.5, hp: 2450, speed: 2.5, radius: 0.85, poise: 200, boss: "锤魔 巴尔戈", mind: "master", near: 3.1, breath: 1.35, calls: ["orc", 1], far: ["rain", "rain"], attacks: [HIT("attack1", 30, 9, { slam: "cracks", big: true, hitstop: 0.12 }), HIT("attack2", 24, 8, BIG)] },
  alpha: { char: "arpg_wolf", hp: 2450, speed: 5, radius: 0.85, scale: 1.6, tint: "#cfe2ff", poise: 170, boss: "霜狼王", mind: "master", near: 3, breath: 0.95, calls: ["wolf", 1], far: ["leap", "leap", "frost"], attacks: [HIT("attack1", 24, 7, BIG), HIT("attack2", 22, 6, BIG), HIT("leap", 30, 9, { far: 6, slam: "ring", ...BIG })] },
  tyrant: { char: "arpg_tyrant", lift: 1.2, hp: 3000, speed: 2.5, radius: 0.9, poise: 220, boss: "千晶暴君", mind: "master", near: 3.3, breath: 1.2, calls: ["priest", 1], far: ["spikes", "souls", "spikes"], attacks: [HIT("attack1", 32, 9, { slam: "spikes", ...BIG }), HIT("attack2", 26, 8, BIG)] },
  ringer: { char: "arpg_ringer", hp: 3900, speed: 2.7, radius: 0.8, tint: "#8a7a78", ember: true, poise: 230, boss: "敲钟人", mind: "master", near: 3.7, breath: 1.05, calls: ["skeleton", 4], far: ["blades", "phoenix", "stars", "spikes"], attacks: [HIT("attack1", 34, 10, { slam: "cracks", big: true, hitstop: 0.12 }), HIT("attack2", 26, 8, BIG), HIT("attack3", 28, 8, BIG)] },
};
/** The way: each area with its scene, its own foes, a master, and the piece of the bell he keeps: a new spell. */
export const AREAS = [
  { scene: "monastery", name: "修道院之门", text: "钟声停了三天。骸骨从石板下爬了出来。", attackers: 1, tough: 1, shard: "chain", waves: [{ skeleton: 3 }, { skeleton: 5, mage: 1 }, { skeleton: 6, mage: 1 }, { skeleton: 4, bishop: 1, brute: 1 }] },
  { scene: "drowned", name: "沉没墓园", text: "绿火照着水面，水下还有人在走。", attackers: 2, tough: 1.1, shard: "spikes", waves: [{ skeleton: 3, ghoul: 3 }, { toad: 2, ghoul: 3, mage: 1 }, { toad: 2, skeleton: 3, ghoul: 3, brute: 1 }] },
  { scene: "fungi", name: "菌光深林", text: "光越亮的地方，网越密。", attackers: 2, tough: 1.15, shard: "blades", waves: [{ mushroom: 4, ghoul: 2 }, { treant: 1, mushroom: 2, mage: 1 }, { spider: 1 }] },
  { scene: "sands", name: "沙下王陵", text: "沙子退开，露出一条朝下的路。", attackers: 2, tough: 1.2, shard: "phoenix", waves: [{ skeleton: 4, pilgrim: 3 }, { pilgrim: 3, scale: 1, mage: 2 }, { goldking: 1 }] },
  { scene: "foundry", name: "地底熔炉", text: "钟就是在这里被砸碎的。锤声还没有停。", attackers: 2, tough: 1.25, shard: "star", waves: [{ orc: 3, salamander: 1 }, { minotaur: 1, salamander: 2, mage: 1 }, { demon: 1 }] },
  { scene: "snowaltar", name: "雪顶祭坛", text: "狼嚎从四面传来，越来越近。", attackers: 2, tough: 1.3, shard: "still", waves: [{ wolf: 3 }, { frostgiant: 1, wolf: 2, priest: 1 }, { alpha: 1 }] },
  { scene: "crystal", name: "千晶洞窟", text: "每一块晶体里，都有一声没响完的钟。", attackers: 2, tough: 1.38, shard: "hole", waves: [{ drake: 3, priest: 2 }, { guard: 2, drake: 2, priest: 1 }, { tyrant: 1 }] },
  { scene: "belfry", name: "断钟之顶", text: "他还站在那里，等着敲最后一下。", attackers: 2, tough: 1.45, waves: [{ gargoyle: 4, bishop: 1 }, { guard: 1, gargoyle: 2, bishop: 1, minotaur: 1 }, { ringer: 1 }] },
];
/** Not part of the way: ?area=trial shows the newest foes together, for a quick look. */
export const TRIAL = { scene: "sands", name: "试怪场", text: "新来的。先认认脸。", attackers: 2, tough: 0.9, waves: [{ toad: 2, mushroom: 2 }, { treant: 1, pilgrim: 2 }, { salamander: 2, drake: 1 }, { frostgiant: 1, bishop: 1 }] };
export const areaAt = (i) => (i === "trial" ? TRIAL : AREAS[i]);
/** The seven pieces of the bell, in the order they are found: what is read when one is picked up. */
export const SHARDS = {
  chain: "碎片还带着响声。响声里有雷。", spikes: "水底的寒气，全冻在这一片里。", blades: "丝网里挂着八把断剑，都还认得主人。", phoenix: "王冠底下，藏着一片烧红的铜。",
  star: "他砸碎的，是从天上掉下来的铁。", still: "雪停在半空。这一片里，没有时间。", hole: "最后一片是空心的。声音都掉了进去。",
};
export const STORY = {
  title: "七声钟", lead: "山上的钟，是为死人敲的。钟碎了七片，死人就都醒了。",
  end: "钟响了七声。山下的灯，一盏一盏灭了。他们终于睡着了。",
};
/** Every kind that can appear in an area, those a master calls included. */
export const castOf = (area) => { const own = new Set(area.waves.flatMap((w) => Object.keys(w))); for (const k of [...own]) if (FOES[k].calls) own.add(FOES[k].calls[0]); return [...own]; };
/** What one may choose between two waves; each can be taken more than once. */
export const GIFTS = {
  blade: { name: "利刃", text: "剑的伤害 +20%" }, bone: { name: "铁骨", text: "生命上限 +25，并立刻补上" }, ember: { name: "余烬", text: "火雨多两发，伤害 +15%" },
  winter: { name: "寒冬", text: "冰冻多 1.5 秒，寒潮伤害 +60%" }, plague: { name: "瘟疫", text: "中毒的敌人死去时，毒传给身边的敌人" }, blood: { name: "饮血", text: "每杀一个敌人回 5 点生命" },
  calm: { name: "静心", text: "法力恢复快 60%" }, dance: { name: "狂舞", text: "旋风斩范围 +25%，少耗 8 点法力" }, hunter: { name: "猎手", text: "暴击机会 +15%" }, flask: { name: "药囊", text: "多两瓶药" },
};
export const FLASK = { heal: 50, start: 3 };
export const ORB = { heal: 14, mana: 24, life: 14, pull: 2.4 };
