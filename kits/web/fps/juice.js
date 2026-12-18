// Official Game Factory Combat Juice Controller (docs/VFX_AND_COMBAT_JUICE_SPEC.md)
// Implements 4 standardized juice tiers (light, medium, heavy, crit_finisher):
//   - Non-symmetric local hitstop (freezes struck character skeleton while sparks/camera keep running)
//   - High-frequency directional Hit-Jitter (±1.5cm..4cm) + emissive Hit-Flash
//   - Blackbody-cooling directional spark bursts (white -> yellow -> orange -> red)
//   - Short-lived external impact point light (0.8m outside target, 80ms decay — never inside mesh!)
//   - Directional trauma camera shake + FOV punch spring + BGM sidechain ducking
//   - Headshot dual-ring VFX, floating 3D-projected damage numbers, and pentatonic kill chime
import * as THREE from "three";

export const JUICE_TIERS = {
  light:         { hitstop: 0.038, jitter: 0.015, flash: 0.055, trauma: 0.14, fovPunch: 0.0,  duckMs: 0,   sparks: 7,  slowMo: 0 },
  medium:        { hitstop: 0.072, jitter: 0.025, flash: 0.075, trauma: 0.30, fovPunch: -1.1, duckMs: 0,   sparks: 12, slowMo: 0 },
  heavy:         { hitstop: 0.110, jitter: 0.035, flash: 0.095, trauma: 0.52, fovPunch: -2.2, duckMs: 120, sparks: 18, slowMo: 0 },
  crit_finisher: { hitstop: 0.140, jitter: 0.042, flash: 0.115, trauma: 0.65, fovPunch: -3.2, duckMs: 200, sparks: 26, slowMo: 0.09 },
};

// Pentatonic pitch escalation ratios for consecutive hits/kills (R24 standard!)
const PENTATONIC = [1.0, 1.125, 1.25, 1.5, 1.667, 2.0];

export class CombatJuiceController {
  constructor(scene, camera, audio, hudRoot) {
    this.scene = scene;
    this.camera = camera;
    this.audio = audio;

    this.trauma = 0;
    this.fovOffset = 0;
    this.fovVel = 0;
    this.slowMoTimer = 0;
    this.comboStreak = 0;
    this.comboDecay = 0;

    // External short-lived impact point light (placed 0.8m outside target per VFX_AND_COMBAT_JUICE_SPEC §1.3)
    this.impactLight = new THREE.PointLight(0xffb450, 0, 9, 2.0);
    scene.add(this.impactLight);
    this.impactLightTimer = 0;

    // Pooled blackbody spark particles (zero per-frame geometry allocation!)
    this.sparks = [];
    this._sparkGeo = new THREE.BoxGeometry(0.035, 0.035, 0.14);

    // Floating projected damage / HEADSHOT numbers layer
    this.floatLayer = document.createElement("div");
    this.floatLayer.className = "ir-float-layer";
    hudRoot.appendChild(this.floatLayer);
    this.floaters = [];
  }

  /** Trigger a standardized 6-channel combat hit burst at exact contact frame t = 0! */
  triggerHit({ tier = "light", point, normal, enemy = null, dmg = 0, zone = "body", killed = false }) {
    const cfg = JUICE_TIERS[tier] || JUICE_TIERS.light;
    const isHead = zone === "head";
    const isCrit = isHead || zone === "weak";

    // 1. Non-symmetric local hitstop + directional Hit-Jitter + Emissive Hit-Flash on target
    if (enemy) {
      enemy.localHitstop = Math.max(enemy.localHitstop || 0, cfg.hitstop);
      enemy.jitterAmp = Math.max(enemy.jitterAmp || 0, cfg.jitter);
      enemy.jitterTimer = cfg.hitstop + 0.04;
      enemy.hitFlash = Math.max(enemy.hitFlash || 0, cfg.flash);
      enemy.hitFlashGold = isCrit;
    }

    // 2. Camera trauma & FOV spring punch
    this.trauma = Math.min(1.0, this.trauma + cfg.trauma);
    if (cfg.fovPunch !== 0) this.fovOffset += cfg.fovPunch;
    if (cfg.slowMo > 0 && killed) this.slowMoTimer = Math.max(this.slowMoTimer, cfg.slowMo);

    // 3. External impact point light (0.8m outside hit point toward camera, 80ms fast decay)
    if (point) {
      const toCam = this.camera.position.clone().sub(point).normalize();
      this.impactLight.position.copy(point).addScaledVector(toCam, 0.8);
      this.impactLight.color.setHex(isHead ? 0xffd04a : isCrit ? 0xff9234 : 0xffb866);
      this.impactLight.intensity = isHead ? 7.5 : 4.2;
      this.impactLightTimer = 0.085;
      this._spawnSparks(point, normal || toCam, cfg.sparks, isHead);
    }

    // 4. BGM sidechain ducking on heavy / crit hits
    if (cfg.duckMs > 0 && this.audio?.duckMusic) {
      this.audio.duckMusic(cfg.duckMs);
    }

    // 5. Pentatonic kill chime escalation + layered headshot crunch
    if (killed) {
      this.comboStreak = Math.min(PENTATONIC.length - 1, this.comboStreak + 1);
      this.comboDecay = 3.5;
      if (isHead) {
        this.audio?.playWorld("crit", 0.78, PENTATONIC[this.comboStreak]);
        this.audio?.playWorld("hit", 0.55, 1.05);
      }
    } else if (isHead) {
      this.audio?.playWorld("crit", 0.65, 1.18);
    }

    // 6. Floating 3D-projected damage / HEADSHOT badge
    if (point && dmg > 0) {
      this._spawnFloater(point, dmg, zone, killed);
    }
  }

