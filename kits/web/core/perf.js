// Stall reports (every kind of game): frames that took too long and what changed during them, frames per second, the
// graphics card and the load times, posted to /__perf where `gf web-serve` writes them to PROJECT/perf.log. A stall on
// another computer can then be read where the game was built. Silent under automation (the gates) and off with ?noperf.
const LONG = 200; // ms: a frame this long is a stall worth a line
const SEND_EVERY = 10000; // ms

function gpuOf() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const out = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return String(out ?? "no webgl2");
  } catch (e) {
    return `unknown: ${e}`;
  }
}

/** Counts the renderer keeps: a stall with new programs is shaders being built, with new textures an upload. */
function counts(gf) {
  const r = gf.view?.renderer ?? gf.renderer;
  if (!r) return null;
  return { programs: r.info.programs?.length ?? 0, textures: r.info.memory.textures, geometries: r.info.memory.geometries, calls: r.info.render.calls };
}

export function startPerf(gf) {
  const query = new URLSearchParams(location.search);
  if (navigator.webdriver || query.has("noperf")) return;
  const t0 = performance.now();
  const sec = (t) => Math.round((t - t0) / 100) / 10;
  const report = {
    page: location.pathname + location.search, ua: navigator.userAgent, gpu: gpuOf(),
    screen: [screen.width, screen.height, devicePixelRatio], cores: navigator.hardwareConcurrency ?? null,
    memory_gb: navigator.deviceMemory ?? null, ready_at: null, long: [], fps: [], loads: [],
  };
  let dirty = true;
  let last = performance.now();
  let before = null;
  let frames = 0;
  let late = 0;
  let recent = [];
  let windowStart = last;
  const fetched = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) fetched.push({ name: e.name.replace(location.origin, ""), end: e.responseEnd, ms: Math.round(e.duration), kb: Math.round((e.transferSize || e.encodedBodySize || 0) / 1024) });
  }).observe({ type: "resource", buffered: true });
  // what the browser itself says of a long frame: which script ran and for how long, or that it was no script at all
  const blamed = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration < LONG) continue;
        const scripts = [...(e.scripts ?? [])].sort((a, b) => b.duration - a.duration).slice(0, 3)
          .map((s) => `${Math.round(s.duration)}ms ${s.invokerType} ${s.invoker} ${s.sourceFunctionName || ""}@${s.sourceCharPosition ?? ""} forced ${Math.round(s.forcedStyleAndLayoutDuration ?? 0)}`);
        blamed.push({ at: sec(e.startTime + e.duration), ms: Math.round(e.duration), blocking: Math.round(e.blockingDuration ?? 0), scripts });
        if (blamed.length > 60) blamed.shift();
        dirty = true;
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // an older browser: the stalls are still counted below
  }
  // the browser's graphics process hung and was started again: everything on the card is gone and is built anew in play
  report.lost = [];
  for (const type of ["webglcontextlost", "webglcontextrestored"]) {
    document.addEventListener(type, () => (report.lost.push([sec(performance.now()), type.slice(12)]), (dirty = true)), true);
  }
  const tick = (now) => {
    const gap = now - last;
    const c = counts(gf);
    const fresh = gf.uses?.taken() ?? []; // drawn in a new way since the last frame (firstuse.js)
    if (fresh.length) ((late += fresh.length), (recent = [...recent, ...fresh].slice(-12)));
    recent = recent.filter((f) => f.at > last - 1500);
    if (report.ready_at === null && gf.ready) ((report.ready_at = sec(now)), (dirty = true));
    if (gap > LONG) {
      const during = fetched.filter((f) => f.end > last && f.end <= now).map((f) => `${f.name} ${f.kb}kB`);
      const diff = c && before ? Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v - before[k]]).filter(([k, v]) => v && k !== "calls")) : null;
      report.long.push({ at: sec(now), ms: Math.round(gap), phase: gf.ready ? String(gf.sim?.state ?? "play") : "loading", new: diff, files: during.slice(0, 8), fresh: recent.map((f) => `${f.what} ${f.use}`).slice(0, 6) });
      if (report.long.length > 200) report.long.shift();
      dirty = true;
    }
    frames += 1;
    if (now - windowStart > 5000) {
      report.fps.push([sec(now), Math.round((frames * 1000) / (now - windowStart)), c?.calls ?? null]);
      if (report.fps.length > 120) report.fps.shift();
      frames = 0;
      windowStart = now;
      dirty = true;
    }
    before = c;
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const send = (beacon = false) => {
    if (!dirty) return;
    dirty = false;
    report.loads = fetched.slice().sort((a, b) => b.ms - a.ms).slice(0, 15).map((f) => [f.name, f.ms, f.kb]);
    report.errors = gf.errors.slice(-10);
    report.sharp = (gf.view?.renderer ?? gf.renderer)?.getPixelRatio() ?? null; // lower than the screen's: quality.js stepped in
    report.blamed = blamed;
    report.late = late; // ways of drawing that came up only in play
    report.warmed = gf.warmed ?? null; // what the warm-up took on this card (warm.js)
    const body = JSON.stringify(report);
    if (beacon && navigator.sendBeacon) navigator.sendBeacon("/__perf", new Blob([body], { type: "application/json" }));
    else fetch("/__perf", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
  };
  setInterval(send, SEND_EVERY);
  addEventListener("pagehide", () => send(true));
}
