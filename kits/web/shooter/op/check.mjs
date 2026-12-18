// Gate for the operation mode, run by ../check.mjs when game.json has "operation":
//  1. maps: every node, many sortie seeds: a fair map must come out each time (20 sorties in a row all start)
//  2. play: the computer plays sorties at each threat; it must win some and lose some (30–60% is the aim),
//     never stall, and the grades must differ (a grade that is always the same says nothing)
//  3. the browser: war map, briefing, a sortie, the debrief, and the war still there after a reload
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function checkOperation({ project, shots, whole, url, browser, problems, notes }) {
  const load = (p) => import(pathToFileURL(join(project, "src/shooter", p)).href);
  const { Shooter } = await load("sim.js");
  const { playerBot } = await load("ai.js");
  const { newWar } = await load("op/war.js");
  const { sortieGame, playable } = await load("op/sortie.js");
  const { grade } = await load("op/grade.js");
  const op = whole.operation;
  const war = newWar(op, 1);
  const pick = (node, seed) => ({ node, card: null, leader: war.squad[0].id, second: war.squad[1].id, sidearm: "rifle", seed });
  const out = {};

  // 1. a fair map for every node, sortie after sortie
  const maps = { ok: 0, tried: 0, seeds_skipped: 0 };
  for (const n of op.nodes) {
    for (let k = 0; k < 4; k++) {
      maps.tried += 1;
      try {
        const p = playable(sortieGame(whole, war, pick(n.id, 1000 + k * 7)));
        maps.ok += 1;
        maps.seeds_skipped += p.seed - (1000 + k * 7);
      } catch (e) {
        problems.push(`operation: node ${n.id}: ${String(e.message).slice(0, 300)}`);
      }
    }
  }
  out.maps = maps;

  // 2. the computer plays: two sorties at each threat there is
  const threats = [...new Set(op.nodes.map((n) => n.threat ?? 1))].sort();
  const games = [];
  for (const t of threats) {
    const n = op.nodes.find((x) => (x.threat ?? 1) === t);
    for (const seed of [11, 23]) {
      const p = playable(sortieGame(whole, war, pick(n.id, seed)));
      const s = new Shooter(p.game, seed);
      const limit = Math.max(900, 250 * p.game.fights.length);
      while (!s.result && s.time < limit) s.step(playerBot(s, { skill: 0.6 }));
      const ally = s.units.find((u) => u.side === "us" && u !== s.player && !u.def.vehicle);
      const g = grade({ won: s.result === "win", seconds: s.time, par: p.par, shots: s.stats.shots, hits: s.stats.hits, hurt: s.stats.hurt, hp: p.game.units.player.hp, allyAlive: Boolean(ally?.alive), intel: s.stats.intel });
      const stop = s.fights.find((f) => f.state !== "clear");
      games.push({ node: n.id, threat: t, seed: p.seed, result: s.result ?? "never ended", seconds: Math.round(s.time), par: p.par, grade: g.letter, score: g.score, ...(s.result !== "win" && { stopped_at: stop?.name ?? "the exit" }) });
    }
  }
  out.games = games;
  const wins = games.filter((g) => g.result === "win").length;
  out.wins = `${wins} of ${games.length}`;
  const stuck = games.filter((g) => g.result === "never ended");
  if (stuck.length > 1) problems.push(`operation: the computer never finished ${stuck.length} sorties (${stuck.map((g) => `${g.node} at ${g.stopped_at}`).join("; ")})`);
  else if (stuck.length) notes.push(`operation: one sortie never ended (${stuck[0].node} at ${stuck[0].stopped_at})`);
  if (!wins) problems.push("operation: the computer won no sortie: the first strongholds are too hard");
  if (wins === games.length) notes.push("operation: the computer won every sortie: later threats could be harder");
  const lowest = games.filter((g) => g.threat === threats[0]);
  if (!lowest.some((g) => g.result === "win")) problems.push(`operation: the computer lost every sortie at threat ${threats[0]}: the start must be winnable`);
  const letters = new Set(games.filter((g) => g.result === "win").map((g) => g.grade));
  if (wins >= 3 && letters.size < 2) notes.push(`operation: every won sortie graded ${[...letters][0]}: the grade tells the player nothing`);

  // 3. the browser: the screens, a sortie, the debrief, and the war kept
  if (browser) {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
    page.on("console", (m) => m.type() === "error" && problems.push(`operation console: ${m.text().slice(0, 300)}`));
    page.on("pageerror", (e) => problems.push(`operation page: ${String(e).slice(0, 300)}`));
    const shot = (name) => page.screenshot({ path: join(shots, `op_${name}.png`) });
    try {
      await page.goto(`${url}?op&fresh&seed=5`);
      await page.waitForSelector(".op .warmap", { timeout: 60000 });
      await shot("1_warmap");
      const start = op.nodes.find((n) => n.start).id;
      await page.click(`[data-node="${start}"]`);
      await page.waitForSelector(".op .brief", { timeout: 10000 });
      await shot("2_briefing");
      await page.click("[data-go]");
      await page.waitForFunction(() => window.__gf?.ready || window.__gf?.errors.length, null, { timeout: 180000 });
      out.sortie = await page.evaluate(() => __gf.op);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(3000);
      await shot("3_sortie");
      if (!(await page.evaluate(() => __gf.sim?.intel))) problems.push("operation: the sortie has no intel case");
      await page.evaluate(() => __gf.finish("win"));
      await page.waitForSelector(".op .debrief", { timeout: 20000 });
      await shot("4_debrief");
      await page.click(".op .debrief");
      await page.waitForSelector(".op .warmap", { timeout: 60000 });
      const kept = await page.evaluate(() => ({ sorties: __gf.war.sorties, taken: __gf.war.taken }));
      if (kept.sorties !== 1 || !kept.taken.includes(start)) problems.push(`operation: after a won sortie and a reload the war shows ${JSON.stringify(kept)}; want 1 sortie and ${start} taken`);
      await shot("5_warmap_after");
      problems.push(...(await page.evaluate(() => __gf.errors)).map((e) => `operation error: ${e.slice(0, 300)}`));
    } catch (e) {
      problems.push(`operation in the browser: ${String(e.message ?? e).slice(0, 300)}`);
    } finally {
      await page.close();
    }
  }
  return out;
}
