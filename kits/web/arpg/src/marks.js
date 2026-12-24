// What spells leave on the ground: a picture of the whole yard from above that is stamped by a hit and fades by itself.
// r = glowing cracks, g = frost, b = poison, a = soot. The ground shader reads it; any number of marks costs one sampler.
import * as THREE from "three";
import { HALF } from "./yard.js";

const SIZE = 1024;
const FADE = [0.2, 0.16, 0.26, 0.05];                    // per second: heat goes first of what stays, soot last

const full = (material) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material); m.frustumCulled = false; const s = new THREE.Scene(); s.add(m); return s; };

export function buildMarks(renderer) {
  const make = () => new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, depthBuffer: false });
  let now = make(), next = make();
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fade = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uOld: { value: null }, uBy: { value: new THREE.Vector4() } },
    vertexShader: "varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: "varying vec2 vU; uniform sampler2D uOld; uniform vec4 uBy; void main(){ gl_FragColor = max(texture2D(uOld, vU) - uBy, 0.); }" });
  const stamp = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uAt: { value: new THREE.Vector3() }, uWhat: { value: new THREE.Vector4() } },
    vertexShader: "varying vec2 vU; uniform vec3 uAt; void main(){ vU = position.xy; gl_Position = vec4(uAt.xy + position.xy * uAt.z, 0., 1.); }",
    fragmentShader: "varying vec2 vU; uniform vec4 uWhat; void main(){ gl_FragColor = uWhat * smoothstep(1., .25, length(vU)); }" });
  const fading = full(fade), stamping = full(stamp), wishes = [];
  return {
    get texture() { return now.texture; },
    /** at [x, z] metres, radius, [cracks, frost, poison, soot] 0 to 1 */
    stamp(at, radius, what) { wishes.push([at[0] / HALF, at[1] / HALF, radius / HALF, what]); },
    update(dt) {
      const before = renderer.getRenderTarget(), auto = renderer.autoClear;
      renderer.autoClear = false;
      fade.uniforms.uOld.value = now.texture;
      fade.uniforms.uBy.value.set(...FADE.map((f) => f * dt));
      renderer.setRenderTarget(next);
      renderer.render(fading, flat);
      for (const [x, y, r, what] of wishes.splice(0)) {
        stamp.uniforms.uAt.value.set(x, y, r);
        stamp.uniforms.uWhat.value.set(...what);
        renderer.render(stamping, flat);
      }
      renderer.setRenderTarget(before);
      renderer.autoClear = auto;
      [now, next] = [next, now];
    },
  };
}
