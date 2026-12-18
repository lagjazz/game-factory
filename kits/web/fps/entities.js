// Rigged & Animated Enemies (Wolf Merc, Boar Merc, White Humanoid Robot, 3-Phase Powered Exoskeleton Boss,
// Turret Robot Dog), 6-Bot Offline Free-For-All (FFA) AI, Weak Points, and Magnetic Kill Drops.
// Humanoids load baked Mixamo-rigged GLBs (./assets/chars/<type>.glb) built by `gf web-char` and play real
// AnimationClips (idle, aim, walk, run, fire, hurt, death) via THREE.AnimationMixer + SkeletonUtils.clone!
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { gaitsOf, phaseAt, plantedAt, timeAt } from "../core/anim/gait.js";
import { FootLock, legsOf, twoBoneIK } from "../core/anim/footlock.js";
import { Inertia } from "../core/anim/inertia.js";

export const ENEMY_DEFS = {
  wolf_merc:   { label: "Wolf Merc",    char: "wolf_merc",   height: 1.85, hp: 105, speed: 4.4, damage: 11, fireRate: 1.15, range: 30, color: 0x3b444c, weakGlow: false },
  boar_merc:   { label: "Boar Heavy",   char: "boar_merc",   height: 1.92, hp: 160, speed: 3.8, damage: 15, fireRate: 1.45, range: 26, color: 0x4f463a, weakGlow: false },
  white_robot: { label: "Android Unit", char: "white_robot", height: 1.90, hp: 140, speed: 4.8, damage: 13, fireRate: 0.95, range: 34, color: 0xdce2e8, weakGlow: true },
  robot_dog:   { label: "Turret Hound", model: "robot_dog",  height: 0.88, hp: 85,  speed: 6.8, damage: 9,  fireRate: 0.65, range: 24, color: 0xc2ccd4, weakGlow: true, isDog: true },
  exo_boss:    { label: "IRON WARDEN",  char: "exo_boss",    height: 2.55, hp: 1450, speed: 3.9, damage: 20, fireRate: 0.85, range: 40, color: 0x483830, weakGlow: true, isBoss: true },
};

export class FpsEntities {
  constructor(scene, loadModel, audio) {
    this.scene = scene;
    this.loadModel = loadModel;
    this.audio = audio;
    this.enemies = [];
    this.drops = [];
    this.enemyProjectiles = [];
    this.nextId = 1;
    this.ffaScores = new Map();
    this.ffaKillfeed = [];

    this._charLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    this._charCache = new Map();
  }

  async preloadChar(type) {
    const def = ENEMY_DEFS[type];
    if (!def) return null;
    if (def.char) {
      if (this._charCache.has(def.char)) return this._charCache.get(def.char);
      try {
        const gltf = await this._charLoader.loadAsync(`./assets/chars/${def.char}.glb`);
        // Measure exact foot contacts & ground speed directly from each walk/run clip (gf anti-foot-slide standard!)
        gltf.gaits = gaitsOf(gltf);
        gltf.natural = Object.fromEntries(Object.entries(gltf.gaits).map(([k, g]) => [k, g.speed]));
        this._charCache.set(def.char, gltf);
        return gltf;
      } catch {
        this._charCache.set(def.char, null);
        return null;
      }
    }
    if (def.model) return this.loadModel(def.model);
    return null;
  }

  clear() {
    for (const e of this.enemies) {
      if (e.mixer) e.mixer.stopAllAction();
      this.scene.remove(e.group);
    }
    for (const d of this.drops) this.scene.remove(d.mesh);
    for (const p of this.enemyProjectiles) this.scene.remove(p.mesh);
    this.enemies = [];
    this.drops = [];
    this.enemyProjectiles = [];
  }

