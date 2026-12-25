// What fills the air: snow, sparks, spores, blown sand, rain with lightning far off. One cloud of points, moved in its shader.
import * as THREE from "three";
import { LOOK } from "./look.js";
import { rng } from "./noise.js";
import { SCENE } from "./scene.js";

// many, colour, size, speed [x, y, z], sway, stretched, glows
const KINDS = {
  snow: [1500, [0.5, 0.56, 0.68], 0.045, [0.6, -1.5, 0.2], 0.5, 0, 0], embers: [420, [5, 1.5, 0.28], 0.035, [0.35, 0.9, -0.1], 0.7, 0, 1], spores: [520, null, 0.05, [0.12, 0.13, 0.05], 0.9, 0, 1],
  sand: [900, [0.36, 0.26, 0.15], 0.03, [6.5, -0.25, 1.4], 0.35, 1, 0], rain: [1700, [0.3, 0.38, 0.52], 0.02, [-2.2, -17, 0.8], 0, 1, 0], motes: [380, [0.5, 0.42, 0.3], 0.028, [0.15, 0.04, 0.06], 0.8, 0, 0],
};
export function buildWeather(scene, moon) {
  const kind = KINDS[SCENE.weather];
  if (!kind) return { update() {}, clear() {} };
  const [many, colour, size, speed, sway, long, glows] = kind, chance = rng(404), at = new Float32Array(many * 3), s = new Float32Array(many * 4), BOX = [34, 11, 28];
  for (let i = 0; i < many; i++) { at.set([chance() * BOX[0], chance() * BOX[1], chance() * BOX[2]], i * 3); const g = chance(); s.set([g, chance(), chance(), chance()], i * 4); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = many;
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 3)); g.setAttribute("aS", new THREE.InstancedBufferAttribute(s, 4));
  const vec = (c) => new THREE.Vector3(...c), u = { uTime: { value: 0 }, uEye: { value: new THREE.Vector3() }, uC: { value: vec(colour ?? LOOK.glow.one.map((v) => v * 2.4)) }, uD: { value: vec(colour ?? LOOK.glow.two.map((v) => v * 2.4)) } };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: glows || long ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `uniform float uTime; uniform vec3 uEye, uC, uD; attribute vec3 aAt; attribute vec4 aS; varying vec2 vU; varying vec4 vC; const vec3 B = vec3(${BOX.map((v) => v.toFixed(1)).join()}); const vec3 V = vec3(${speed.map((v) => v.toFixed(2)).join()});
      void main(){ vU = position.xy; vec3 p = aAt + V * uTime * (.7 + .6 * aS.x) + ${sway.toFixed(2)} * vec3(sin(uTime * .9 + aS.y * 40.), .4 * sin(uTime * .7 + aS.z * 40.), cos(uTime * .8 + aS.w * 40.)); vec3 o = vec3(uEye.x, 0., uEye.z) - B * vec3(.5, 0., .5); p = o + mod(p - o, B);
        vec4 c = viewMatrix * vec4(p, 1.); vec2 d = normalize((viewMatrix * vec4(V, 0.)).xy + 1e-4); float z = ${size.toFixed(3)} * (.5 + aS.z); c.xy += ${long ? "d * position.x * z * " + (SCENE.weather === "rain" ? "15." : "7.") + " + vec2(-d.y, d.x) * position.y * z * .5" : "position.xy * z"};
        float edge = smoothstep(0., .8, p.y) * smoothstep(B.y, B.y - 2., p.y); vC = vec4(mix(uC, uD, step(.6, aS.w)), edge * ${SCENE.weather === "embers" || SCENE.weather === "spores" ? "(.45 + .55 * sin(uTime * (1. + 3. * aS.x) + aS.y * 50.))" : "1."}); gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying vec2 vU; varying vec4 vC; void main(){ float r = ${long ? "max(0., 1. - abs(vU.x)) * max(0., 1. - abs(vU.y))" : "max(0., 1. - dot(vU, vU))"}; gl_FragColor = vec4(vC.rgb * ${glows || long ? "r * vC.a" : "1."}, r * vC.a * ${long ? ".55" : ".85"}); }` }));
  m.frustumCulled = false; m.renderOrder = 7;
  scene.add(m);
  const calm = moon.intensity, hue = moon.color.clone(), white = new THREE.Color(0.75, 0.85, 1);
  let due = 4, bright = 0, then = null, clearing = false;
  return {
    /** Set by the game: called with how strong a flash is, for the thunder. */
    set thunder(f) { then = f; },
    /** The storm is over: the light belongs to somebody else from now on. */
    clear() { clearing = true; },
    update(dt, t, eye) {
      u.uTime.value = t; u.uEye.value.copy(eye);
      if (SCENE.weather !== "rain" || clearing) return;
      if ((due -= dt) < 0) { bright = 0.6 + Math.random() * 0.8; due = Math.random() < 0.45 ? 0.12 + 0.1 * Math.random() : 4 + 8 * Math.random(); if (due > 1) then?.(bright); }
      bright *= Math.exp(-7 * dt);
      moon.intensity = calm * (1 + 5 * bright); moon.color.copy(hue).lerp(white, Math.min(1, bright));
    },
  };
}
