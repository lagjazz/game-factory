// 2D side view: Phaser draws, the simulation decides. Do not edit: change game.json instead.
import Phaser from "phaser";
import { bladeAt } from "../core/hit.js";

const VIEW_M = 8.2; // metres of height on screen

export async function createView(stage, game, chars, env, first) {
  const art = game.art ?? {};
  const level = game.level;
  const ppm = Object.values(chars)[0].sprites.px_per_m;
  const X = (x) => x * ppm;
  const Z = (z) => -z * ppm;
  let scene;
  let onFrame = () => {};
  await new Promise((ready, fail) => {
    new Phaser.Game({
      type: Phaser.WEBGL, parent: stage, backgroundColor: art.sky ?? "#11131a",
      scale: { mode: Phaser.Scale.RESIZE, width: innerWidth, height: innerHeight },
      render: { antialias: true, powerPreference: "high-performance" }, banner: false, audio: { noAudio: true },
      scene: {
        preload() {
          this.load.on("loaderror", (f) => fail(new Error(`cannot load ${f.src}`)));
          this.load.setPath("./assets/");
          (art.layers ?? []).forEach((l, i) => this.load.image(`layer${i}`, l.file));
          (art.props ?? []).forEach((p) => this.load.image(`prop:${p.file}`, p.file));
          if (art.ground) this.load.image("ground", art.ground.file).image("edge", art.ground.edge);
          for (const c of Object.values(chars))
            for (const [name, clip] of Object.entries(c.clips))
              this.load.spritesheet(`${c.name}:${name}`, `chars/${clip.sprite.sheet}`, { frameWidth: clip.sprite.w, frameHeight: clip.sprite.h });
        },
        create() {
          scene = this;
          ready();
        },
        update(_, ms) {
          onFrame(ms / 1000);
        },
      },
    });
  });

  // soft dot and streak, drawn once
  const soft = scene.textures.createCanvas("soft", 64, 64);
  const g2 = soft.getContext();
  const grad = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g2.fillStyle = grad;
  g2.fillRect(0, 0, 64, 64);
  soft.refresh();

  const cam = scene.cameras.main;
  const layers = (art.layers ?? []).map((l, i) => {
    const t = scene.add.tileSprite(0, 0, 8, 8, `layer${i}`).setOrigin(0, 0).setScrollFactor(0).setDepth(l.depth >= 1 ? 60 : -100 + i);
    t.spec = l;
    return t;
  });
  // a veil of mist between scenery and fighters, or they melt into each other
  const haze = Phaser.Display.Color.HexStringToColor(art.haze ?? "#8fa0ac").color;
  scene.add.rectangle(0, 0, 99999, 99999, haze, 0.2).setScrollFactor(0).setDepth(-50);
  const bottom = Z(first.world.killZ - 6);
  for (const [x0, x1, top] of level.ground) {
    const w = X(x1 - x0);
    if (art.ground) {
      const s = (ppm * art.ground.size_m) / scene.textures.get("ground").getSourceImage().width;
      scene.add.tileSprite(X(x0), Z(top), w, bottom - Z(top), "ground").setOrigin(0, 0).setTileScale(s).setTilePosition(X(x0) / s, 0).setDepth(0);
      const es = (ppm * 0.5) / scene.textures.get("edge").getSourceImage().height;
      scene.add.tileSprite(X(x0) - 6, Z(top) - ppm * 0.1, w + 12, ppm * 0.5, "edge").setOrigin(0, 0).setTileScale(es).setDepth(5).setTint(0xa8a496);
    } else scene.add.rectangle(X(x0), Z(top), w, bottom - Z(top), 0x2b2620).setOrigin(0, 0);
    // the deeper, the darker
    const shade = scene.add.graphics().setDepth(1);
    shade.fillGradientStyle(0x050608, 0x050608, 0x050608, 0x050608, 0.1, 0.1, 0.96, 0.96).fillRect(X(x0), Z(top), w, ppm * 3.2);
    shade.fillStyle(0x050608, 0.96).fillRect(X(x0), Z(top) + ppm * 3.2, w, bottom);
  }
  for (const [x0, x1, top] of level.platforms ?? []) {
    const w = X(x1 - x0);
    const h = ppm * 0.42;
    if (art.ground) {
      const s = (ppm * art.ground.size_m) / scene.textures.get("ground").getSourceImage().width;
      scene.add.tileSprite(X(x0), Z(top), w, h, "ground").setOrigin(0, 0).setTileScale(s).setDepth(0);
      const es = (ppm * 0.36) / scene.textures.get("edge").getSourceImage().height;
      scene.add.tileSprite(X(x0) - 4, Z(top) - ppm * 0.08, w + 8, ppm * 0.36, "edge").setOrigin(0, 0).setTileScale(es).setDepth(5).setTint(0xa8a496);
    }
    const shade = scene.add.graphics().setDepth(1);
    shade.fillGradientStyle(0x050608, 0x050608, 0x050608, 0x050608, 0.05, 0.05, 0.75, 0.75).fillRect(X(x0), Z(top), w, h);
  }
  for (const p of art.props ?? []) {
    const depth = p.front ? 40 : -2;
    const img = scene.add.image(X(p.x), Z(p.z ?? first.world.groundAt(p.x)) + ppm * (p.sink ?? 0.08), `prop:${p.file}`).setOrigin(0.5, 1).setDepth(depth);
    img.setScale((p.height * ppm) / img.height).setFlipX(Boolean(p.flip));
    if (p.tint) img.setTint(Phaser.Display.Color.HexStringToColor(p.tint).color);
  }
  const glows = (level.lights ?? []).map((l) => {
    const c = Phaser.Display.Color.HexStringToColor(l.color ?? "#ff9a45").color;
    return scene.add.image(X(l.x), Z(l.z), "soft").setTint(c).setBlendMode("ADD").setScale((l.radius * 2 * ppm) / 64).setAlpha(0.5).setDepth(20);
  });
  const goal = scene.add.image(X(level.goal), Z(first.world.groundAt(level.goal)), "soft").setOrigin(0.5, 1).setTint(0xffe2a0).setBlendMode("ADD").setScale(1.6, 9).setAlpha(0.35).setDepth(4);

  const sparks = scene.add.particles(0, 0, "soft", {
    speed: { min: 260, max: 820 }, lifespan: { min: 140, max: 380 }, gravityY: 1100, emitting: false, blendMode: "ADD",
    scaleX: { start: 0.42, end: 0.05 }, scaleY: 0.045, tint: [0xfff2c8, 0xffb84d, 0xff7a26],
    particleClass: class extends Phaser.GameObjects.Particles.Particle {
      update(...a) {
        const r = super.update(...a);
        this.angle = (Math.atan2(this.velocityY, this.velocityX) * 180) / Math.PI;
        return r;
      }
    },
  }).setDepth(50);
  const dust = scene.add.particles(0, 0, "soft", { speedX: { min: -70, max: 70 }, speedY: { min: -60, max: -10 }, lifespan: 480, emitting: false, scale: { start: 0.25, end: 0.9 }, alpha: { start: 0.22, end: 0 }, tint: 0xc9b79a }).setDepth(12);
  const motes = scene.add.particles(0, 0, "soft", {
    x: { min: -200, max: 2400 }, y: { min: -100, max: 1100 }, speedX: { min: -14, max: 22 }, speedY: { min: -16, max: 6 }, lifespan: 7000, quantity: 1, frequency: 140,
    scale: { min: 0.03, max: 0.09 }, alpha: { start: 0, end: 0.7, ease: (t) => Math.sin(t * Math.PI) }, tint: 0xffd9a0, blendMode: "ADD",
  }).setScrollFactor(0.2).setDepth(45);
  motes.fastForward?.(6000);
  const trail = scene.add.graphics().setBlendMode("ADD").setDepth(30);
  const shadowTex = "soft";

  let bodies = new Map();
  function body(f) {
    let b = bodies.get(f.id);
    if (!b) {
      const s = scene.add.sprite(0, 0, `${f.char.name}:idle`, 0).setDepth(f.team === "player" ? 11 : 10);
      const shadow = scene.add.image(0, 0, shadowTex).setTint(0x000000).setAlpha(0.5).setDepth(6);
      b = { s, shadow, blades: [], lean: 0 };
      bodies.set(f.id, b);
    }
    return b;
  }

  let t = 0;
  function layout() {
    const zoom = scene.scale.height / (VIEW_M * ppm);
    cam.setZoom(zoom);
    for (const l of layers) {
      // fixed layers are scaled by the camera too, so size them in world pixels
      const h = VIEW_M * ppm;
      const w = scene.scale.width / zoom;
      const tex = scene.textures.get(l.texture.key).getSourceImage();
      const s = (h * (l.spec.scale ?? 1)) / tex.height;
      l.setPosition((scene.scale.width - w) / 2, (scene.scale.height - h) / 2 + h * (1 - (l.spec.scale ?? 1)) + h * (l.spec.drop ?? 0));
      l.setSize(w + 2, tex.height * s).setTileScale(s);
    }
  }
  scene.scale.on("resize", layout);
  layout();
  const focus = { x: X(first.player.x), y: Z(first.player.z) };

  function drawFighter(sim, f, dt) {
    const b = body(f);
    if (f.gone) {
      b.s.setVisible(false);
      b.shadow.setVisible(false);
      return;
    }
    const clip = f.char.clips[f.clip];
    const sp = clip.sprite;
    const u = Math.min(f.t / clip.duration, 1);
    const i = Math.min(sp.frames - 1, Math.floor(u * (clip.loop ? sp.frames : sp.frames - 0.001)));
    const left = Math.cos(f.yaw) < 0;
    const scale = f.height / f.char.height;
    b.s.setTexture(`${f.char.name}:${f.clip}`, i).setFlipX(left);
    b.s.setOrigin(left ? 1 - sp.origin[0] / sp.w : sp.origin[0] / sp.w, sp.origin[1] / sp.h).setScale(scale);
    const shake = f.stop > 0 && f.state === "hurt" ? (Math.random() - 0.5) * 9 : 0;
    b.s.setPosition(X(f.x) + shake, Z(f.z));
    if (f.flash > 0.06) b.s.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    else b.s.setTint(f.def.tint ? Phaser.Display.Color.HexStringToColor(f.def.tint).color : 0xffffff).setTintMode(Phaser.TintModes.MULTIPLY);
    b.s.setAlpha(f.state === "dead" && f.team === "enemy" ? Math.max(0, 1 - Math.max(0, f.t - clip.duration) / 2) : f.invuln > 0.02 && f === sim.player && f.state !== "hurt" && Math.floor(t * 16) % 2 ? 0.55 : 1);
    const floor = sim.world.floorUnder(f.x, f.z + 0.05);
    const high = Math.max(0, f.z - floor);
    b.shadow.setVisible(floor > -50).setPosition(X(f.x), Z(floor) + 4).setScale(((1.3 * ppm) / 64) * scale * (1 - Math.min(0.6, high * 0.2)), 0.28).setAlpha(0.5 * b.s.alpha);
    // blade trail, only while the blade can cut
    if (f.state === "attack" && clip.window && f.t >= clip.window[0] - 0.05 && f.t <= clip.window[1] + 0.02) b.blades.push({ ...bladeAt(f, clip, f.t, true), life: 1 });
    for (const q of b.blades) q.life -= dt * 7;
    b.blades = b.blades.filter((q) => q.life > 0);
    const color = f.team === "player" ? 0xbfe3ff : 0xff9a6a;
    for (let k = 1; k < b.blades.length; k++) {
      const p = b.blades[k - 1];
      const q = b.blades[k];
      const mid = (s, w) => [X(s.base[0] + (s.tip[0] - s.base[0]) * w), Z(s.base[2] + (s.tip[2] - s.base[2]) * w)];
      for (const [w0, w1, a] of [[0.35, 0.8, 0.22], [0.8, 1, 0.7]]) {
        const [a1, a2, c2, c1] = [mid(p, w0), mid(p, w1), mid(q, w1), mid(q, w0)];
        trail.fillStyle(color, a * q.life).fillPoints([a1, a2, c2, c1].map(([x, y]) => ({ x, y })), true);
      }
    }
  }

  return {
    scene,
    onFrame: (cb) => (onFrame = cb),
    moveDir: (ix) => [Math.abs(ix) > 0.25 ? Math.sign(ix) : 0, 0],
    toScreen(x, _, z) {
      const v = cam.worldView;
      const s = { x: (X(x) - v.x) * cam.zoom, y: (Z(z) - v.y) * cam.zoom };
      return s.x < -50 || s.x > innerWidth + 50 ? null : s;
    },
    event(e, sim) {
      if (e.type === "hit") {
        const [x, , z] = e.point;
        const dir = Math.cos(e.angle) >= 0 ? 1 : -1;
        sparks.setParticleSpeed?.(dir);
        sparks.setEmitterAngle?.(dir > 0 ? { min: -60, max: 25 } : { min: 155, max: 240 });
        sparks.explode(e.kill ? 46 : 26, X(x), Z(z));
        const flash = scene.add.image(X(x), Z(z), "soft").setTint(0xffe9c0).setBlendMode("ADD").setDepth(49).setScale(e.kill ? 5 : 3.2);
        scene.tweens.add({ targets: flash, scale: 0.4, alpha: 0, duration: 130, onComplete: () => flash.destroy() });
        cam.shake(e.kill ? 190 : 110, (e.kill ? 0.009 : 0.005) * (e.e === sim.player ? 1.5 : 1));
      }
      if (e.type === "jump" || e.type === "dodge" || e.type === "step") dust.explode(e.type === "step" ? 1 : 6, X(e.f.x), Z(e.f.z));
      if (e.type === "telegraph") {
        const glint = scene.add.image(X(e.f.x), Z(e.f.z + e.f.height + 0.1), "soft").setTint(0xff5040).setBlendMode("ADD").setDepth(49).setScale(1.2);
        scene.tweens.add({ targets: glint, alpha: 0, scale: 0.2, duration: 360, onComplete: () => glint.destroy() });
      }
    },
    reset() {
      for (const b of bodies.values()) (b.s.destroy(), b.shadow.destroy());
      bodies = new Map();
    },
    draw(sim, dt) {
      t += dt;
      trail.clear();
      for (const f of sim.fighters) drawFighter(sim, f, dt);
      const p = sim.player;
      const ease = 1 - Math.exp(-5 * dt);
      focus.x += (X(p.x + Math.cos(p.yaw) * 1.1) - focus.x) * ease;
      focus.y += (Z(Math.max(p.z, p.safe.z - 1)) - ppm * (VIEW_M * 0.26) - focus.y) * ease;
      const half = scene.scale.width / cam.zoom / 2;
      const cx = Phaser.Math.Clamp(focus.x, X(sim.world.x0) + half, Math.max(X(sim.world.x0) + half, X(sim.world.x1) - half));
      cam.centerOn(cx, focus.y);
      for (const l of layers) l.tilePositionX = (cx * l.spec.depth) / l.tileScaleX;
      for (const [k, g] of glows.entries()) g.setAlpha(0.42 + 0.1 * Math.sin(t * 9 + k * 2.1) * Math.sin(t * 5.3 + k));
      goal.setAlpha(0.25 + 0.12 * Math.sin(t * 2));
    },
  };
}
