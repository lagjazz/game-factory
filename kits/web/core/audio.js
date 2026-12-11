// Several takes per sound, random pitch, never the same take twice running.
export class Sound {
  constructor(table) {
    this.table = table ?? {};
    this.buffers = {};
    this.last = {};
    this.ctx = null;
  }
  async unlock() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.8;
    const squash = this.ctx.createDynamicsCompressor();
    this.out.connect(squash).connect(this.ctx.destination);
    const load = async (url) => this.ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
    await Promise.all(Object.entries(this.table).map(async ([name, urls]) => {
      if (name === "music" || name === "ambience") return; // loops, started below
      this.buffers[name] = await Promise.all(urls.map(load));
    }));
    await Promise.all(["ambience", "music"].map(async (name) => {
      if (!this.table[name]) return;
      const src = this.ctx.createBufferSource();
      src.buffer = await load(this.table[name][0]);
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0.3;
      src.connect(g).connect(this.out);
      src.start();
    }));
  }
  play(name, volume = 1, pan = 0) {
    const list = this.buffers[name];
    if (!list?.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last[name]) i = (i + 1) % list.length;
    this.last[name] = i;
    const src = this.ctx.createBufferSource();
    src.buffer = list[i];
    src.playbackRate.value = 0.93 + Math.random() * 0.14;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    src.connect(g).connect(p).connect(this.out);
    src.start();
  }
}