  _setAnim(e, name, { fade = 0.16, loop = true, timeScale = 1.0 } = {}) {
    if (!e.actions) return;
    const next = e.actions[name] || e.actions.idle || Object.values(e.actions)[0];
    if (!next || (e.activeAction === next && loop)) {
      if (next) next.timeScale = timeScale;
      return;
    }
    const was = e.activeAction;
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.timeScale = timeScale;
    next.play();
    // Phase-matched walk<->run transition using gf gait.js (same foot stays planted!)
    const fromGait = was && e.gaits?.[was.getClip().name];
    const toGait = e.gaits?.[next.getClip().name];
    if (fromGait && toGait) {
      next.time = timeAt(toGait, phaseAt(fromGait, was.time));
    }
    if (was && was !== next) {
      if (e.inertia) {
        was.stop();
        e.inertia.jump();
      } else {
        was.crossFadeTo(next, fade, false);
      }
    }
    e.activeAction = next;
    e.activeAnimName = name;
  }

  async spawnEnemy(type, x, z, opts = {}) {
    const def = ENEMY_DEFS[type] || ENEMY_DEFS.wolf_merc;
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    let bodyObj = null;
    let mixer = null;
    let actions = null;
    let gaits = null;
    let natural = null;
    let legs = null;
    let footLocks = null;
    let inertia = null;
    const flashMats = [];

    if (def.char) {
      const kit = await this.preloadChar(type);
      if (kit && kit.scene) {
        bodyObj = cloneSkinned(kit.scene);
        bodyObj.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            o.frustumCulled = false; // Skinned bounding box is rest-pose only
            if (o.material) {
              o.material = o.material.clone();
              if (o.material.emissive) flashMats.push(o.material);
            }
          }
        });
        g.add(bodyObj);
        mixer = new THREE.AnimationMixer(bodyObj);
        actions = {};
        for (const clip of kit.animations || []) {
          actions[clip.name] = mixer.clipAction(clip);
        }
        gaits = kit.gaits || {};
        natural = kit.natural || {};
        // Wire gf FootLock + twoBoneIK + rotation-only Inertia (moved:[] prevents hip air-jumps!)
        const bones = [];
        bodyObj.traverse((o) => { if (o.isBone) bones.push(o); });
        const hipsBone = bones.find((b) => /Hips$/.test(b.name));
        inertia = bones.length ? new Inertia(bones, { moved: [] }) : null;
        legs = legsOf(bodyObj);
        footLocks = legs ? legs.map(() => new FootLock()) : null;
        bodyObj.userData.hipsBone = hipsBone || null;
      }
    } else if (def.model) {
      const glb = await this.loadModel(def.model);
      if (glb) {
        bodyObj = glb.clone(true);
        const bb = new THREE.Box3().setFromObject(bodyObj);
        const sz = new THREE.Vector3();
        bb.getSize(sz);
        const sc = def.height / Math.max(sz.y, 0.1);
        bodyObj.scale.setScalar(sc);
        const bb2 = new THREE.Box3().setFromObject(bodyObj);
        bodyObj.position.y = -bb2.min.y;
        bodyObj.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        g.add(bodyObj);
      }
    }

    if (!bodyObj) {
      const m = new THREE.Mesh(
        new THREE.CapsuleGeometry(def.isDog ? 0.28 : 0.36, def.height * 0.52, 6, 10),
        new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.65, metalness: 0.35 })
      );
      m.position.y = def.height * 0.5;
      m.castShadow = true;
      bodyObj = m;
      g.add(m);
    }

    // Exposed glowing weak point marker on Robots & 3-Phase Exoskeleton Boss
    let weakMesh = null;
    if (def.weakGlow) {
      const wpGeo = new THREE.SphereGeometry(def.isBoss ? 0.22 : 0.11, 10, 8);
      const wpMat = new THREE.MeshStandardMaterial({
        color: 0xffa632,
        emissive: 0xff6a18,
        emissiveIntensity: 1.8,
        roughness: 0.25,
      });
      weakMesh = new THREE.Mesh(wpGeo, wpMat);
      weakMesh.position.set(0, def.isDog ? def.height * 0.85 : def.height * 0.64, def.isBoss ? 0.42 : 0.26);
      g.add(weakMesh);
    }

    this.scene.add(g);
    const hpScale = opts.hpScale ?? 1.0;
    const maxHp = Math.round(def.hp * hpScale);
    const ent = {
      id: this.nextId++,
      type,
      name: opts.botName || def.label,
      isBot: Boolean(opts.isBot),
      isBoss: Boolean(def.isBoss),
      isDog: Boolean(def.isDog),
      def,
      group: g,
      bodyObj,
      weakMesh,
      mixer,
      actions,
      gaits,
      natural,
      legs,
      footLocks,
      inertia,
      flashMats,
      activeAction: null,
      activeAnimName: "",
      clipCount: actions ? Object.keys(actions).length : 0,
      hasAntiSlide: Boolean(legs && footLocks && gaits && Object.keys(gaits).length > 0),
      localHitstop: 0,
      jitterTimer: 0,
      jitterAmp: 0,
      hitFlashGold: false,
      x,
      z,
      yaw: 0,
      hp: maxHp,
      maxHp,
      phase: 1,
      fireCd: 0.55 + Math.random() * 0.8,
      fireAnimTimer: 0,
      hurtAnimTimer: 0,
      strafeDir: Math.random() < 0.5 ? 1 : -1,
      strafeTimer: 1.2 + Math.random() * 1.5,
      hitFlash: 0,
      animPhase: Math.random() * 6.28,
      dead: false,
      deathTimer: 0,
      respawnPoint: [x, z],
    };

    if (ent.actions) {
      this._setAnim(ent, "idle", { fade: 0.01, loop: true });
      ent.mixer.update(Math.random() * 0.8);
      const hb = ent.bodyObj?.userData?.hipsBone;
      if (hb) ent.hipsRestY = hb.position.y;
    }

    this.enemies.push(ent);
    return ent;
  }

  spawnDrop(x, z) {
    const roll = Math.random();
    const kind = roll < 0.36 ? "health" : roll < 0.70 ? "armor" : "ammo";
    const colors = { health: 0x3ee078, armor: 0x4ab4ff, ammo: 0xffc84a };
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28, 0),
      new THREE.MeshStandardMaterial({ color: colors[kind], emissive: colors[kind], emissiveIntensity: 0.9, roughness: 0.35 })
    );
    mesh.position.set(x, 0.55, z);
    this.scene.add(mesh);
    this.drops.push({ mesh, kind, x, z, age: 0 });
  }

  raycastHit(origin, dir, maxDist = 90) {
    let best = null;
    let bestT = maxDist;
    const tmp = new THREE.Vector3();
    for (const e of this.enemies) {
      if (e.dead) continue;
      const rad = e.isBoss ? 0.85 : e.isDog ? 0.55 : 0.48;
      const headCenter = new THREE.Vector3(e.x, e.def.height * (e.isDog ? 0.72 : 0.88), e.z);
      const tHead = this._raySphere(origin, dir, headCenter, e.isBoss ? 0.42 : 0.28);
      if (tHead !== null && tHead < bestT) {
        bestT = tHead;
        best = { enemy: e, t: tHead, point: origin.clone().addScaledVector(dir, tHead), zone: "head" };
        continue;
      }
      if (e.weakMesh) {
        e.weakMesh.getWorldPosition(tmp);
        const tWeak = this._raySphere(origin, dir, tmp, e.isBoss ? 0.46 : 0.26);
        if (tWeak !== null && tWeak < bestT) {
          bestT = tWeak;
          best = { enemy: e, t: tWeak, point: origin.clone().addScaledVector(dir, tWeak), zone: "weak" };
          continue;
        }
      }
      for (const frac of [0.35, 0.62]) {
        const c = new THREE.Vector3(e.x, e.def.height * frac, e.z);
        const tBody = this._raySphere(origin, dir, c, rad);
        if (tBody !== null && tBody < bestT) {
          bestT = tBody;
          best = { enemy: e, t: tBody, point: origin.clone().addScaledVector(dir, tBody), zone: "body" };
        }
      }
    }
    return best;
  }

  _raySphere(orig, dir, center, radius) {
    const oc = orig.clone().sub(center);
    const b = oc.dot(dir);
    const c = oc.dot(oc) - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0.1 ? t : null;
  }

  damageEnemy(e, rawDmg, zone, attackerName = "YOU", onKill = null, knockDir = null, knockImpulse = 0) {
    if (e.dead) return { killed: false, dmg: 0 };
    // Dedicated Headshot 2.5x multiplier (vs 2.1x exposed weakpoint, 1.0x body)
    const mult = zone === "head" ? 2.5 : zone === "weak" ? 2.1 : 1.0;
    const dmg = Math.round(rawDmg * mult);
    e.hp -= dmg;
    e.hitFlash = Math.max(e.hitFlash, zone === "head" ? 0.12 : 0.08);
    e.hurtAnimTimer = zone === "head" ? 0.36 : 0.24;
    // Directional horizontal knockback impulse (exponentially damped — never launches upward!)
    if (knockDir && knockImpulse > 0) {
      const scale = e.isBoss ? 0.22 : 1.0;
      e.kbVx = (e.kbVx || 0) + knockDir.x * knockImpulse * 6.5 * scale;
      e.kbVz = (e.kbVz || 0) + knockDir.z * knockImpulse * 6.5 * scale;
    }

    if (e.actions && e.actions.hurt && e.hp > 0) {
      this._setAnim(e, "hurt", { fade: 0.06, loop: false, timeScale: 1.25 });
    }
    if (!e.def.weakGlow && Math.random() < 0.45 && e.hp > 0) {
      this.audio.playWorld("pain", 0.42);
    }

    // 3-Phase Exoskeleton Boss transitions
    if (e.isBoss && !e.dead) {
      const ratio = e.hp / e.maxHp;
      if (ratio <= 0.66 && e.phase === 1) {
        e.phase = 2;
        this.audio.playWorld("boss", 0.85);
      } else if (ratio <= 0.33 && e.phase === 2) {
        e.phase = 3;
        this.audio.playWorld("boss", 0.95);
      }
    }

    if (e.hp <= 0) {
      e.hp = 0;
      e.dead = true;
      e.deathTimer = 2.0;
      if (e.actions && e.actions.death) {
        this._setAnim(e, "death", { fade: 0.08, loop: false, timeScale: 1.0 });
      }
      this.audio.playWorld(e.def.weakGlow ? "armor_break" : "death", 0.62);
      this.spawnDrop(e.x, e.z);
      if (e.isBoss) {
        this.spawnDrop(e.x + 0.8, e.z);
        this.spawnDrop(e.x - 0.8, e.z);
      }
      if (onKill) onKill(e, zone, attackerName);
      return { killed: true, dmg };
    }
    return { killed: false, dmg };
  }

  _fireEnemyBolt(from, targetPos, speed, damage, color, isRocket, ownerId, ownerName) {
    const dir = targetPos.clone().sub(from).normalize();
    dir.x += (Math.random() - 0.5) * 0.055;
    dir.y += (Math.random() - 0.5) * 0.04;
    dir.z += (Math.random() - 0.5) * 0.055;
    dir.normalize();
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(isRocket ? 0.14 : 0.065, 6, 6),
      new THREE.MeshBasicMaterial({ color })
    );
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.enemyProjectiles.push({ mesh, pos: from.clone(), vel: dir.multiplyScalar(speed), damage, isRocket, ownerId, ownerName, age: 0 });
  }

  update(dt, { playerPos, playerAlive, mode, colliders, bounds, spawnPoints, onPlayerHit, onBotKill, onPickup }) {
    const FOOT = new THREE.Vector3();
    const TARGET = new THREE.Vector3();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      // Non-symmetric local hitstop: freeze ONLY struck enemy's skeletal animation while jitter/flash/sparks keep running!
      const frozen = (e.localHitstop || 0) > 0;
      if (frozen) {
        e.localHitstop = Math.max(0, e.localHitstop - dt);
      } else if (e.mixer) {
        if (e.inertia) e.inertia.mix(e.mixer, dt);
        else e.mixer.update(dt);
        if (e.inertia) e.inertia.apply(dt);
        // Strictly prevent hurt/transition clips from launching hips into the air!
        const hb = e.bodyObj?.userData?.hipsBone;
        if (!e.dead && hb && typeof e.hipsRestY === "number") {
          hb.position.y = Math.max(e.hipsRestY * 0.82, Math.min(e.hipsRestY * 1.03, hb.position.y));
        }
      }

      // Emissive Hit-Flash (VFX_AND_COMBAT_JUICE_SPEC §2.1: warm white or golden crit emissive decay!)
      if (e.hitFlash > 0) {
        e.hitFlash = Math.max(0, e.hitFlash - dt);
        const f = Math.min(1, e.hitFlash / 0.09);
        for (const m of e.flashMats || []) {
          m.emissive.setHex(e.hitFlashGold ? 0xffb830 : 0xffefe0);
          m.emissiveIntensity = f * 0.85;
        }
      } else if (e.flashMats?.length) {
        for (const m of e.flashMats) m.emissiveIntensity = 0;
      }

      // Directional high-frequency Hit-Jitter during hitstop
      let jx = 0, jz = 0;
      if ((e.jitterTimer || 0) > 0) {
        e.jitterTimer = Math.max(0, e.jitterTimer - dt);
        jx = (Math.random() * 2 - 1) * (e.jitterAmp || 0.02);
        jz = (Math.random() * 2 - 1) * (e.jitterAmp || 0.02);
      }
      if (frozen) {
        e.group.position.set(e.x + jx, 0, e.z + jz);
        continue;
      }

      if (e.dead) {
        e.deathTimer -= dt;
        // Only tip non-rigged robot_dog on death; humanoids play their real mocap death collapse clip!
        if (!e.actions) {
          e.group.rotation.x = Math.min(Math.PI / 2, e.group.rotation.x + dt * 5.0);
        }
        if (e.deathTimer <= 0) {
          if (mode === "ffa") {
            const sp = spawnPoints[Math.floor(Math.random() * spawnPoints.length)];
            e.x = sp[0] + (Math.random() - 0.5) * 4;
            e.z = sp[1] + (Math.random() - 0.5) * 4;
            e.hp = e.maxHp;
            e.dead = false;
            e.group.rotation.x = 0;
            e.group.position.set(e.x, 0, e.z);
            if (e.actions) this._setAnim(e, "idle", { fade: 0.05, loop: true });
          } else {
            if (e.mixer) e.mixer.stopAllAction();
            this.scene.remove(e.group);
            this.enemies.splice(i, 1);
          }
        }
        continue;
      }

      // Target selection
      let targetPos = playerPos;
      let bestDist = playerAlive ? Math.hypot(playerPos.x - e.x, playerPos.z - e.z) : 9999;
      if (mode === "ffa") {
        for (const other of this.enemies) {
          if (other === e || other.dead) continue;
          const d = Math.hypot(other.x - e.x, other.z - e.z);
          if (d < bestDist) {
            bestDist = d;
            targetPos = new THREE.Vector3(other.x, other.def.height * 0.65, other.z);
          }
        }
      }

      const dx = targetPos.x - e.x;
      const dz = targetPos.z - e.z;
      const dist = Math.hypot(dx, dz) || 1;
      e.yaw = Math.atan2(dx, dz);
      e.group.rotation.y = e.yaw;

      // Movement & tactical strafing (strictly grounded at y = 0!)
      e.strafeTimer -= dt;
      if (e.strafeTimer <= 0) {
        e.strafeDir *= -1;
        e.strafeTimer = 1.1 + Math.random() * 1.4;
      }
      const speedMult = e.isBoss ? (e.phase === 3 ? 1.4 : e.phase === 2 ? 1.15 : 1.0) : 1.0;
      const idealRange = e.isDog ? 4.5 : e.isBoss ? 14 : 13;
      const fwd = dist > idealRange ? 1 : dist < idealRange * 0.55 ? -0.45 : 0.12;
      const nx = (dx / dist) * fwd + (-dz / dist) * e.strafeDir * 0.55;
      const nz = (dz / dist) * fwd + (dx / dist) * e.strafeDir * 0.55;
      const nlen = Math.hypot(nx, nz) || 1;
      const stepX = (nx / nlen) * e.def.speed * speedMult * dt;
      const stepZ = (nz / nlen) * e.def.speed * speedMult * dt;

      const tryMove = (tx, tz) => {
        if (tx < bounds.minX || tx > bounds.maxX || tz < bounds.minZ || tz > bounds.maxZ) return false;
        const r = e.isBoss ? 0.9 : 0.48;
        for (const c of colliders) {
          if (tx + r > c.minX && tx - r < c.maxX && tz + r > c.minZ && tz - r < c.maxZ && c.maxY > 0.6) return false;
        }
        return true;
      };
      const prevX = e.x, prevZ = e.z;
      const kbDx = (e.kbVx || 0) * dt;
      const kbDz = (e.kbVz || 0) * dt;
      e.kbVx = (e.kbVx || 0) * Math.max(0, 1 - dt * 11);
      e.kbVz = (e.kbVz || 0) * Math.max(0, 1 - dt * 11);
      if (tryMove(e.x + stepX + kbDx, e.z)) e.x += stepX + kbDx;
      if (tryMove(e.x, e.z + stepZ + kbDz)) e.z += stepZ + kbDz;
      const movedSpeed = Math.hypot(e.x - prevX, e.z - prevZ) / Math.max(dt, 0.001);

      // Strictly grounded at y = 0 + Hit-Jitter — real skeletal feet carry the character!
      e.group.position.set(e.x + jx, 0, e.z + jz);

      // Drive real Mixamo AnimationMixer with gf gait.js exact measured speed + FootLock twoBoneIK anti-slide!
      e.fireAnimTimer = Math.max(0, e.fireAnimTimer - dt);
      e.hurtAnimTimer = Math.max(0, e.hurtAnimTimer - dt);
      if (e.actions) {
        if (e.hurtAnimTimer > 0) {
          // Keep hurt flinch playing
        } else if (e.fireAnimTimer > 0 && e.actions.fire) {
          this._setAnim(e, "fire", { fade: 0.08, loop: true, timeScale: 1.15 });
        } else if (movedSpeed > 3.0 && e.actions.run) {
          const nat = e.natural?.run || 4.2;
          this._setAnim(e, "run", { fade: 0.16, loop: true, timeScale: Math.max(0.65, Math.min(1.6, movedSpeed / nat)) });
        } else if (movedSpeed > 0.35 && e.actions.walk) {
          const nat = e.natural?.walk || 1.7;
          this._setAnim(e, "walk", { fade: 0.16, loop: true, timeScale: Math.max(0.65, Math.min(1.8, movedSpeed / nat)) });
        } else {
          this._setAnim(e, dist < e.def.range ? "aim" : "idle", { fade: 0.18, loop: true });
        }

        // Pin planted feet in world space via gf FootLock + twoBoneIK so feet NEVER slide!
        const activeGait = e.activeAction && e.gaits?.[e.activeAction.getClip().name];
        if (activeGait && e.legs && e.footLocks) {
          const planted = plantedAt(activeGait, e.activeAction.time);
          e.group.updateMatrixWorld(true);
          e.legs.forEach((leg, k) => {
            leg.foot.getWorldPosition(FOOT);
            const want = e.footLocks[k].step(planted[k], FOOT.toArray(), dt);
            twoBoneIK(leg.hip, leg.knee, leg.foot, TARGET.fromArray(want));
          });
        } else if (e.footLocks) {
          e.footLocks.forEach((l) => l.reset());
        }
      } else if (e.bodyObj && e.isDog) {
        // Quadruped agile sprint pitch (grounded!)
        e.animPhase += dt * movedSpeed * 2.4;
        e.bodyObj.rotation.x = Math.sin(e.animPhase) * 0.09;
      }

      if (e.hitFlash > 0) {
        e.hitFlash -= dt;
        if (e.weakMesh) e.weakMesh.scale.setScalar(1.35);
      } else if (e.weakMesh) {
        e.animPhase += dt * 4;
        e.weakMesh.scale.setScalar(1.0 + Math.sin(e.animPhase) * 0.12);
      }

      // Firing AI with real recorded combat gunfire + tactical shouts!
      e.fireCd -= dt;
      if (e.fireCd <= 0 && dist < e.def.range) {
        const rateMult = e.isBoss ? (e.phase === 3 ? 0.52 : e.phase === 2 ? 0.72 : 1.0) : 1.0;
        e.fireCd = e.def.fireRate * rateMult * (0.85 + Math.random() * 0.3);
        e.fireAnimTimer = 0.38;
        const muzzle = new THREE.Vector3(e.x, e.def.height * (e.isDog ? 0.85 : 0.72), e.z);
        const isRocket = e.isBoss && e.phase >= 2 && Math.random() < 0.45;
        this._fireEnemyBolt(
          muzzle,
          targetPos,
          isRocket ? 24 : 36,
          isRocket ? e.def.damage * 1.35 : e.def.damage,
          isRocket ? 0xff7b28 : e.def.weakGlow ? 0x70d8ff : 0xffc668,
          isRocket,
          e.id,
          e.name
        );
        if (dist < 32) {
          this.audio.playWorld(isRocket ? "rocket" : e.isBoss || e.type === "boar_merc" ? "mg" : "enemy", 0.32);
          if (!e.def.weakGlow && Math.random() < 0.08) this.audio.playWorld("shout", 0.35);
        }
      }
    }

    // 2. Update enemy projectiles
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
      const p = this.enemyProjectiles[i];
      p.age += dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      let remove = p.age > 2.8 || p.pos.y < 0.05;
      if (!remove) {
        for (const c of colliders) {
          if (p.pos.x >= c.minX && p.pos.x <= c.maxX && p.pos.y >= c.minY && p.pos.y <= c.maxY && p.pos.z >= c.minZ && p.pos.z <= c.maxZ) {
            remove = true;
            break;
          }
        }
      }
      if (!remove && playerAlive && p.pos.distanceTo(playerPos) < 0.78) {
        onPlayerHit(p.damage, p.pos);
        remove = true;
      }
      if (!remove && mode === "ffa") {
        for (const other of this.enemies) {
          if (other.dead || other.id === p.ownerId) continue;
          const d = Math.hypot(other.x - p.pos.x, other.z - p.pos.z);
          if (d < 0.65 && p.pos.y < other.def.height + 0.2) {
            this.damageEnemy(other, p.damage * 1.6, "body", p.ownerName, (killedEnt, _z, killer) => {
              if (onBotKill) onBotKill(killer, killedEnt.name);
            });
            remove = true;
            break;
          }
        }
      }
      if (remove) {
        this.scene.remove(p.mesh);
        this.enemyProjectiles.splice(i, 1);
      }
    }

    // 3. Magnetic kill drops (health / armor / ammo)
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      d.mesh.rotation.y += dt * 2.6;
      d.mesh.position.y = 0.45 + Math.sin(d.age * 4) * 0.1;
      const dist = Math.hypot(playerPos.x - d.x, playerPos.z - d.z);
      if (dist < 4.5 && playerAlive) {
        d.x += (playerPos.x - d.x) * Math.min(1, dt * 8);
        d.z += (playerPos.z - d.z) * Math.min(1, dt * 8);
        d.mesh.position.x = d.x;
        d.mesh.position.z = d.z;
      }
      if (dist < 1.15 && playerAlive) {
        onPickup(d.kind);
        this.scene.remove(d.mesh);
        this.drops.splice(i, 1);
        continue;
      }
      if (d.age > 24) {
        this.scene.remove(d.mesh);
        this.drops.splice(i, 1);
      }
    }
  }
}
