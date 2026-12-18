// Several takes per sound, random pitch, never the same take twice running. Distance dulls a sound; big ones echo.
const now = (ctx) => ctx.currentTime;

// the end melts into the start, so that the loop has no click
function seamless(ctx, buf) {
  const n = Math.floor(Math.min(0.6, buf.duration / 4) * buf.sampleRate);
  const out = ctx.createBuffer(buf.numberOfChannels, buf.length - n, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const [a, b] = [buf.getChannelData(c), out.getChannelData(c)];
    b.set(a.subarray(0, b.length));
    for (let i = 0; i < n; i++) b[i] = a[i] * Math.sqrt(i / n) + a[b.length + i] * Math.sqrt(1 - i / n);
  }
  return out;
}

// open country: a soft tail of two seconds, without highs
function echo(ctx) {
  const n = Math.floor(ctx.sampleRate * 2.2);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      low += (Math.random() * 2 - 1 - low) * (0.25 - 0.2 * t);
      d[i] = low * (1 - t) ** 3 * Math.min(1, i / 2000);
    }
  }
  const node = ctx.createConvolver();
  node.buffer = buf;
  return node;
}

export class Sound {
  constructor(table) {
    this.table = table ?? {};
    this.buffers = {};
    this.last = {};
    this.loops = {};
    this.ctx = null;
  }
  async unlock() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.8;
    const squash = this.ctx.createDynamicsCompressor();
    this.out.connect(squash).connect(this.ctx.destination);
    this.echo = echo(this.ctx);
    this.echo.connect(squash);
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
  // a sound that never stops; call it every frame with how loud it should be
  loop(name, volume) {
    if (!this.buffers[name]?.length) return;
    if (!this.loops[name]) {
      if (volume < 0.005) return;
      const src = this.ctx.createBufferSource();
      src.buffer = seamless(this.ctx, this.buffers[name][0]);
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.out);
      src.start();
      this.loops[name] = g;
    }
    this.loops[name].gain.setTargetAtTime(volume, now(this.ctx), 0.25);
  }
  // far: 0 close by, 1 very far off; tail: how much echo
  play(name, volume = 1, pan = 0, { far = 0, tail = 0, rate = 1 } = {}) {
    const list = this.buffers[name];
    if (!list?.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last[name]) i = (i + 1) % list.length;
    this.last[name] = i;
    const src = this.ctx.createBufferSource();
    src.buffer = list[i];
    src.playbackRate.value = (0.93 + Math.random() * 0.14) * rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    src.connect(g);
    let end = g;
    if (far > 0) {
      end = this.ctx.createBiquadFilter();
      end.type = "lowpass";
      end.frequency.value = 14000 * Math.pow(0.06, far);
      g.connect(end);
    }
    end.connect(p).connect(this.out);
    if (tail > 0) {
      const send = this.ctx.createGain();
      send.gain.value = tail;
      end.connect(send).connect(this.echo);
    }
    src.start();
  }
}
