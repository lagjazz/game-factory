// What magic does to the picture itself: rings of pressure that bend it, a hole that swallows it, time that stands still.
import * as THREE from "three";
import { BlendFunction, Effect, EffectPass } from "postprocessing";

const RINGS = 4;
class Warp extends Effect {
  constructor() {
    super("Warp", `
      uniform vec4 uRing[${RINGS}];      // screen x, y, radius, strength
      uniform vec4 uHole;                // screen x, y, radius, strength
      uniform vec4 uStop;                // screen x, y, radius reached, how much
      uniform float uAspect; uniform float uShift;
      vec2 off(vec2 uv){ vec2 o = vec2(0.);
        for (int i = 0; i < ${RINGS}; i++) { vec2 d = (uv - uRing[i].xy) * vec2(uAspect, 1.); float r = length(d), w = .025 + uRing[i].z * .13; float k = smoothstep(w, 0., abs(r - uRing[i].z)); o += normalize(d + 1e-5) / vec2(uAspect, 1.) * k * k * uRing[i].w; }
        vec2 d = (uv - uHole.xy) * vec2(uAspect, 1.); float r = length(d), q = uHole.z / max(r, 1e-4); float pull = uHole.w * q * q * smoothstep(uHole.z * 6., uHole.z, r) * .5; float a = uHole.w * 2.2 * exp(-r / max(uHole.z * 1.5, 1e-4));
        vec2 t = mat2(cos(a), -sin(a), sin(a), cos(a)) * d; o += (d * (1. - min(pull, .95)) - d + (t - d) * .5) / vec2(uAspect, 1.); return -o; }
      void mainUv(inout vec2 uv){ uv += off(uv); }
      void mainImage(const in vec4 c, const in vec2 uv, out vec4 o){ vec3 v = c.rgb;
        float s = length(off(vUv)); if (s > .0008) { vec2 e = normalize(off(vUv)) * min(s, .02) * .35; v.r = texture2D(inputBuffer, uv + e).r; v.b = texture2D(inputBuffer, uv - e).b; }
        vec2 d = (vUv - uStop.xy) * vec2(uAspect, 1.); float r = length(d), in_ = smoothstep(uStop.z + .01, uStop.z - .03, r) * uStop.w; float l = dot(v, vec3(.2126,.7152,.0722));
        vec3 cold = pow(vec3(l), vec3(.92)) * vec3(.62,.80,1.12); v = mix(v, cold, in_ * .86); v += vec3(.35,.6,1.) * smoothstep(.05, 0., abs(r - uStop.z)) * uStop.w * step(uStop.z, 1.6) * .8;
        v += vec3(1.,.93,.8) * uShift; o = vec4(v, c.a); }`,
      { blendFunction: BlendFunction.NORMAL, uniforms: new Map([["uRing", new THREE.Uniform(Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, 0, 0)))], ["uHole", new THREE.Uniform(new THREE.Vector4())], ["uStop", new THREE.Uniform(new THREE.Vector4())], ["uAspect", new THREE.Uniform(1.78)], ["uShift", new THREE.Uniform(0)]]) });
  }
}

export function buildWarp(composer, camera) {
  const fx = new Warp(), pass = new EffectPass(camera, fx), u = (k) => fx.uniforms.get(k).value, rings = [], V = new THREE.Vector3();
  composer.addPass(pass, 2);                                // after the contact shade, before the bloom; never last: a last pass left out draws nothing
  let hole = null, stop = null, flash = 0;
  const seen = (p) => { V.copy(p).project(camera); return [V.x * 0.5 + 0.5, V.y * 0.5 + 0.5]; };
  const metre = (p) => { const [x0, y0] = seen(p); V.copy(p).add(new THREE.Vector3(0, 1, 0)).project(camera); return Math.abs(V.y * 0.5 + 0.5 - y0) + 0 * x0; };
  return {
    pass,
    /** A wave of pressure from a place: metres it reaches, how hard it bends. */
    ring(at, reach = 6, strength = 0.03, seconds = 0.55) { rings.unshift({ at: at.clone(), reach, strength, seconds, t: 0 }); rings.length = Math.min(rings.length, RINGS); },
    /** A hole that bends the picture round itself; call again to move it, with 0 to close it. */
    hole(at, radius, strength) { hole = strength > 0 ? { at: at.clone(), radius, strength } : null; },
    stop(at, seconds) { stop = { at: at.clone(), t: 0, seconds }; },
    flash(k) { flash = Math.max(flash, k); },
    update(dt) {
      u("uRing").forEach((v, i) => { const r = rings[i]; if (!r) return v.set(0, 0, 0, 0); r.t += dt; const k = r.t / r.seconds; v.set(...seen(r.at), metre(r.at) * r.reach * (1 - (1 - k) ** 2) * 1.2, r.strength * Math.max(0, 1 - k)); });
      while (rings.length && rings.at(-1).t > rings.at(-1).seconds) rings.pop();
      if (hole) u("uHole").set(...seen(hole.at), metre(hole.at) * hole.radius, hole.strength); else u("uHole").set(0, 0, 0, 0);
      if (stop) { stop.t += dt; const out = Math.min(1, Math.max(0, (stop.seconds - stop.t) / 0.5)); u("uStop").set(...seen(stop.at), Math.min(2.4, stop.t * 3.2), out); if (stop.t > stop.seconds) stop = null; } else u("uStop").set(0, 0, 0, 0);
      fx.uniforms.get("uAspect").value = camera.aspect;
      flash *= Math.exp(-11 * dt); fx.uniforms.get("uShift").value = flash > 0.004 ? flash : 0;
      pass.enabled = !!(rings.length || hole || stop || flash > 0.004);
    },
  };
}
