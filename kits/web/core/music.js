// The score: one piece at a time by its cue ("street", "fight", "boss"...), each looped by melting its end into its
// beginning, and one cue melting into the next. Streams, so five long pieces cost no memory. A cue may have several
// takes: another() plays the next one, and the choice is remembered in this browser.
const MELT = 1.6; // seconds a cue takes to give way to the next
const SEAM = 2.2; // seconds of the end that overlap the start of the next round
const KEEP = "gf-music-takes";

export class Music {
  constructor(table = {}, volume = 0.42) {
    this.table = Object.fromEntries(Object.entries(table).map(([k, v]) => [k, [v].flat()]));
    this.volume = volume;
    this.cue = null;
    this.live = []; // {el, gain (0..1), want, cue}
    this.duck = 1;
    this.on = false;
    try {
      this.takes = JSON.parse(localStorage.getItem(KEEP) ?? "{}");
    } catch {
      this.takes = {};
    }
  }

  urlOf(cue) {
    const list = this.table[cue];
    return list?.length ? list[(this.takes[cue] ?? 0) % list.length] : null;
  }

  /** The browser lets sound out from the first click on. */
  unlock() {
    this.on = true;
    if (this.cue) this.start(this.cue);
  }

  play(cue) {
    if (cue === this.cue) return;
    this.cue = cue;
    if (this.on) this.start(cue);
  }

  start(cue) {
    for (const l of this.live) l.want = 0;
    const url = this.urlOf(cue);
    if (!url) return;
    const el = new Audio(url);
    el.volume = 0;
    el.play().catch(() => {});
    this.live.push({ el, gain: 0, want: 1, cue });
  }

  /** The next take of what is playing: {cue, take, of}. */
  another() {
    const list = this.table[this.cue] ?? [];
    if (!list.length) return null;
    this.takes[this.cue] = ((this.takes[this.cue] ?? 0) + 1) % list.length;
    try {
      localStorage.setItem(KEEP, JSON.stringify(this.takes));
    } catch {
      // a private window keeps nothing: the choice lasts as long as the page
    }
    if (list.length > 1) this.start(this.cue);
    return { cue: this.cue, take: this.takes[this.cue] + 1, of: list.length };
  }

  update(dt) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      const { duration, currentTime } = l.el;
      if (l.want && duration && currentTime > duration - SEAM && !l.over) {
        l.over = true; // the end: the same piece begins again under it
        this.start(l.cue);
      }
      l.gain += Math.sign(l.want - l.gain) * Math.min(Math.abs(l.want - l.gain), dt / MELT);
      l.el.volume = Math.max(0, Math.min(1, Math.sin((l.gain * Math.PI) / 2) * this.volume * this.duck));
      if (!l.want && l.gain <= 0) {
        l.el.pause();
        l.el.removeAttribute("src");
        this.live.splice(i, 1);
      }
    }
  }
}
