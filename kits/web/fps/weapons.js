// First-person rigged tactical arms, moving operator body shadow, 5 weapons (Assault Rifle with
// real 3D red-dot optic, rapid-fire Shotgun with aligned iron sights, Rocket Launcher, Grenades, Melee),
// plus tracers, ejected shells, impact decals, debris, shockwaves & explosions.
import * as THREE from "three";

export class FpsWeapons {
  constructor(scene, camera, audio, game) {
    this.scene = scene;
    this.camera = camera;
    this.audio = audio;
    this.cfg = game.weapons;

    // First-person viewmodel rig attached directly to the FPS camera
    this.rig = new THREE.Group();
    camera.add(this.rig);

    this.arms = this._buildTacticalArms();
    this.rig.add(this.arms);

    // Moving 3rd-person operator shadow proxy (casts real moving body shadow on wet concrete without blocking 1P view!)
    this.bodyShadow = this._buildBodyShadowProxy();
    scene.add(this.bodyShadow);

    this.slot = 0; // 0 = rifle, 1 = shotgun, 2 = rocket
    this.prevSlot = 1;
    this.slotKeys = ["rifle", "shotgun", "rocket"];
    this.meshes = [null, null, null];
    this.ammo = [this.cfg.rifle.mag, this.cfg.shotgun.mag, this.cfg.rocket.mag];
    this.reserve = [192, 48, 12];
    this.grenades = 3;
    this.cooldown = 0;
    this.reloadTimer = 0;
    this.meleeTimer = 0;
    this.swapTimer = 0;
    this.lastSwapTime = -10;
    this.adsBlend = 0;
    this.recoilZ = 0;
    this.recoilPitch = 0;
    this.bobPhase = 0;

    // Muzzle flash light + visible 3D star muzzle-flash mesh attached to camera rig!
    this.muzzleLight = new THREE.PointLight(0xffb45c, 0, 14, 1.8);
    camera.add(this.muzzleLight);
    this.muzzleFlashMesh = this._buildMuzzleFlashMesh();
    camera.add(this.muzzleFlashMesh);
    this.muzzleTimer = 0;

    // 3D volumetric tracer geometry (WebGL THREE.Line is always 1px thin; a thin 3D beam actually POPS!)
    this._tracerGeo = new THREE.CylinderGeometry(0.011, 0.004, 1.0, 5, 1, true);
    this._tracerGeo.rotateX(Math.PI / 2);

    // VFX pools
    this.tracers = [];
    this.shells = [];
    this.decals = [];
    this.rockets = [];
    this.grenadeObjs = [];
    this.explosions = [];
    this.debris = [];
    // blast lights come from a fixed pool: a new light recompiles every lit material (seconds on Windows/D3D)
    this.blastLights = [0, 1, 2].map(() => {
      const l = new THREE.PointLight(0xff8c38, 0, 9, 1.8);
      scene.add(l);
      return l;
    });

    this._shellGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.045, 6);
    this._brassMat = new THREE.MeshStandardMaterial({ color: 0xd8a642, roughness: 0.35, metalness: 0.8 });
    this._redShellMat = new THREE.MeshStandardMaterial({ color: 0xb82820, roughness: 0.5, metalness: 0.2 });
    this._decalGeo = new THREE.CircleGeometry(0.11, 8);
    this._decalMat = new THREE.MeshBasicMaterial({ color: 0x121416, transparent: true, opacity: 0.78, depthWrite: false });
    this._debrisGeo = new THREE.BoxGeometry(0.08, 0.06, 0.09);
    this._debrisMat = new THREE.MeshStandardMaterial({ color: 0x5c534a, roughness: 0.85 });
  }

  _buildMuzzleFlashMesh() {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), mat);
    const fin1 = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.09), mat);
    const fin2 = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.26), mat);
    const fin3 = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.08), mat);
    fin3.rotation.z = Math.PI / 4;
    g.add(core, fin1, fin2, fin3);
    g.visible = false;
    return g;
  }

  _buildTacticalArms() {
    const g = new THREE.Group();
    const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x262c32, roughness: 0.85 });
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x384048, roughness: 0.65, metalness: 0.25 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1b1e21, roughness: 0.75 });
    const knuckleMat = new THREE.MeshStandardMaterial({ color: 0x454c54, roughness: 0.55, metalness: 0.35 });

    const makeArm = (side) => {
      const a = new THREE.Group();
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.36, 10), sleeveMat);
      forearm.rotation.x = Math.PI / 2;
      forearm.position.set(0, 0, 0.18);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.065, 0.14), armorMat);
      pad.position.set(0, 0.01, 0.14);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.058, 0.11), gloveMat);
      hand.position.set(0, 0, -0.02);
      const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.025, 0.045), knuckleMat);
      knuckle.position.set(0, 0.022, -0.035);
      a.add(forearm, pad, hand, knuckle);
      a.position.set(side * 0.17, -0.22, -0.34);
      a.rotation.set(0.08, side * -0.22, side * 0.15);
      return a;
    };
    this.leftArm = makeArm(-1);
    this.rightArm = makeArm(1);
    // Right hand grips pistol grip, left hand supports forend
    this.leftArm.position.set(-0.08, -0.20, -0.46);
    this.rightArm.position.set(0.14, -0.22, -0.26);
    g.add(this.leftArm, this.rightArm);
    return g;
  }

  _buildBodyShadowProxy() {
    // Invisible to primary camera (colorWrite: false, depthWrite: false) so it never occludes 1P view,
    // while casting a crisp moving tactical operator shadow onto the wet terminal concrete!
    const g = new THREE.Group();
    const shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const part = (geo, x, y, z) => {
      const m = new THREE.Mesh(geo, shadowMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    part(new THREE.BoxGeometry(0.46, 0.62, 0.28), 0, 1.18, 0); // plate carrier torso
    part(new THREE.SphereGeometry(0.16, 10, 8), 0, 1.66, 0);   // helmet + headset
    this._shadowLegL = part(new THREE.BoxGeometry(0.16, 0.82, 0.18), -0.14, 0.44, 0);
    this._shadowLegR = part(new THREE.BoxGeometry(0.16, 0.82, 0.18), 0.14, 0.44, 0);
    return g;
  }

  async loadWeaponModels(loadModel) {
    const buildOptic = () => {
      // Real 3D red-dot rifle optic housing + crisp floating red dot reticle inside the lens!
      const optic = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.55, metalness: 0.65 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0042, 8, 22), bodyMat);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.015, 0.056), bodyMat);
      base.position.set(0, -0.023, 0);
      const lens = new THREE.Mesh(
        new THREE.CircleGeometry(0.019, 18),
        new THREE.MeshBasicMaterial({ color: 0x203448, transparent: true, opacity: 0.14, depthWrite: false })
      );
      const dot = new THREE.Mesh(
        new THREE.CircleGeometry(0.0020, 10),
        new THREE.MeshBasicMaterial({ color: 0xff3b24, depthTest: false })
      );
      dot.position.set(0, 0, 0.002);
      dot.renderOrder = 99;
      optic.add(ring, base, lens, dot);
      optic.position.set(0, 0.068, -0.05);
      return optic;
    };

    const buildShotgunIronSights = () => {
      // Clear aligned 3D rear notch welded flush onto receiver + high-visibility front tritium bead!
      const sights = new THREE.Group();
      const steel = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.5, metalness: 0.7 });
      const rearBase = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.006, 0.016), steel);
      rearBase.position.set(0, 0.036, 0.04);
      const rearL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.014, 0.010), steel);
      rearL.position.set(-0.010, 0.044, 0.04);
      const rearR = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.014, 0.010), steel);
      rearR.position.set(0.010, 0.044, 0.04);
      const frontPost = new THREE.Mesh(
        new THREE.BoxGeometry(0.004, 0.014, 0.006),
        new THREE.MeshBasicMaterial({ color: 0x52ff8a })
      );
      frontPost.position.set(0, 0.044, -0.34);
      sights.add(rearBase, rearL, rearR, frontPost);
      return sights;
    };

    const defs = [
      { key: "rifle", targetLen: 0.72, extra: buildOptic },
      { key: "shotgun", targetLen: 0.78, extra: buildShotgunIronSights },
      { key: "rocket", targetLen: 0.96, extra: null },
    ];

    for (let i = 0; i < defs.length; i++) {
      const { key, targetLen, extra } = defs[i];
      const holder = new THREE.Group();
      const glb = await loadModel(key);
      if (glb) {
        const m = glb.clone(true);
        const bb0 = new THREE.Box3().setFromObject(m);
        const sz0 = new THREE.Vector3();
        bb0.getSize(sz0);
        const sc = targetLen / Math.max(sz0.x, sz0.y, sz0.z, 0.01);
        m.scale.setScalar(sc);
        // gf modular weapons are authored vertical (+Y = barrel, +Z = grip/mag, -Z = top rail):
        // Apply X = -PI/2 first (+Y -> -Z forward, +Z -> +Y), then Z = PI (+Y -> -Y grip/mag DOWN)!
        if (sz0.y > sz0.z && sz0.y > sz0.x) {
          m.rotation.order = "ZYX";
          m.rotation.set(-Math.PI / 2, 0, Math.PI);
        } else {
          m.rotation.y = Math.PI;
        }
        m.updateMatrixWorld(true);
        const bb1 = new THREE.Box3().setFromObject(m);
        const ctr = new THREE.Vector3();
        bb1.getCenter(ctr);
        // Center X=0, place top of receiver right under optic/sights (y=0.038), barrel extending toward -Z
        m.position.set(-ctr.x, 0.038 - bb1.max.y, -ctr.z - targetLen * 0.14);
        m.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = false;
            o.receiveShadow = false;
          }
        });
        holder.add(m);
      } else {
        // Fallback tactical mesh if GLB unavailable
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 0.11, targetLen),
          new THREE.MeshStandardMaterial({ color: 0x2a2f35, roughness: 0.5, metalness: 0.65 })
        );
        m.position.set(0, 0, -targetLen * 0.35);
        holder.add(m);
      }
      if (extra) holder.add(extra());
      holder.visible = i === this.slot;
      this.rig.add(holder);
      this.meshes[i] = holder;
    }
  }

  switchSlot(idx, nowSec) {
    if (idx < 0 || idx > 2 || idx === this.slot) return false;
    this.prevSlot = this.slot;
    this.slot = idx;
    this.swapTimer = 0.18;
    this.reloadTimer = 0;
    this.lastSwapTime = nowSec;
    this.meshes.forEach((m, i) => { if (m) m.visible = i === idx; });
    this.audio.playWorld("click", 0.45);
    return true;
  }

  quickSwitch(nowSec) {
    return this.switchSlot(this.prevSlot === this.slot ? (this.slot + 1) % 3 : this.prevSlot, nowSec);
  }

  startReload(augments) {
    const key = this.slotKeys[this.slot];
    const maxMag = Math.round(this.cfg[key].mag * (augments.magMult || 1));
    if (this.reloadTimer > 0 || this.ammo[this.slot] >= maxMag || this.reserve[this.slot] <= 0) return;
    this.reloadTimer = key === "shotgun" ? 1.15 : key === "rocket" ? 1.85 : 1.35;
    this.audio.playWorld("reload_out", 0.65);
  }

  addAmmo(frac = 0.35) {
    this.reserve[0] = Math.min(320, this.reserve[0] + Math.round(64 * frac));
    this.reserve[1] = Math.min(80, this.reserve[1] + Math.round(16 * frac));
    this.reserve[2] = Math.min(16, this.reserve[2] + (Math.random() < 0.65 ? 1 : 0));
    if (Math.random() < 0.35) this.grenades = Math.min(5, this.grenades + 1);
  }

  spawnTracer(from, to, color = 0xffcf70) {
    const dist = Math.max(0.5, from.distanceTo(to));
    const len = Math.min(dist, 9.5);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(this._tracerGeo, mat);
    beam.scale.set(1, 1, len);
    beam.position.copy(from).lerp(to, 0.22);
    beam.lookAt(to);
    this.scene.add(beam);
    this.tracers.push({ line: beam, mat, from: from.clone(), to: to.clone(), age: 0, life: 0.085 });
  }

  spawnShell(isShotgun) {
    const m = new THREE.Mesh(this._shellGeo, isShotgun ? this._redShellMat : this._brassMat);
    const origin = new THREE.Vector3(0.24, -0.14, -0.32).applyMatrix4(this.camera.matrixWorld);
    m.position.copy(origin);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const vel = right.multiplyScalar(2.4 + Math.random() * 1.2).add(up.multiplyScalar(1.4 + Math.random() * 0.8));
    this.scene.add(m);
    this.shells.push({ mesh: m, vel, age: 0, bounced: false });
    if (this.shells.length > 28) {
      const old = this.shells.shift();
      this.scene.remove(old.mesh);
    }
  }

  spawnImpact(point, normal, isMetal = false) {
    // Bullet impact decal
    const d = new THREE.Mesh(this._decalGeo, this._decalMat);
    d.position.copy(point).addScaledVector(normal, 0.015);
    d.lookAt(point.clone().add(normal));
    this.scene.add(d);
    this.decals.push({ mesh: d, age: 0 });
    if (this.decals.length > 48) this.scene.remove(this.decals.shift().mesh);

    // Debris / spark chunks
    for (let i = 0; i < (isMetal ? 5 : 3); i++) {
      const p = new THREE.Mesh(this._debrisGeo, this._debrisMat);
      p.position.copy(point);
      const vel = normal.clone().multiplyScalar(2.5 + Math.random() * 3.0);
      vel.x += (Math.random() - 0.5) * 3.2;
      vel.y += Math.random() * 2.4;
      vel.z += (Math.random() - 0.5) * 3.2;
      this.scene.add(p);
      this.debris.push({ mesh: p, vel, age: 0, life: 0.45 + Math.random() * 0.35 });
    }
  }

  spawnExplosion(pos, radius, onSplashDamage) {
    this.audio.playWorld("boom", 0.95);
    // Expanding shockwave ring + warm fire core
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.55, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffaa52, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.position.set(pos.x, Math.max(0.08, pos.y), pos.z);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xff7b28, transparent: true, opacity: 0.88, depthWrite: false })
    );
    core.position.copy(pos);
    // take a free pool light, else the oldest blast's
    let light = this.blastLights.find((l) => !this.explosions.some((ex) => ex.light === l));
    if (!light) {
      const oldest = this.explosions.find((ex) => ex.light);
      light = oldest.light;
      oldest.light = null;
    }
    light.distance = radius * 3;
    light.intensity = 35;
    light.position.copy(pos).add(new THREE.Vector3(0, 0.6, 0));
    this.scene.add(ring, core);
    this.explosions.push({ ring, core, light, age: 0, life: 0.42, radius });
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(this._debrisGeo, this._debrisMat);
      p.position.copy(pos);
      const vel = new THREE.Vector3((Math.random() - 0.5) * 11, 4 + Math.random() * 7, (Math.random() - 0.5) * 11);
      this.scene.add(p);
      this.debris.push({ mesh: p, vel, age: 0, life: 0.75 + Math.random() * 0.4 });
    }
    if (onSplashDamage) onSplashDamage(pos, radius);
  }

  launchRocket(origin, dir, damage, splash, onSplashDamage) {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.06, 0.42, 8).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x3b443b, emissive: 0xff6a24, emissiveIntensity: 0.7, roughness: 0.5 })
    );
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(dir));
    this.scene.add(mesh);
    this.rockets.push({ mesh, pos: origin.clone(), vel: dir.clone().multiplyScalar(42), damage, splash, age: 0, onSplashDamage });
  }

  throwGrenade(origin, dir, damage, splash, onSplashDamage) {
    if (this.grenades <= 0) return false;
    this.grenades -= 1;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x384a34, roughness: 0.65, metalness: 0.3 })
    );
    mesh.position.copy(origin);
    const vel = dir.clone().multiplyScalar(19.5).add(new THREE.Vector3(0, 5.2, 0));
    this.scene.add(mesh);
    this.grenadeObjs.push({ mesh, pos: origin.clone(), vel, damage, splash, fuse: 1.65, onSplashDamage });
    this.audio.playWorld("melee", 0.55);
    return true;
  }

  update(dt, { moving, sprinting, sliding, crouched, ads, playerPos, playerYaw, overdrive, augments, colliders, onRocketHit }) {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.meleeTimer > 0) this.meleeTimer -= dt;
    if (this.swapTimer > 0) this.swapTimer -= dt;

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const key = this.slotKeys[this.slot];
        const maxMag = Math.round(this.cfg[key].mag * (augments.magMult || 1));
        const need = maxMag - this.ammo[this.slot];
        const take = Math.min(need, this.reserve[this.slot]);
        this.ammo[this.slot] += take;
        this.reserve[this.slot] -= take;
        this.audio.playWorld("pickup", 0.45);
      }
    }

    // Smooth ADS blend & camera FOV zoom (real optic alignment for rifle & shotgun iron sights!)
    const canAds = ads && this.reloadTimer <= 0 && this.swapTimer <= 0 && this.slot !== 2;
    this.adsBlend += ((canAds ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 14);
    const targetFov = this.slot === 0 ? (78 - this.adsBlend * 22) : (78 - this.adsBlend * 12);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
      this.camera.updateProjectionMatrix();
    }

    // Weighty recoil recovery
    this.recoilZ += (0 - this.recoilZ) * Math.min(1, dt * 16);
    this.recoilPitch += (0 - this.recoilPitch) * Math.min(1, dt * 14);

    // Locomotion bob, sprint/slide tilt & optic centering
    if (moving) this.bobPhase += dt * (sprinting ? 12.5 : 8.5);
    const bobX = moving ? Math.cos(this.bobPhase) * 0.012 * (1 - this.adsBlend * 0.85) : 0;
    const bobY = moving ? Math.abs(Math.sin(this.bobPhase)) * 0.014 * (1 - this.adsBlend * 0.85) : 0;

    // Hip position vs true ADS optic/iron-sight alignment right along camera center!
    const hipX = 0.21, hipY = -0.21, hipZ = -0.44;
    const adsX = 0.0, adsY = this.slot === 0 ? -0.072 : -0.058, adsZ = this.slot === 0 ? -0.26 : -0.34;
    const px = THREE.MathUtils.lerp(hipX, adsX, this.adsBlend) + bobX;
    const py = THREE.MathUtils.lerp(hipY, adsY, this.adsBlend) - bobY - this.swapTimer * 0.9 - (this.reloadTimer > 0 ? 0.12 : 0);
    const pz = THREE.MathUtils.lerp(hipZ, adsZ, this.adsBlend) + this.recoilZ - (this.meleeTimer > 0 ? Math.sin((this.meleeTimer / 0.28) * Math.PI) * 0.22 : 0);

    this.rig.position.set(px, py, pz);
    this.rig.rotation.set(
      this.recoilPitch + (this.reloadTimer > 0 ? -0.35 : 0),
      this.meleeTimer > 0 ? Math.sin((this.meleeTimer / 0.28) * Math.PI) * 0.65 : 0,
      (sliding ? -0.26 : sprinting && !canAds ? -0.14 : 0) * (1 - this.adsBlend)
    );

    // Update moving 3rd-person operator body shadow on the concrete
    this.bodyShadow.position.set(playerPos.x, Math.max(0, playerPos.y - (crouched || sliding ? 1.05 : 1.68)), playerPos.z);
    this.bodyShadow.rotation.y = playerYaw;
    const stride = moving ? Math.sin(this.bobPhase) * 0.45 : 0;
    this._shadowLegL.rotation.x = stride;
    this._shadowLegR.rotation.x = -stride;

    // Muzzle flash light + visible 3D star muzzle flash mesh at barrel tip!
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      const frac = Math.max(0, this.muzzleTimer / 0.065);
      this.muzzleLight.intensity = frac * 18;
      this.muzzleFlashMesh.visible = true;
      this.muzzleFlashMesh.position.set(
        THREE.MathUtils.lerp(0.16, 0.0, this.adsBlend),
        THREE.MathUtils.lerp(-0.11, -0.04, this.adsBlend),
        -0.88
      );
      this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI * 2;
      this.muzzleFlashMesh.scale.setScalar((this.slot === 1 ? 1.45 : 0.95) * (0.65 + frac * 0.6));
    } else {
      this.muzzleLight.intensity = 0;
      this.muzzleFlashMesh.visible = false;
    }

    // Update volumetric 3D tracers (fly rapidly toward target & fade!)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.age += dt;
      const t = Math.min(1, tr.age / tr.life);
      if (tr.from && tr.to) tr.line.position.copy(tr.from).lerp(tr.to, Math.min(1, 0.22 + t * 0.78));
      tr.line.material.opacity = Math.max(0, 1 - t);
      if (tr.age >= tr.life) {
        this.scene.remove(tr.line);
        if (tr.mat) tr.mat.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // Update ejected shells
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.age += dt;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += 12 * dt;
      s.mesh.rotation.z += 9 * dt;
      if (s.mesh.position.y < 0.02) {
        s.mesh.position.y = 0.02;
        s.vel.y *= -0.35;
        s.vel.x *= 0.6;
        s.vel.z *= 0.6;
        if (!s.bounced) {
          s.bounced = true;
          this.audio.playWorld("shell", 0.22);
        }
      }
      if (s.age > 3.5) {
        this.scene.remove(s.mesh);
        this.shells.splice(i, 1);
      }
    }

    // Update debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      d.vel.y -= 18 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += 8 * dt;
      if (d.mesh.position.y < 0.04) { d.mesh.position.y = 0.04; d.vel.y *= -0.3; }
      if (d.age >= d.life) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }

    // Update rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rk = this.rockets[i];
      rk.age += dt;
      rk.pos.addScaledVector(rk.vel, dt);
      rk.mesh.position.copy(rk.pos);
      let hit = rk.pos.y <= 0.12 || rk.age > 3.5;
      if (!hit) {
        for (const c of colliders) {
          if (rk.pos.x >= c.minX && rk.pos.x <= c.maxX && rk.pos.y >= c.minY && rk.pos.y <= c.maxY && rk.pos.z >= c.minZ && rk.pos.z <= c.maxZ) {
            hit = true;
            break;
          }
        }
      }
      if (!hit && onRocketHit && onRocketHit(rk.pos)) hit = true;
      if (hit) {
        this.scene.remove(rk.mesh);
        this.spawnExplosion(rk.pos, rk.splash, (p, r) => rk.onSplashDamage(p, r, rk.damage));
        this.rockets.splice(i, 1);
      }
    }

    // Update grenades
    for (let i = this.grenadeObjs.length - 1; i >= 0; i--) {
      const gr = this.grenadeObjs[i];
      gr.fuse -= dt;
      gr.vel.y -= 18 * dt;
      gr.pos.addScaledVector(gr.vel, dt);
      if (gr.pos.y < 0.09) {
        gr.pos.y = 0.09;
        gr.vel.y *= -0.42;
        gr.vel.x *= 0.72;
        gr.vel.z *= 0.72;
      }
      gr.mesh.position.copy(gr.pos);
      if (gr.fuse <= 0) {
        this.scene.remove(gr.mesh);
        this.spawnExplosion(gr.pos, gr.splash, (p, r) => gr.onSplashDamage(p, r, gr.damage));
        this.grenadeObjs.splice(i, 1);
      }
    }

    // Update explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += dt;
      const t = ex.age / ex.life;
      const s = 1 + t * ex.radius * 1.4;
      ex.ring.scale.setScalar(s);
      ex.ring.material.opacity = Math.max(0, 1 - t);
      ex.core.scale.setScalar(1 + t * ex.radius * 0.7);
      ex.core.material.opacity = Math.max(0, (1 - t) * 0.85);
      if (ex.light) ex.light.intensity = Math.max(0, (1 - t) * 35);
      if (ex.age >= ex.life) {
        this.scene.remove(ex.ring, ex.core);
        if (ex.light) ex.light.intensity = 0;
        this.explosions.splice(i, 1);
      }
    }
  }
}
