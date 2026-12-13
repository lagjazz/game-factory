// A low thump made on the spot, laid under recorded gunshots and blasts: the punch felt in the chest
// that small speakers and short recordings lose. Silent until the sound is unlocked by a click.

/** @param {{ctx: AudioContext|null, out: AudioNode}} sound */
export function makeThump(sound) {
  return {
    /** size: 0.3 a rifle, 1 a grenade, 1.6 a tank shell; near: 1 at our feet, 0 far off. */
    play(size, near = 1) {
      const ctx = sound.ctx;
      if (!ctx || near <= 0.02) return;
      const t = ctx.currentTime;
      const dur = 0.12 + size * 0.5;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(110 - size * 25, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, 45 - size * 12), t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.min(1.2, 0.35 + size * 0.5) * near, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(sound.out);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    },
  };
}
