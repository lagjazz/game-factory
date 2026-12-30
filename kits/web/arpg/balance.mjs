// node balance.mjs [rounds] [trial] : lets a computer play the three areas with different skill and says how it goes.
import { readFileSync } from "node:fs";
import { bot, Fight, STEP } from "./src/play/fight.js";
import { worldOf } from "./src/play/place.js";
import { AREAS, HERO, FOES, TRIAL } from "./src/play/rules.js";
const chars = Object.fromEntries([HERO, ...Object.values(FOES)].map((d) => [d.char, JSON.parse(readFileSync(new URL(`public/assets/chars/${d.char}.json`, import.meta.url)))]));
const rounds = +(process.argv[2] ?? 12);
if (process.argv[3] === "trial") AREAS.splice(0, AREAS.length, TRIAL);
for (const skill of [0.35, 0.6, 0.85]) {
  const got = AREAS.map(() => ({ won: 0, n: 0, sec: 0, hp: 0, flasks: 0 })), share = { sword: 0, spell: 0 };
  let through = 0, hurt = 0;
  for (let seed = 1; seed <= rounds; seed++) {
    let carry = {};
    for (const [i, area] of AREAS.entries()) {
      const { scene } = JSON.parse(readFileSync(new URL(`public/scenes/${area.scene}.json`, import.meta.url))), sim = new Fight(area, chars, worldOf(scene), [scene.people[0].at[0], -scene.people[0].at[1]], seed * 7 + i, carry);
      if (area.shard && sim.known.length > 4) sim.slots = ["whirl", ...sim.known.filter((k) => k !== "whirl").slice(-3)];
      while (!sim.result && sim.time < 420) { sim.step(bot(sim, skill)); if (sim.phase === "gift") sim.take(sim.offers[seed % 3]); }
      const g = got[i];
      g.n++; g.sec += sim.time; share.sword += sim.share.sword; share.spell += sim.share.spell; hurt += sim.stats.hurt;
      if (sim.result !== "win") break;
      g.won++; g.hp += sim.player.hp / sim.most; g.flasks += sim.flasks; carry = sim.carry();
      if (i === AREAS.length - 1) through++;
    }
  }
  console.log(`skill ${skill}: through ${through}/${rounds}, sword ${Math.round((100 * share.sword) / (share.sword + share.spell))}% of the damage, hurt ${(hurt / rounds).toFixed(1)} times`);
  got.forEach((g, i) => g.n && console.log(`   ${AREAS[i].name}: ${g.won}/${g.n} won, ${(g.sec / g.n).toFixed(0)} s, life left ${g.won ? Math.round((100 * g.hp) / g.won) : 0}%, flasks ${g.won ? (g.flasks / g.won).toFixed(1) : "-"}`));
}
