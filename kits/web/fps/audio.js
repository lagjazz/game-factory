// Layered FPS audio & music manager for Iron Rift.
// Enforces strict audio lifecycle:
//   - Esc Pause: immediately silences music, ambience & world SFX; keeps UI clicks; restores cleanly on resume.
//   - Game Over: immediately stops music, ambience & world SFX; retains ending stings & menu UI clicks.
//   - Layered SFX with pitch jitter, stereo pan & synthesized WebAudio fallback if a take isn't loaded yet.

export class FpsAudio {
  constructor(soundMap = {}, musicMap = {}) {
    this.soundMap = soundMap;
    this.musicMap = musicMap;
    this.ctx = null;
    this.buffers = new Map();
    this.musicBuffers = new Map();
    this.worldGain = null;
    this.musicGain = null;
    this.uiGain = null;
    this.currentMusic = null;
    this.currentMusicKey = null;
    this.ambienceNode = null;
    this.ambienceGain = null;
    this.paused = false;
    this.gameOver = false;
    this.unlocked = false;
    this.lastTake = new Map();
  }

  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.worldGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = "lowpass";
      this.musicFilter.frequency.value = 18000;
      this.uiGain = this.ctx.createGain();
      this.worldGain.gain.value = 0.85;
      this.musicGain.gain.value = 0.36;
      this.uiGain.gain.value = 0.8;
      this.worldGain.connect(this.ctx.destination);
      this.musicGain.connect(this.musicFilter);
      this.musicFilter.connect(this.ctx.destination);
      this.uiGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      try { await this.ctx.resume(); } catch {}
    }
    this.unlocked = true;
    await this._preloadEssential();
  }

  async _decode(url) {
    if (!this.ctx) return null;
    try {
      const r = await fetch(url);
      if (!r.ok) return null;
      return await this.ctx.decodeAudioData(await r.arrayBuffer());
    } catch {
      return null;
    }
  }

  async _preloadEssential() {
    const jobs = [];
    for (const [name, takes] of Object.entries(this.soundMap || {})) {
      if (this.buffers.has(name)) continue;
      const list = Array.isArray(takes) ? takes : [takes];
      jobs.push(
        Promise.all(list.slice(0, 4).map((u) => this._decode(u))).then((arr) => {
          const valid = arr.filter(Boolean);
          if (valid.length) this.buffers.set(name, valid);
        })
      );
    }
    for (const [k, url] of Object.entries(this.musicMap || {})) {
      if (this.musicBuffers.has(k)) continue;
      jobs.push(
        this._decode(url).then((buf) => {
          if (buf) this.musicBuffers.set(k, buf);
        })
      );
    }
    await Promise.allSettled(jobs);
  }

  startAmbience() {
    if (!this.ctx || this.ambienceNode || this.gameOver) return;
    const buf = this.buffers.get("rain")?.[0];
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = this.paused ? 0 : 0.16;
    src.connect(g);
    g.connect(this.worldGain);
    src.start();
    this.ambienceNode = src;
    this.ambienceGain = g;
  }

  stopAmbience() {
    if (this.ambienceNode) {
      try { this.ambienceNode.stop(); } catch {}
      this.ambienceNode.disconnect();
      this.ambienceNode = null;
      this.ambienceGain = null;
    }
  }

  playMusic(key) {
    if (!this.ctx || this.gameOver) return;
    if (this.currentMusicKey === key && this.currentMusic) return;
    this.stopMusic();
    this.currentMusicKey = key;
    const buf = this.musicBuffers.get(key);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.musicGain);
    src.start();
    this.currentMusic = src;
    const t = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.setValueAtTime(this.paused ? 0 : 0.01, t);
    if (!this.paused) this.musicGain.gain.linearRampToValueAtTime(0.34, t + 0.6);
  }

  stopMusic() {
    if (this.currentMusic) {
      try { this.currentMusic.stop(); } catch {}
      this.currentMusic.disconnect();
      this.currentMusic = null;
    }
    this.currentMusicKey = null;
  }

  /** Esc Pause: silence music & world sounds, keep menu clicks, restore on resume. */
  setPaused(flag) {
    this.paused = !!flag;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.worldGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.cancelScheduledValues(t);
    if (this.paused) {
      this.worldGain.gain.setValueAtTime(0, t);
      this.musicGain.gain.setValueAtTime(0, t);
    } else if (!this.gameOver) {
      this.worldGain.gain.setTargetAtTime(0.85, t, 0.05);
      this.musicGain.gain.setTargetAtTime(0.34, t, 0.08);
    }
  }

  /** Game Over: immediately stop music, ambience & world SFX, retain ending stings & menu feedback. */
  enterGameOver(won) {
    this.gameOver = true;
    this.stopMusic();
    this.stopAmbience();
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.worldGain.gain.cancelScheduledValues(t);
      this.worldGain.gain.setValueAtTime(0, t);
      this.musicGain.gain.cancelScheduledValues(t);
      this.musicGain.gain.setValueAtTime(0, t);
    }
    this.playUi(won ? "win" : "lose", 0.85);
  }

  resetLifecycle() {
    this.gameOver = false;
    this.paused = false;
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.worldGain.gain.setValueAtTime(0.85, t);
      this.musicGain.gain.setValueAtTime(0.34, t);
    }
  }

  playUi(name, volume = 0.65) {
    if (!this.ctx) return;
    const list = this.buffers.get(name);
    if (list?.length) {
      const src = this.ctx.createBufferSource();
      src.buffer = list[Math.floor(Math.random() * list.length)];
      const g = this.ctx.createGain();
      g.gain.value = volume;
      src.connect(g);
      g.connect(this.uiGain);
      src.start();
    } else {
      this._synthFallback(name, volume, this.uiGain);
    }
  }

  /** VFX_AND_COMBAT_JUICE_SPEC: 120-200ms BGM Sidechain Ducking (-12 dB) on heavy/headshot kills! */
  duckMusic(ms = 140) {
    if (!this.ctx || !this.musicGain || this.paused || this.gameOver) return;
    const t = this.ctx.currentTime;
    const dur = Math.max(0.06, ms / 1000);
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.setValueAtTime(0.09, t);
    this.musicGain.gain.linearRampToValueAtTime(0.34, t + dur);
  }

  /** R24 Standard: 0.24s BGM Low-Pass Muffle (620 Hz) when player takes damage! */
  muffleMusic(ms = 240) {
    if (!this.ctx || !this.musicFilter || this.paused || this.gameOver) return;
    const t = this.ctx.currentTime;
    const dur = Math.max(0.1, ms / 1000);
    this.musicFilter.frequency.cancelScheduledValues(t);
    this.musicFilter.frequency.setValueAtTime(620, t);
    this.musicFilter.frequency.exponentialRampToValueAtTime(18000, t + dur);
  }

  playWorld(name, volume = 0.7, panOrPitch = 0, pitchJitter = 0.07) {
    if (!this.ctx || this.paused || this.gameOver) return;
    const list = this.buffers.get(name);
    if (list?.length) {
      let idx = Math.floor(Math.random() * list.length);
      if (list.length > 1 && idx === this.lastTake.get(name)) idx = (idx + 1) % list.length;
      this.lastTake.set(name, idx);
      const src = this.ctx.createBufferSource();
      src.buffer = list[idx];
      const basePitch = panOrPitch > 0.5 ? panOrPitch : 1.0;
      const pan = panOrPitch > 0.5 ? 0 : panOrPitch;
      src.playbackRate.value = basePitch * (1 + (Math.random() * 2 - 1) * pitchJitter);
      const g = this.ctx.createGain();
      g.gain.value = volume;
      src.connect(g);
      if (this.ctx.createStereoPanner) {
        const p = this.ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, pan));
        g.connect(p);
        p.connect(this.worldGain);
      } else {
        g.connect(this.worldGain);
      }
      src.start();
    } else {
      this._synthFallback(name, volume, this.worldGain);
    }
  }

  _synthFallback(name, volume, dest) {
    if (!this.ctx || !dest) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const presets = {
      click: ["triangle", 640, 880, 0.045],
      deny: ["sawtooth", 180, 120, 0.12],
      style: ["triangle", 520, 1040, 0.16],
      overdrive: ["sawtooth", 160, 740, 0.35],
      armor_break: ["sawtooth", 420, 95, 0.25],
      armor_charge: ["sine", 340, 680, 0.18],
      shell: ["sine", 2400, 1800, 0.06],
      slide: ["triangle", 220, 90, 0.18],
      win: ["triangle", 440, 880, 0.45],
      lose: ["sawtooth", 240, 95, 0.55],
    };
    const [type, f0, f1, dur] = presets[name] || ["square", 220, 90, 0.08];
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(Math.min(0.45, volume * 0.35), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }
}
