// What is drawn for the first time. A shader that is built is not ready for good: Direct3D (and the card's driver) make
// it anew for each way it is used: another vertex layout, another blending, another kind of canvas. Such a first use
// stands still for seconds on Windows and leaves no new shader to count. This notes every first use, so the warm-up can
// be checked to leave none for the game (stall reports, perf.js), and a stall says what it was.

const layouts = new WeakMap();
/** A geometry's vertex layout in words. */
function layoutOf(g) {
  let l = layouts.get(g);
  if (l) return l;
  const kind = (a) => {
    const from = a.isInterleavedBufferAttribute ? a.data : a;
    return `${from.array.constructor.name.replace("Array", "")}${a.itemSize}${a.normalized ? "n" : ""}${from.isInstancedBufferAttribute || from.isInstancedInterleavedBuffer ? "i" : ""}`;
  };
  l = `${Object.entries(g.attributes).map(([n, a]) => `${n}:${kind(a)}`).sort().join(" ")}${g.index ? ` index:${g.index.array.constructor.name.replace("Array", "")}` : ""}`;
  layouts.set(g, l);
  return l;
}

const canvasOf = (t) => (t ? `${t.texture.type}/${t.texture.format}/${t.samples}/${t.depthBuffer ? 1 : 0}${t.stencilBuffer ? 1 : 0}${t.depthTexture ? "t" : ""}` : "screen");

/** Everything about a draw that the card may have to build a shader anew for. */
export function useOf(renderer, geometry, material, object) {
  const m = material;
  const state = [m.blending, m.blendSrc, m.blendDst, m.blendEquation, m.premultipliedAlpha, m.transparent, m.depthTest, m.depthWrite, m.depthFunc, m.colorWrite, m.side, m.polygonOffset, m.stencilWrite, m.wireframe].map((v) => (v === true ? 1 : v === false ? 0 : v)).join();
  const mode = object.isPoints ? "points" : object.isLineSegments || object.isLine ? "lines" : "triangles";
  const extra = object.isInstancedMesh ? (object.instanceColor ? "instances+colour" : "instances") : object.isSkinnedMesh ? "skinned" : "";
  return `${renderer.properties.get(m).currentProgram?.id ?? "?"}|${layoutOf(geometry)}|${mode} ${extra}|${state}|${canvasOf(renderer.getRenderTarget())}`;
}

/** Watches a renderer. taken(): first uses since the last call: [{at (ms), what, use}]. */
export function watchFirstUse(renderer) {
  const seen = new Set();
  const known = new WeakMap(); // object -> the draws of it already looked at: [shader, material, geometry, canvas, ...]
  let fresh = [];
  const draw = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    draw.call(this, camera, scene, geometry, material, object, group);
    // the same thing drawn the same way as before, as nearly every draw is: nothing to work out
    const canvas = renderer.getRenderTarget();
    const shader = renderer.properties.get(material).currentProgram; // one shadow material serves many kinds of thing
    let mine = known.get(object);
    if (!mine) known.set(object, (mine = []));
    for (let i = 0; i < mine.length; i += 4) if (mine[i] === shader && mine[i + 1] === material && mine[i + 2] === geometry && mine[i + 3] === canvas) return;
    if (mine.length < 32) mine.push(shader, material, geometry, canvas);
    const use = useOf(renderer, geometry, material, object);
    if (seen.has(use)) return;
    seen.add(use);
    if (fresh.length < 400) fresh.push({ at: performance.now(), what: `${object.name || object.type}/${material.name || material.type}`, use });
  };
  return {
    get size() {
      return seen.size;
    },
    taken() {
      const out = fresh;
      fresh = [];
      return out;
    },
  };
}
