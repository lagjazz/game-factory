// The light a blade leaves: drawn from the path the blade is known to take, back from this moment, so that it is the same
// smooth arc at any number of frames a second.
import * as THREE from "three";
import { bladeAt } from "../../../core/hit.js";
import { height } from "../yard.js";

const CUTS = 26, POOL = 5, LONG = 0.17, AFTER = 0.13;       // samples, blades at once, seconds of path shown, seconds to fade
/** The path is known 30 times a second: its corners are rounded off. */
function soft(f, c, t) {
  const all = [-0.03, -0.015, 0, 0.015, 0.03].map((d) => bladeAt(f, c, t + d, false)), mean = (k) => [0, 1, 2].map((j) => all.reduce((s, b) => s + b[k][j], 0) / 5);
  return { base: mean("base"), tip: mean("tip") };
}

export function buildRibbons(scene) {
  const index = [];
  for (let i = 0; i < CUTS - 1; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexColors: false,
    vertexShader: "attribute vec2 aK; attribute vec3 aTone; varying vec2 vK; varying vec3 vT; void main(){ vK = aK; vT = aTone; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }",
    fragmentShader: "varying vec2 vK; varying vec3 vT; void main(){ vec2 k = clamp(vK, 0., 1.); float edge = smoothstep(0., .75, k.y) * smoothstep(1., .93, k.y); float a = pow(k.x, 2.2) * (.22 * edge + 1.1 * pow(k.y, 9.) * smoothstep(1., .97, k.y)); gl_FragColor = vec4(vT * a, a); }" });
  const pool = Array.from({ length: POOL }, () => {
    const g = new THREE.BufferGeometry(), k = new Float32Array(CUTS * 4);
    for (let i = 0; i < CUTS; i++) k.set([i / (CUTS - 1), 0, i / (CUTS - 1), 1], i * 4);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(CUTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aTone", new THREE.BufferAttribute(new Float32Array(CUTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aK", new THREE.BufferAttribute(k, 2));
    g.setIndex(index);
    const m = new THREE.Mesh(g, material);
    m.frustumCulled = false; m.renderOrder = 6; m.visible = false;
    scene.add(m);
    return m;
  });
  return {
    draw(sim, ahead) {
      let n = 0;
      for (const f of sim.fighters) {
        const c = f.char.clips[f.clip], w = c?.window;
        if (f.state !== "attack" || !w || n >= POOL) continue;
        const t = f.t + (f.stop > 0 ? 0 : ahead - 1 / 60), from = w[0] - 0.03;
        if (t < from || t > w[1] + AFTER) continue;
        const m = pool[n++], p = m.geometry.attributes.position, q = m.geometry.attributes.aTone, end = Math.min(t, w[1] + 0.03), fade = Math.min(1, 1 - (t - w[1]) / AFTER);
        const tone = (f.team === "player" ? (f.move?.big || f.move?.whirl ? [3.4, 4.2, 6.2] : [1.9, 2.6, 4]) : f.def.poise ? [4.2, 1.2, 0.3] : [2.6, 1.3, 0.75]).map((v) => v * fade), up = height(f.x, -f.y);
        for (let i = 0; i < CUTS; i++) {
          const b = soft(f, c, Math.max(from, end - LONG * (1 - i / (CUTS - 1)))), k = 0.3;
          p.setXYZ(i * 2, b.base[0] + (b.tip[0] - b.base[0]) * k, up + b.base[2] + (b.tip[2] - b.base[2]) * k, -(b.base[1] + (b.tip[1] - b.base[1]) * k));
          p.setXYZ(i * 2 + 1, b.tip[0], up + b.tip[2], -b.tip[1]);
          q.setXYZ(i * 2, ...tone); q.setXYZ(i * 2 + 1, ...tone);
        }
        p.needsUpdate = q.needsUpdate = true;
        m.visible = true;
      }
      for (; n < POOL; n++) pool[n].visible = false;
    },
  };
}