  _spawnSparks(origin, dir, count, isHead) {
    const base = dir.clone().normalize();
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: isHead ? 0xfff4c4 : 0xffd27a, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this._sparkGeo, mat);
      mesh.position.copy(origin);
      const vel = base.clone()
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.6, Math.random() * 1.1 + 0.2, (Math.random() - 0.5) * 1.6))
        .normalize()
        .multiplyScalar(4.5 + Math.random() * 8.5);
      this.scene.add(mesh);
      this.sparks.push({ mesh, mat, vel, age: 0, life: 0.16 + Math.random() * 0.22, isHead });
    }
    // Cap active sparks to prevent GC/draw-call spikes
    while (this.sparks.length > 140) {
      const old = this.sparks.shift();
      this.scene.remove(old.mesh);
      old.mat.dispose();
    }
  }

  _spawnFloater(worldPos, dmg, zone, killed) {
    const el = document.createElement("div");
    const isHead = zone === "head";
    const isWeak = zone === "weak";
    el.className = `ir-floater${isHead ? " head" : isWeak ? " weak" : ""}${killed ? " kill" : ""}`;
    el.textContent = isHead ? `HEADSHOT ${dmg}` : isWeak ? `CRIT ${dmg}` : `${dmg}`;
    this.floatLayer.appendChild(el);
    this.floaters.push({
      el,
      pos: worldPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.22, (Math.random() - 0.5) * 0.25)),
      vy: isHead ? 1.55 : 1.05,
      age: 0,
      life: isHead ? 0.95 : 0.65,
    });
    while (this.floaters.length > 18) {
      const old = this.floaters.shift();
      old.el.remove();
    }
  }

  /** Step all continuous VFX, camera trauma, FOV spring, blackbody sparks & floaters. Returns effective dt scale. */
  update(dt, baseFov) {
    // Brief crit-kill slow-mo pulse (keeps player responsive while punctuating headshots!)
    let timeScale = 1.0;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= dt;
      timeScale = 0.28;
    }

    if (this.comboDecay > 0) {
      this.comboDecay -= dt;
      if (this.comboDecay <= 0) this.comboStreak = 0;
    }

    // Trauma decay + restrained anti-nausea camera kick
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    const shake = this.trauma * this.trauma;
    const shakeX = (Math.random() * 2 - 1) * shake * 0.016;
    const shakeY = (Math.random() * 2 - 1) * shake * 0.014;

    // FOV spring back to baseFov
    const springK = 140;
    const damp = 18;
    const acc = -springK * this.fovOffset - damp * this.fovVel;
    this.fovVel += acc * dt;
    this.fovOffset += this.fovVel * dt;
    if (Math.abs(this.fovOffset) < 0.01 && Math.abs(this.fovVel) < 0.01) {
      this.fovOffset = 0;
      this.fovVel = 0;
    }
    this.camera.fov = Math.max(40, Math.min(100, baseFov + this.fovOffset));
    this.camera.updateProjectionMatrix();

    // Impact external point light decay
    if (this.impactLightTimer > 0) {
      this.impactLightTimer -= dt;
      this.impactLight.intensity = Math.max(0, (this.impactLightTimer / 0.085) * 6.5);
    } else {
      this.impactLight.intensity = 0;
    }

    // Blackbody cooling sparks (white -> yellow -> orange -> deep red!)
    const col = new THREE.Color();
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      s.vel.y -= 18 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.lookAt(s.mesh.position.clone().add(s.vel));
      const t = Math.min(1, s.age / s.life);
      if (t < 0.25) col.setRGB(1.0, 0.96, 0.82);
      else if (t < 0.55) col.setRGB(1.0, 0.68, 0.22);
      else col.setRGB(0.85, 0.22, 0.08);
      s.mat.color.copy(col);
      s.mat.opacity = 1 - t;
      if (s.age >= s.life) {
        this.scene.remove(s.mesh);
        s.mat.dispose();
        this.sparks.splice(i, 1);
      }
    }

    // Update projected 3D damage / HEADSHOT floaters
    const proj = new THREE.Vector3();
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.age += dt;
      f.pos.y += f.vy * dt;
      f.vy *= Math.max(0, 1 - dt * 2.5);
      proj.copy(f.pos).project(this.camera);
      if (proj.z > 1) {
        f.el.style.opacity = "0";
      } else {
        const sx = (proj.x * 0.5 + 0.5) * w;
        const sy = (-proj.y * 0.5 + 0.5) * h;
        f.el.style.transform = `translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
        f.el.style.opacity = String(Math.max(0, 1 - f.age / f.life));
      }
      if (f.age >= f.life) {
        f.el.remove();
        this.floaters.splice(i, 1);
      }
    }

    return { timeScale, shakeX, shakeY };
  }
}
