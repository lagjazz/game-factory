// Gate for a 3D FPS game: node check.mjs PROJECT SHOTS_DIR -> JSON on the last line.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CHROME, serve } from "../core/serve.mjs";

const [project, shots] = process.argv.slice(2, 4).map((p) => resolve(p));
mkdirSync(shots, { recursive: true });

const problems = [];
// expectations come from this game's own game.json, not from one example game
const game = JSON.parse(readFileSync(join(project, "dist/assets/game.json"), "utf-8"));
const ARMOR_MAX = game.player?.armorMax ?? 150;
const BOSS_WAVE = (() => {
  const i = (game.waves || []).findLastIndex((w) => w.boss || (w.enemies || []).some((g) => g.type === "exo_boss"));
  return i < 0 ? 0 : i + 1;
})();
const checks = {};

async function main() {
  const { chromium } = await import("playwright");
  const server = await serve(join(project, "dist"));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: CHROME });

  const open = async (opts, query = "") => {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(`console: ${m.text().slice(0, 300)}`);
    });
    page.on("pageerror", (e) => problems.push(`pageerror: ${String(e).slice(0, 300)}`));
    page.on("response", (r) => {
      if (r.status() >= 400) problems.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    await page.goto(url + query, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__gf?.ready || window.__gf?.errors?.length, null, { timeout: 60000 })
      .catch(() => problems.push(`timeout loading ${query || "title"}`));
    return { ctx, page };
  };

  const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
  const desktop = { viewport: { width: 1440, height: 810 } };
  const mobileLandscape = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };

  try {
    // 1. Title screen + preloading + favicon + zero errors
    const { ctx: c1, page: p1 } = await open(desktop, "");
    await p1.waitForTimeout(800);
    await shot(p1, "01_title");
    checks.title = await p1.evaluate(() => ({
      ready: !!window.__gf?.ready,
      errors: window.__gf?.errors?.length || 0,
      hasFavicon: !!document.querySelector("link[rel*='icon']"),
      hasTitleBg: !!document.querySelector(".ir-overlay.title-bg"),
    }));
    if (checks.title.errors > 0) problems.push(`title errors: ${checks.title.errors}`);

    // 2. Wave 1 Survival Gameplay + Real Unreal Terminal + Real Rigged Animated Enemies + Real Combat Sounds!
    await p1.click('[data-start="survival"]');
    await p1.waitForTimeout(1400);
    // Stage 2 Wave 1 rigged mercs cleanly in view so we visually verify their skeletal poses & rifles!
    await p1.evaluate(() => {
      const g = window.__gf;
      if (g.entities.enemies[0]) {
        g.entities.enemies[0].x = -3.2; g.entities.enemies[0].z = 11.5;
        g.entities.enemies[0].group.position.set(-3.2, 0, 11.5);
      }
      if (g.entities.enemies[1]) {
        g.entities.enemies[1].x = 3.8; g.entities.enemies[1].z = 10.0;
        g.entities.enemies[1].group.position.set(3.8, 0, 10.0);
      }
    });
    await p1.waitForTimeout(350);
    await shot(p1, "02_wave1_hipfire");
    checks.wave1 = await p1.evaluate(() => {
      const g = window.__gf;
      const e0 = g.entities.enemies[0];
      return {
        playing: g.state.playing,
        wave: g.state.wave,
        hp: g.state.hp,
        armor: g.state.armor,
        armorMax: g.state.armorMax,
        enemies: g.entities.enemies.length,
        riggedClipCount: e0?.clipCount || 0,
        activeAnim: e0?.activeAnimName || "none",
        hasAntiSlide: !!e0?.hasAntiSlide,
        realAudioBuffers: g.audio.buffers.size,
        slot: g.weapons.slot,
        ammo: g.weapons.ammo[0],
      };
    });
    if (checks.wave1.armorMax !== ARMOR_MAX) problems.push(`expected armorMax=${ARMOR_MAX} (game.json player.armorMax), got ${checks.wave1.armorMax}`);
    if (checks.wave1.enemies < 1) problems.push("Wave 1 spawned 0 enemies");
    if (checks.wave1.riggedClipCount < 7) problems.push(`Enemy missing real skeletal AnimationClips (got ${checks.wave1.riggedClipCount})`);
    if (!checks.wave1.hasAntiSlide) problems.push("Enemy missing gf gait/FootLock anti-slide solver");
    if (checks.wave1.realAudioBuffers < 20) problems.push(`Real combat sound buffers too low (got ${checks.wave1.realAudioBuffers})`);

    // 2b. Verify Headshot 2.5x multiplier + Combat Juice + ZERO air-jumping on hurt!
    const hipYBefore = await p1.evaluate(() => {
      const e = window.__gf.entities.enemies[0];
      const hb = e?.bodyObj?.userData?.hipsBone;
      return hb ? hb.position.y : 0;
    });
    checks.headshot = await p1.evaluate(() => {
      const g = window.__gf;
      const e = g.entities.enemies[0];
      if (!e) return { ok: false };
      const hpBefore = e.hp;
      const res = g.entities.damageEnemy(e, 30, "head", "YOU");
      const pt = e.group.position.clone();
      pt.y += e.def.height * 0.88;
      g.juice.triggerHit({ tier: "crit_finisher", point: pt, enemy: e, dmg: res.dmg, zone: "head", killed: res.killed });
      g.hud.flashHit(true, true);
      return {
        ok: res.dmg === 75 && e.localHitstop > 0 && g.juice.sparks.length >= 10 && g.juice.floaters.length >= 1,
        hpBefore,
        dmg: res.dmg,
        localHitstop: e.localHitstop,
        sparks: g.juice.sparks.length,
        floaters: g.juice.floaters.length,
      };
    });
    await p1.waitForTimeout(220);
    const hipYDuringHurt = await p1.evaluate(() => {
      const e = window.__gf.entities.enemies[0];
      const hb = e?.bodyObj?.userData?.hipsBone;
      return hb ? hb.position.y : 0;
    });
    checks.headshot.hipDeltaY = Number(Math.abs(hipYDuringHurt - hipYBefore).toFixed(3));
    if (checks.headshot.hipDeltaY > 0.25) problems.push(`Enemy jumped in air on hit (hipDeltaY=${checks.headshot.hipDeltaY})`);
    await shot(p1, "02b_headshot_juice");
    if (!checks.headshot.ok) problems.push(`Headshot/Juice check failed: ${JSON.stringify(checks.headshot)}`);

    // 3. Right-Click Rifle 3D Red-Dot Optic ADS
    await p1.evaluate(() => { window.__gf.weapons.switchSlot(0, 1); });
    await p1.mouse.down({ button: "right" });
    await p1.waitForTimeout(450);
    await shot(p1, "03_rifle_reddot_ads");
    checks.rifleAds = await p1.evaluate(() => ({
      adsBlend: Number(window.__gf.weapons.adsBlend.toFixed(2)),
      slot: window.__gf.weapons.slot,
    }));
    await p1.mouse.up({ button: "right" });
    await p1.waitForTimeout(250);

    // 4. Shotgun Iron Sights ADS + Rapid Fire while shells remain
    await p1.evaluate(() => { window.__gf.weapons.switchSlot(1, 1); });
    await p1.waitForTimeout(350);
    await p1.mouse.down({ button: "right" });
    await p1.waitForTimeout(400);
    await shot(p1, "04_shotgun_ironsights_ads");
    const ammoBefore = await p1.evaluate(() => window.__gf.weapons.ammo[1]);
    await p1.mouse.down({ button: "left" });
    await p1.waitForTimeout(900);
    await p1.mouse.up({ button: "left" });
    await p1.mouse.up({ button: "right" });
    const ammoAfter = await p1.evaluate(() => window.__gf.weapons.ammo[1]);
    checks.shotgunRapid = { ammoBefore, ammoAfter, shellsFiredIn900ms: ammoBefore - ammoAfter };
    if (checks.shotgunRapid.shellsFiredIn900ms < 2) {
      problems.push(`shotgun too slow: fired ${checks.shotgunRapid.shellsFiredIn900ms} shells in 900ms`);
    }

    // 5. Low HP Sharp Blood-Red Vignette (MUST NOT blur canvas! Pause enemy fire & clear bullets so player stays alive)
    await p1.evaluate(() => {
      window.__gf.entities.enemies.forEach((e) => { e.fireCd = 99; });
      window.__gf.entities.enemyProjectiles.forEach((p) => window.__gf.entities.scene.remove(p.mesh));
      window.__gf.entities.enemyProjectiles.length = 0;
      window.__gf.state.hp = 20;
      window.__gf.state.armor = 0;
    });
    await p1.waitForTimeout(350);
    await shot(p1, "05_lowhp_vignette");
    checks.lowHp = await p1.evaluate(() => {
      const canvas = document.querySelector("canvas");
      const filter = canvas ? getComputedStyle(canvas).filter : "none";
      const vig = document.querySelector("[data-vig]");
      const vigOp = vig ? Number(getComputedStyle(vig).opacity) : 0;
      return { canvasFilter: filter, vignetteOpacity: Number(vigOp.toFixed(2)) };
    });
    if (checks.lowHp.canvasFilter !== "none") {
      problems.push(`canvas has blur/filter at low HP: ${checks.lowHp.canvasFilter}`);
    }
    if (checks.lowHp.vignetteOpacity < 0.25) {
      problems.push(`low HP blood-red vignette not visible (opacity ${checks.lowHp.vignetteOpacity})`);
    }

    // 6. Pause (Esc) Audio Lifecycle Check
    await p1.evaluate(() => window.__gf.togglePause(true));
    await p1.waitForTimeout(300);
    await shot(p1, "06_pause");
    checks.pauseAudio = await p1.evaluate(() => ({
      paused: window.__gf.state.paused,
      audioPaused: window.__gf.audio.paused,
      worldGain: window.__gf.audio.worldGain?.gain?.value ?? -1,
      musicGain: window.__gf.audio.musicGain?.gain?.value ?? -1,
      uiGain: window.__gf.audio.uiGain?.gain?.value ?? -1,
    }));
    if (!checks.pauseAudio.paused || !checks.pauseAudio.audioPaused) {
      problems.push("Pause did not pause audio engine");
    }
    await p1.evaluate(() => window.__gf.togglePause(false));
    await p1.waitForTimeout(250);

    // 7. Boss wave (the last one with the exoskeleton) + Style Rank + Overdrive check; a game with no boss skips the boss part
    await p1.evaluate(async ([wave, armor]) => {
      window.__gf.state.hp = window.__gf.state.hpMax;
      window.__gf.state.armor = armor;
      window.__gf.entities.clear();
      await window.__gf.spawnWave(wave || 1);
    }, [BOSS_WAVE, ARMOR_MAX]);
    await p1.waitForTimeout(700);
    // Stage boss cleanly in front of player (open central lane!) so we inspect model + weak point + boss bar
    await p1.evaluate(() => {
      const g = window.__gf;
      g.weapons.switchSlot(0, 2);
      const boss = g.entities.enemies.find((e) => e.isBoss);
      if (boss) {
        boss.x = 0; boss.z = -10;
        boss.group.position.set(0, 0, -10);
        g.state.pos.set(0, 0, 2);
        g.state.yaw = 0;
        g.state.pitch = 0.03;
      }
      // Also test Style Rank + Overdrive activation (8s faster fire + unlimited ammo!)
      g.state.styleScore = 340;
      g.hud.styleLines.unshift({ text: "AIRBORNE HEADSHOT +120", age: 0 });
      g.state.overdriveCharge = 100;
    });
    await p1.keyboard.press("KeyX");
    await p1.waitForTimeout(350);
    await shot(p1, "07_wave8_boss");
    checks.boss = await p1.evaluate(() => {
      const boss = window.__gf.entities.enemies.find((e) => e.isBoss);
      const bar = document.querySelector("[data-bossbar]");
      return {
        hasBoss: !!boss,
        bossName: boss?.name,
        bossHp: boss?.hp,
        bossPhase: boss?.phase,
        bossClipCount: boss?.clipCount || 0,
        bossAnim: boss?.activeAnimName || "none",
        bossBarVisible: bar ? bar.classList.contains("show") : false,
        overdriveActive: window.__gf.state.overdriveTimer > 0,
      };
    });
    if (BOSS_WAVE && (!checks.boss.hasBoss || !checks.boss.bossBarVisible)) {
      problems.push(`Wave ${BOSS_WAVE} Exoskeleton Boss or Boss Bar missing`);
    }
    if (BOSS_WAVE && checks.boss.bossClipCount < 7) {
      problems.push(`Boss missing real skeletal AnimationClips (got ${checks.boss.bossClipCount})`);
    }
    if (!checks.boss.overdriveActive) {
      problems.push("Overdrive [X] did not activate");
    }

    // 8. Game Over Audio Lifecycle Check
    await p1.evaluate(() => window.__gf.endMatch(false, "TEST DEFEAT"));
    await p1.waitForTimeout(300);
    await shot(p1, "08_gameover");
    checks.gameOver = await p1.evaluate(() => ({
      playing: window.__gf.state.playing,
      musicEnded: window.__gf.audio.currentMusic === null,
      worldMuted: window.__gf.audio.worldMuted,
    }));
    if (!checks.gameOver.musicEnded) problems.push("Game Over did not stop music");

    await c1.close();

    // 9. 6-Bot Offline Free-For-All (FFA) Mode
    const { ctx: c2, page: p2 } = await open(desktop, "?autostart=1&mode=ffa");
    await p2.waitForTimeout(1400);
    await shot(p2, "09_ffa_6bots");
    checks.ffa = await p2.evaluate(() => ({
      mode: window.__gf.state.mode,
      botCount: window.__gf.entities.enemies.filter((e) => e.isBot).length,
      ffaScoreEntries: window.__gf.entities.ffaScores.size,
    }));
    if (checks.ffa.botCount < 6) problems.push(`FFA expected 6 bots, got ${checks.ffa.botCount}`);
    await c2.close();

    // 10. Landscape Mobile Touch Controls (844x390)
    const { ctx: c3, page: p3 } = await open(mobileLandscape, "?autostart=1&mode=survival");
    await p3.waitForTimeout(700);
    await shot(p3, "10_mobile_landscape");
    checks.mobile = await p3.evaluate(() => {
      const pad = document.querySelector(".ir-touch");
      const visible = pad ? getComputedStyle(pad).display !== "none" : false;
      return { touchVisible: visible, width: window.innerWidth, height: window.innerHeight };
    });
    if (!checks.mobile.touchVisible) problems.push("Mobile landscape touch controls hidden");
    await c3.close();
  } finally {
    await browser.close();
    server.close();
  }

  console.log(JSON.stringify({ ok: problems.length === 0, problems, checks }));
  // exit 0 with ok:false: gf web-check reads the problems; a non-zero exit means this script itself broke
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
