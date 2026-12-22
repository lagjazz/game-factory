// Iron Rift — Main 60Hz First-Person 3D Shooter Runtime (kits/web/fps/main.js).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import "./style.css";
import { FpsAudio } from "./audio.js";
import { FpsInput } from "./input.js";
import { buildTerminal } from "./terminal.js";
import { FpsWeapons } from "./weapons.js";
import { FpsEntities } from "./entities.js";
import { FpsHud } from "./hud.js";
import { CombatJuiceController } from "./juice.js";

export async function run(game, gf, loading) {
  document.title = game.title || "IRON RIFT";
  const stage = document.getElementById("stage");
  const hudRoot = document.getElementById("hud");

  // Renderer with restrained tone mapping to prevent glare in intense sunset combat
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // not PCFSoft: three.js turns that into this at the first shadow, and every shader built before is built again
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  stage.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(78, innerWidth / innerHeight, 0.08, 280);
  scene.add(camera);
  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  // Staged GLB loader: preloads Wave 1 + title + weapons upfront so Wave 1 never stutters;
  // streams later waves in stages and pauses background loading during heavy combat!
  const gltfLoader = new GLTFLoader();
  const modelCache = new Map();
  const pendingLoads = new Map();
  const loadModel = async (key) => {
    if (modelCache.has(key)) return modelCache.get(key);
    const url = game.models?.[key];
    if (!url) return null;
    if (pendingLoads.has(key)) return pendingLoads.get(key);
    const p = gltfLoader
      .loadAsync(url)
      .then((res) => { modelCache.set(key, res.scene); pendingLoads.delete(key); return res.scene; })
      .catch((err) => {
        console.error(`model ${key} (${url}) failed to load: ${err?.message || err}`);
        modelCache.set(key, null); pendingLoads.delete(key); return null;
      });
    pendingLoads.set(key, p);
    return p;
  };

  loading.say("Loading container terminal & weapons");
  const audio = new FpsAudio(game.sounds, game.music);
  const hud = new FpsHud(hudRoot, game, audio);
  const input = new FpsInput(renderer.domElement, hudRoot);
  const terminal = await buildTerminal(scene, renderer, loadModel, game.textures);
  const weapons = new FpsWeapons(scene, camera, audio, game);
  await weapons.loadWeaponModels(loadModel);
  const entities = new FpsEntities(scene, loadModel, audio);
  const juice = new CombatJuiceController(scene, camera, audio, hudRoot);

  // Preload Wave 1 rigged animated character before Title Screen (ZERO Wave 1 stutter!)
  loading.say("Preloading Wave 1 rigged tactical units");
  await entities.preloadChar("wolf_merc");

  // Staged background queue for later waves (paused during heavy combat!)
  const bgQueue = ["boar_merc", "white_robot", "robot_dog", "exo_boss"];
  let bgBusy = false;
  const pumpStagedPreload = () => {
    if (bgBusy || !bgQueue.length) return;
    const activeHostiles = entities.enemies.filter((e) => !e.dead).length;
    if (state.playing && !state.paused && activeHostiles >= 5) return; // pause during heavy combat!
    const nextKey = bgQueue.shift();
    if (!nextKey) return;
    bgBusy = true;
    entities.preloadChar(nextKey).finally(() => { bgBusy = false; });
  };

  const pCfg = game.player || {};
  const PLAYER_DMG_MULT = pCfg.damageMult ?? 1.25; // 1.25x player attack damage multiplier (does NOT affect enemy or self-explosive damage!)
  const BASE_ARMOR_MAX = pCfg.armorMax ?? 150;
  const BASE_ARMOR_REGEN = pCfg.armorRegen ?? 55;
  const ARMOR_DELAY = pCfg.armorDelay ?? 1.0;

  const state = {
    mode: "survival", // "survival" | "ffa"
    playing: false,
    paused: false,
    ended: false,
    pickingAugment: false,
    time: 0,
    hitstop: 0,
    wave: 1,
    totalWaves: game.waves.length,
    hp: pCfg.hp ?? 100,
    hpMax: pCfg.hp ?? 100,
    armor: BASE_ARMOR_MAX,
    armorMax: BASE_ARMOR_MAX,
    lastDamageTime: -10,
    armorWasZero: false,
    armorRecharging: false,
    hurtFlash: 0,
    score: 0,
    kills: 0,
    stylePoints: 0,
    overdriveCharge: 0,
    overdriveTimer: 0,
    augments: { dmgMult: 1, rofMult: 1, armorBonus: 0, armorRegenBonus: 0, magMult: 1, splashMult: 1, speedMult: 1, siphonHp: 0, siphonArmor: 0 },
    augmentCount: 0,
    // Player kinematics
    pos: new THREE.Vector3(0, 1.68, 22),
    vel: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    grounded: true,
    slideTimer: 0,
    slideDir: new THREE.Vector3(),
    crouched: false,
  };

  const resetPlayer = () => {
    state.hp = state.hpMax = pCfg.hp ?? 100;
    state.augments = { dmgMult: 1, rofMult: 1, armorBonus: 0, armorRegenBonus: 0, magMult: 1, splashMult: 1, speedMult: 1, siphonHp: 0, siphonArmor: 0 };
    state.augmentCount = 0;
    state.armorMax = BASE_ARMOR_MAX;
    state.armor = BASE_ARMOR_MAX;
    state.lastDamageTime = -10;
    state.armorWasZero = false;
    state.armorRecharging = false;
    state.hurtFlash = 0;
    state.score = 0;
    state.kills = 0;
    state.stylePoints = 0;
    state.overdriveCharge = 0;
    state.overdriveTimer = 0;
    state.pos.set(0, 1.68, 22);
    state.vel.set(0, 0, 0);
    state.yaw = 0;
    state.pitch = 0;
    state.slideTimer = 0;
    weapons.ammo = [game.weapons.rifle.mag, game.weapons.shotgun.mag, game.weapons.rocket.mag];
    weapons.reserve = [192, 48, 12];
    weapons.grenades = 3;
    weapons.switchSlot(0, 0);
  };

  const addStyle = (pts, label) => {
    state.stylePoints = Math.min(1000, state.stylePoints + pts);
    if (state.overdriveTimer <= 0) state.overdriveCharge = Math.min(100, state.overdriveCharge + pts * 0.28);
    if (label) hud.addStyleCallout(`${label} +${pts}`);
    audio.playWorld("style", 0.32);
  };

  const spawnWave = async (waveNum) => {
    state.spawningWave = true;
    state.wave = waveNum;
    const wDef = game.waves[waveNum - 1];
    // Pre-load all rigged animated characters & models required for THIS wave before spawning (ZERO stutter!)
    const needed = new Set((wDef.enemies || []).map((g) => g.type));
    if (typeof wDef.boss === "string") needed.add(wDef.boss);
    await Promise.all([...needed].map((t) => entities.preloadChar(t)));

    let spIdx = 0;
    for (const grp of wDef.enemies || []) {
      for (let i = 0; i < grp.count; i++) {
        const sp = terminal.spawnPoints[(spIdx++) % terminal.spawnPoints.length];
        await entities.spawnEnemy(grp.type, sp[0] + (Math.random() - 0.5) * 4, sp[1] + (Math.random() - 0.5) * 4, { hpScale: grp.hpScale ?? 1.0 });
      }
    }
    const hasBoss = Boolean(wDef.boss) || (wDef.enemies || []).some((g) => g.type === "exo_boss");
    if (typeof wDef.boss === "string" && !(wDef.enemies || []).some((g) => g.type === wDef.boss)) {
      await entities.spawnEnemy(wDef.boss, 0, -28, { hpScale: 1.0 });
    }
    if (hasBoss) {
      audio.playMusic("boss");
      audio.playWorld("boss", 0.9);
      hud.addKillfeed("WARNING: IRON WARDEN EXOSKELETON DEPLOYED");
    } else {
      audio.playMusic("combat");
    }
    state.spawningWave = false;
  };

  const startFfa = async () => {
    await Promise.all(["wolf_merc", "boar_merc", "white_robot", "robot_dog"].map((t) => loadModel(t)));
    const bots = [
      ["wolf_merc", "Viper-1"],
      ["boar_merc", "Tusk-2"],
      ["wolf_merc", "Kodiak-3"],
      ["white_robot", "Unit-04"],
      ["white_robot", "Unit-05"],
      ["robot_dog", "Hound-06"],
    ];
    for (let i = 0; i < bots.length; i++) {
      const sp = terminal.spawnPoints[i % terminal.spawnPoints.length];
      await entities.spawnEnemy(bots[i][0], sp[0], sp[1], { isBot: true, botName: bots[i][1], hpScale: 0.95 });
    }
    audio.playMusic("combat");
    hud.addKillfeed("6-BOT FREE-FOR-ALL STARTED — FIRST TO 20 KILLS");
  };

  const startGame = async (mode) => {
    state.mode = mode;
    state.ended = false;
    state.paused = false;
    state.pickingAugment = false;
    hud.q("[data-title]").hidden = true;
    hud.q("[data-pause]").hidden = true;
    hud.q("[data-augment]").hidden = true;
    hud.q("[data-end]").hidden = true;
    entities.clear();
    resetPlayer();
    await audio.unlock();
    audio.resetLifecycle();
    audio.startAmbience();
    if (mode === "ffa") await startFfa();
    else await spawnWave(1);
    state.playing = true;
    input.requestLock();
  };

  const togglePause = (forceVal) => {
    if (!state.playing || state.ended || state.pickingAugment) return;
    state.paused = forceVal !== undefined ? forceVal : !state.paused;
    hud.q("[data-pause]").hidden = !state.paused;
    audio.setPaused(state.paused);
    if (state.paused) input.exitLock();
    else input.requestLock();
  };

  const endMatch = (won, summary) => {
    if (state.ended) return;
    state.ended = true;
    state.playing = false;
    input.exitLock();
    audio.enterGameOver(won);
    hud.showEnd(won, summary);
  };

  // Wire UI Buttons & synchronous PointerLock re-acquisition on canvas click
  input.canAutoLock = () => state.playing && !state.paused && !state.ended && !state.pickingAugment;
  hud.el.querySelectorAll("[data-start]").forEach((b) => {
    b.onclick = () => {
      audio.playUi("click", 0.7);
      input.requestLock(); // Request PointerLock synchronously inside user gesture!
      startGame(b.dataset.start);
    };
  });
  hud.q("[data-resume]").onclick = () => { audio.playUi("click", 0.7); togglePause(false); };
  hud.el.querySelectorAll("[data-restart]").forEach((b) => {
    b.onclick = () => { audio.playUi("click", 0.7); startGame(state.mode); };
  });
  hud.el.querySelectorAll("[data-menu]").forEach((b) => {
    b.onclick = () => {
      audio.playUi("click", 0.7);
      state.playing = false; state.paused = false; state.ended = false;
      entities.clear();
      hud.q("[data-pause]").hidden = true;
      hud.q("[data-end]").hidden = true;
      hud.q("[data-title]").hidden = false;
      audio.resetLifecycle();
      audio.playMusic("title");
    };
  });

  // Damage player (enemy damage is NOT multiplied by 1.25x!)
  const applyPlayerDamage = (amount, sourcePos, isSelf = false) => {
    if (!state.playing || state.ended) return;
    // R24 fairness: subtle 25% damage mitigation below 15% HP + 0.24s BGM 620Hz low-pass muffle on hit!
    const lowHpFair = state.armor <= 0 && state.hp <= state.hpMax * 0.15 ? 0.75 : 1.0;
    const dmg = (isSelf ? amount * 0.55 : amount) * lowHpFair;
    state.lastDamageTime = state.time;
    state.hurtFlash = 0.5;
    audio.muffleMusic(240);
    if (sourcePos) {
      const dx = sourcePos.x - state.pos.x;
      const dz = sourcePos.z - state.pos.z;
      const worldAng = Math.atan2(dx, -dz);
      hud.addDamageArc(worldAng - state.yaw);
    }
    if (state.armor > 0) {
      const absorb = Math.min(state.armor, dmg);
      state.armor -= absorb;
      const rem = dmg - absorb;
      if (state.armor <= 0 && !state.armorWasZero) {
        state.armorWasZero = true;
        audio.playWorld("armor_break", 0.85);
        hud.flashArmor(true);
      }
      if (rem > 0) state.hp -= rem;
    } else {
      state.hp -= dmg;
    }
    audio.playWorld("hurt", 0.5);
    if (state.hp <= 0) {
      state.hp = 0;
      endMatch(false, `Reached Wave ${state.wave} · ${state.kills} Kills · Score ${state.score}`);
    }
  };

  // Player Kill reward handler (style rank + siphon + score + FFA win check)
  const onPlayerKill = (ent, zone) => {
    state.kills += 1;
    state.score += ent.isBoss ? 1500 : 120;
    state.hitstop = ent.isBoss ? 0.08 : 0.032;
    if (state.augments.siphonHp > 0) state.hp = Math.min(state.hpMax, state.hp + state.augments.siphonHp);
    if (state.augments.siphonArmor > 0) state.armor = Math.min(state.armorMax, state.armor + state.augments.siphonArmor);

    if (zone === "head") {
      addStyle(90, "HEADSHOT KILL");
      if (state.overdriveTimer <= 0) state.overdriveCharge = Math.min(100, state.overdriveCharge + 14);
    } else if (zone === "weak") {
      addStyle(50, "WEAK POINT");
    }
    if (state.slideTimer > 0) addStyle(45, "SLIDE KILL");
    if (!state.grounded) addStyle(40, "AIRBORNE KILL");
    if (state.time - weapons.lastSwapTime < 1.8) addStyle(30, "QUICK SWAP");
    addStyle(25, null);
    hud.addKillfeed(`YOU eliminated ${ent.name}${zone === "head" ? " [HEADSHOT]" : zone === "weak" ? " [WEAK POINT]" : ""}`);
    hud.burstHudParticles(18, "#ffaa3b");

    if (state.mode === "ffa" && state.kills >= 20) {
      endMatch(true, `FREE-FOR-ALL CHAMPION · 20 Kills · Score ${state.score}`);
    }
  };

  // Splash damage handler for player rockets & grenades (1.25x on enemies, NOT on self!)
  const handlePlayerExplosion = (center, radius, baseDamage) => {
    for (const e of entities.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - center.x, e.z - center.z);
      if (d <= radius) {
        const falloff = 1 - (d / radius) * 0.55;
        const dmg = baseDamage * PLAYER_DMG_MULT * state.augments.dmgMult * falloff;
        const res = entities.damageEnemy(e, dmg, "body", "YOU", onPlayerKill);
        juice.triggerHit({
          tier: res.killed ? "crit_finisher" : "heavy",
          point: new THREE.Vector3(e.x, e.def.height * 0.55, e.z),
          enemy: e,
          dmg: res.dmg,
          zone: "body",
          killed: res.killed,
        });
        hud.flashHit(true, false);
      }
    }
    const selfDist = Math.hypot(state.pos.x - center.x, state.pos.z - center.z);
    if (selfDist < radius * 0.85) {
      applyPlayerDamage(baseDamage * 0.25 * (1 - selfDist / radius), center, true);
    }
  };

  // Fire current weapon
  const tryFire = () => {
    if (weapons.cooldown > 0 || weapons.reloadTimer > 0 || weapons.swapTimer > 0) return;
    const key = weapons.slotKeys[weapons.slot];
    const wCfg = game.weapons[key];
    const over = state.overdriveTimer > 0;
    if (!over && weapons.ammo[weapons.slot] <= 0) {
      weapons.startReload(state.augments);
      return;
    }
    if (!over) weapons.ammo[weapons.slot] -= 1;

    const rofMult = state.augments.rofMult * (over ? 1.45 : 1.0);
    weapons.cooldown = 60 / (wCfg.rpm * rofMult);
    weapons.muzzleTimer = 0.065;
    weapons.recoilZ = key === "shotgun" ? 0.14 : key === "rocket" ? 0.18 : 0.068;
    weapons.recoilPitch = wCfg.recoil ?? (key === "shotgun" ? 0.125 : key === "rocket" ? 0.15 : 0.048);
    state.pitch = Math.min(1.42, state.pitch + (key === "shotgun" ? 0.042 : key === "rocket" ? 0.055 : 0.015));
    // Tactile firing kick on camera trauma + FOV punch spring (makes every trigger pull feel weighty!)
    juice.trauma = Math.min(1.0, juice.trauma + (key === "shotgun" ? 0.34 : key === "rocket" ? 0.52 : 0.12));
    juice.fovOffset += key === "shotgun" ? -2.2 : key === "rocket" ? -3.0 : -0.65;

    const muzzlePos = new THREE.Vector3(weapons.adsBlend > 0.5 ? 0 : 0.18, -0.1, -0.65).applyMatrix4(camera.matrixWorld);
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);

    if (key === "rocket") {
      audio.playWorld("rocket", 0.85);
      weapons.launchRocket(muzzlePos, camDir, wCfg.damage, wCfg.splash * state.augments.splashMult, handlePlayerExplosion);
      return;
    }

    audio.playWorld(key === "shotgun" ? "shotgun" : "rifle", key === "shotgun" ? 0.85 : 0.62);
    weapons.spawnShell(key === "shotgun");

    const pellets = wCfg.pellets || 1;
    const spread = weapons.adsBlend > 0.5
      ? wCfg.adsSpread ?? (key === "shotgun" ? 0.042 : 0.004)
      : wCfg.spread ?? (key === "shotgun" ? 0.068 : 0.022);
    const baseDmg = wCfg.damage * PLAYER_DMG_MULT * state.augments.dmgMult;

    for (let p = 0; p < pellets; p++) {
      const d = camDir.clone();
      d.x += (Math.random() - 0.5) * spread;
      d.y += (Math.random() - 0.5) * spread;
      d.z += (Math.random() - 0.5) * spread;
      d.normalize();

      const hit = entities.raycastHit(camera.position, d, 95);
      const endPt = hit ? hit.point : camera.position.clone().addScaledVector(d, 75);
      weapons.spawnTracer(muzzlePos, endPt, over ? 0xff9428 : 0xffd97d);
      if (hit) {
        const kb = hit.zone === "head" ? 0.55 : key === "shotgun" ? 0.42 : 0.16;
        const knockDir = d.clone();
        const res = entities.damageEnemy(hit.enemy, baseDmg, hit.zone, "YOU", onPlayerKill, knockDir, kb);
        const isHead = hit.zone === "head";
        const crit = hit.zone !== "body";
        const tier = (isHead && res.killed) || (hit.enemy.isBoss && res.killed)
          ? "crit_finisher"
          : isHead || key === "shotgun"
          ? "heavy"
          : crit
          ? "medium"
          : "light";
        juice.triggerHit({
          tier,
          point: hit.point,
          normal: d.clone().negate(),
          enemy: hit.enemy,
          dmg: res.dmg,
          zone: hit.zone,
          killed: res.killed,
        });
        // Crisp high-priority hit-confirm audio routed via UI channel so gunfire NEVER drowns out hit feedback!
        if (isHead) {
          audio.playUi("crit", 0.92);
          audio.playWorld("hit", 0.72, 1.15);
        } else if (crit) {
          audio.playUi("crit", 0.78);
        } else {
          audio.playUi("hit", 0.68);
        }
        hud.flashHit(crit, isHead);
        weapons.spawnImpact(hit.point, d.clone().negate(), hit.enemy.def.weakGlow);
        if (res.killed) break;
      } else if (endPt.y < 0.25) {
        audio.playWorld("concrete", 0.25);
        weapons.spawnImpact(new THREE.Vector3(endPt.x, 0.02, endPt.z), new THREE.Vector3(0, 1, 0), false);
      }
    }
  };

  // Player collision helper
  const resolvePlayerPos = (nx, nz, eyeH) => {
    const r = 0.44;
    let x = Math.max(terminal.bounds.minX, Math.min(terminal.bounds.maxX, nx));
    let z = Math.max(terminal.bounds.minZ, Math.min(terminal.bounds.maxZ, nz));
    for (const c of terminal.colliders) {
      if (state.pos.y - eyeH + 0.35 > c.maxY) continue;
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
        const ox = Math.min(x + r - c.minX, c.maxX - (x - r));
        const oz = Math.min(z + r - c.minZ, c.maxZ - (z - r));
        if (ox < oz) x += x < (c.minX + c.maxX) / 2 ? -ox : ox;
        else z += z < (c.minZ + c.maxZ) / 2 ? -oz : oz;
      }
    }
    return [x, z];
  };

  // Main 60Hz loop
  let prevT = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    gf.frames += 1;
    const rawDt = Math.min(0.05, (now - prevT) / 1000);
    prevT = now;

    const snap = input.sample(rawDt);
    if (snap.pause && state.playing && !state.ended && !state.pickingAugment) togglePause();

    // Update ambient ocean & drizzle even on title screen for a cinematic live backdrop!
    if (!state.paused) terminal.update(rawDt, camera.position);
    pumpStagedPreload();

    if (state.playing && !state.paused && !state.ended && !state.pickingAugment) {
      // Non-symmetric juice update: particles, trauma shake & FOV spring ALWAYS step smoothly!
      const baseFov = THREE.MathUtils.lerp(78, weapons.slot === 0 ? 54 : 64, weapons.adsBlend);
      const jOut = juice.update(rawDt, baseFov);
      const dt = rawDt * jOut.timeScale;
      state.time += dt;
      state.hurtFlash = Math.max(0, state.hurtFlash - dt * 2.2);
      state.stylePoints = Math.max(0, state.stylePoints - dt * 16);

      // Armor recharge: 55/sec (+ augment bonus) after 1.0s without taking damage!
      state.armorMax = BASE_ARMOR_MAX + state.augments.armorBonus;
      const canRegen = state.time - state.lastDamageTime >= ARMOR_DELAY && state.armor < state.armorMax;
      if (canRegen) {
        if (!state.armorRecharging) {
          state.armorRecharging = true;
          audio.playWorld("armor_charge", 0.45);
          hud.flashArmor(false);
        }
        state.armor = Math.min(state.armorMax, state.armor + (BASE_ARMOR_REGEN + state.augments.armorRegenBonus) * dt);
        if (state.armor >= state.armorMax) state.armorWasZero = false;
      } else {
        state.armorRecharging = false;
      }

      // Overdrive activation (8 seconds: faster fire + unlimited ammo!)
      if (snap.overdrive && state.overdriveCharge >= 100 && state.overdriveTimer <= 0) {
        state.overdriveCharge = 0;
        state.overdriveTimer = 8.0;
        audio.playWorld("overdrive", 0.9);
        hud.addStyleCallout("OVERDRIVE ACTIVATED (8s)");
        hud.burstHudParticles(28, "#ffae32");
      }
      if (state.overdriveTimer > 0) state.overdriveTimer = Math.max(0, state.overdriveTimer - dt);

      // Mouse / Gamepad / Touch Look
      state.yaw -= snap.lookDX * 0.0022;
      state.pitch = Math.max(-1.42, Math.min(1.42, state.pitch - snap.lookDY * 0.0022));
      camera.rotation.order = "YXZ";
      camera.rotation.set(state.pitch, state.yaw, state.slideTimer > 0 ? -0.08 : 0);

      // Movement, Sprint, Jump, Slide & Hold-C Crouch
      const fwd = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
      const moveVec = new THREE.Vector3().addScaledVector(fwd, snap.my).addScaledVector(right, snap.mx);
      if (moveVec.lengthSq() > 0.001) moveVec.normalize();

      if (snap.slide && state.grounded && state.slideTimer <= 0 && moveVec.lengthSq() > 0.1) {
        state.slideTimer = 0.58;
        state.slideDir.copy(moveVec);
        audio.playWorld("slide", 0.65);
      }
      if (state.slideTimer > 0) state.slideTimer = Math.max(0, state.slideTimer - dt);
      state.crouched = snap.crouch && state.slideTimer <= 0;

      const baseSpd = state.slideTimer > 0 ? 14.2 : state.crouched ? 4.4 : snap.sprint && snap.my > 0.2 ? 10.6 : 7.6;
      const spd = baseSpd * state.augments.speedMult;
      const dir = state.slideTimer > 0 ? state.slideDir : moveVec;
      const targetEye = state.slideTimer > 0 || state.crouched ? 1.02 : 1.68;

      if (snap.jump && state.grounded) {
        state.vel.y = 7.4 * (1 + (state.augments.speedMult - 1) * 0.5);
        state.grounded = false;
        state.slideTimer = 0;
      }
      state.vel.y -= 20 * dt;
      state.pos.y += state.vel.y * dt;
      if (state.pos.y <= targetEye) {
        state.pos.y = targetEye;
        state.vel.y = 0;
        state.grounded = true;
      }
      const [rx, rz] = resolvePlayerPos(state.pos.x + dir.x * spd * dt, state.pos.z + dir.z * spd * dt, targetEye);
      state.pos.x = rx;
      state.pos.z = rz;
      camera.position.copy(state.pos);
      camera.position.x += jOut.shakeX;
      camera.position.y += jOut.shakeY;

      // Weapon actions
      if (snap.quickSwap) weapons.quickSwitch(state.time);
      if (snap.weaponSlot >= 0) weapons.switchSlot(snap.weaponSlot, state.time);
      if (snap.reload) weapons.startReload(state.augments);
      if (snap.grenade) {
        const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        weapons.throwGrenade(camera.position.clone().addScaledVector(camDir, 0.5), camDir, 130, 6.2 * state.augments.splashMult, handlePlayerExplosion);
      }
      if (snap.melee && weapons.meleeTimer <= 0) {
        weapons.meleeTimer = 0.28;
        audio.playWorld("melee", 0.7);
        const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        const mHit = entities.raycastHit(camera.position, camDir, 3.2);
        if (mHit) {
          entities.damageEnemy(mHit.enemy, 75 * PLAYER_DMG_MULT * state.augments.dmgMult, "body", "YOU", onPlayerKill);
          hud.flashHit(true);
        }
      }
      if (snap.fire) tryFire();

      weapons.update(dt, {
        moving: moveVec.lengthSq() > 0.05 && state.grounded,
        sprinting: snap.sprint,
        sliding: state.slideTimer > 0,
        crouched: state.crouched,
        ads: snap.ads,
        playerPos: state.pos,
        playerYaw: state.yaw,
        overdrive: state.overdriveTimer > 0,
        augments: state.augments,
        colliders: terminal.colliders,
        onRocketHit: (pos) => entities.enemies.some((e) => !e.dead && Math.hypot(e.x - pos.x, e.z - pos.z) < 0.9 && pos.y < e.def.height + 0.3),
      });

      entities.update(dt, {
        playerPos: state.pos,
        playerAlive: state.hp > 0,
        mode: state.mode,
        colliders: terminal.colliders,
        bounds: terminal.bounds,
        spawnPoints: terminal.spawnPoints,
        onPlayerHit: (dmg, from) => applyPlayerDamage(dmg, from, false),
        onBotKill: (killer, victim) => hud.addKillfeed(`${killer} eliminated ${victim}`),
        onPickup: (kind) => {
          audio.playWorld("pickup", 0.55);
          if (kind === "health") state.hp = Math.min(state.hpMax, state.hp + 28);
          else if (kind === "armor") state.armor = Math.min(state.armorMax, state.armor + 45);
          else weapons.addAmmo(0.4);
        },
      });

      // Wave progression & between-wave stackable Augment picker!
      if (state.mode === "survival" && !state.spawningWave && entities.enemies.length === 0) {
        if (state.wave >= state.totalWaves) {
          endMatch(true, `ALL 8 WAVES + IRON WARDEN DEFEATED · ${state.kills} Kills · Score ${state.score}`);
        } else {
          state.pickingAugment = true;
          input.exitLock();
          hud.showAugmentPicker(async (aug) => {
            aug.apply(state.augments);
            state.augmentCount += 1;
            state.armorMax = BASE_ARMOR_MAX + state.augments.armorBonus;
            state.armor = Math.min(state.armorMax, state.armor + 60);
            state.hp = Math.min(state.hpMax, state.hp + 25);
            state.pickingAugment = false;
            await spawnWave(state.wave + 1);
            input.requestLock();
          });
        }
      }

      const boss = entities.enemies.find((e) => e.isBoss && !e.dead) || null;
      hud.update(dt, {
        ...state,
        hostiles: entities.enemies.filter((e) => !e.dead).length,
        ammo: weapons.ammo[weapons.slot],
        reserve: weapons.reserve[weapons.slot],
        grenades: weapons.grenades,
        slot: weapons.slot,
        adsBlend: weapons.adsBlend,
        boss,
      });
    } else if (!state.playing) {
      // Slow cinematic harbor orbit on Title Screen
      const a = now * 0.00012;
      camera.position.set(Math.sin(a) * 28, 8.5, 16 + Math.cos(a) * 14);
      camera.lookAt(0, 3.2, -16);
    }

    renderer.render(scene, camera);
  };

  Object.assign(gf, {
    ready: true,
    state,
    weapons,
    entities,
    audio,
    hud,
    juice,
    startGame,
    togglePause,
    spawnWave,
    endMatch,
  });
  loading.done();
  requestAnimationFrame(loop);

  // Support automated Playwright verification query params (?mode=survival|ffa&wave=1..8&ads=1&slot=0..2)
  const q = new URLSearchParams(location.search);
  if (q.has("autostart")) {
    const mode = q.get("mode") || "survival";
    await startGame(mode);
    if (q.has("wave") && mode === "survival") {
      entities.clear();
      await spawnWave(Number(q.get("wave")));
    }
    if (q.has("slot")) weapons.switchSlot(Number(q.get("slot")), 1);
    if (q.has("ads")) input.mouseDown[2] = true;
    if (q.has("pause")) togglePause(true);
    if (q.has("lowhp")) { state.hp = 22; state.armor = 0; }
  }
}
