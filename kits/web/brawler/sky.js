// The sky behind a chapter whose light changes (looks.js): the haze's own colour at the horizon, so roofs melt into it,
// deepening to the look's zenith, with the sun's glow where it stands and a few long streaks of cloud. One draw.
import * as THREE from "three";

export function makeSky(scene) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    uniforms: { uLow: { value: new THREE.Color() }, uHigh: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uWay: { value: new THREE.Vector3(0, 1, 0) }, uGlow: { value: 0.5 }, uTime: { value: 0 } },
    vertexShader: "varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }",
    fragmentShader: `varying vec3 vD; uniform vec3 uLow, uHigh, uSun, uWay; uniform float uGlow, uTime;
      // long streaks, from sines bent by sines: value noise shows its grid once it is stretched this far
      float streak(vec2 p) {
        p.y += 0.55 * sin(p.x * 0.9 + 1.3 * sin(p.x * 0.37)) + 0.22 * sin(p.x * 2.7 + p.y * 0.6);
        float a = sin(p.y * 1.25 + 0.8 * sin(p.x * 0.55)) * 0.5 + 0.5;
        float b = sin(p.x * 1.15 + 1.7 * sin(p.y * 0.7) + 2.0) * 0.5 + 0.5;
        float c = sin(p.x * 3.9 + p.y * 2.1 + 1.5 * sin(p.y * 1.9)) * 0.5 + 0.5;
        return a * (0.55 + 0.45 * b) * (0.8 + 0.2 * c);
      }
      void main() {
        vec3 d = normalize(vD);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 c = mix(uLow, uHigh, smoothstep(0.0, 0.42, up));
        float near = max(dot(normalize(vec3(d.x, d.y * 1.7, d.z)), normalize(vec3(uWay.x, uWay.y * 1.7, uWay.z))), 0.0);
        c += uSun * uGlow * (0.55 * pow(near, 5.0) * (1.0 - up) + 0.5 * pow(near, 60.0));
        vec2 q = vec2(atan(d.z, d.x) * 5.0 + uTime * 0.004, up * 26.0);
        float cloud = smoothstep(0.5, 0.95, streak(q)) * smoothstep(0.03, 0.14, up) * smoothstep(0.75, 0.3, up);
        c = mix(c, mix(uLow, uSun, 0.45 * near + 0.2) * 1.12, cloud * 0.55);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  dome.layers.enable(1); // the canal mirrors it (canal.js FAR)
  scene.add(dome);
  const u = mat.uniforms;
  return {
    /** @param look looks.js  @param way where the sunlight goes (three.js space) */
    light(look, way) {
      u.uLow.value.set(look.fog);
      u.uHigh.value.set(look.zenith ?? look.fog);
      u.uSun.value.set(look.sun);
      u.uWay.value.copy(way).negate();
      u.uGlow.value = look.glow ?? 0.4;
    },
    update(t) {
      u.uTime.value = t;
    },
  };
}
