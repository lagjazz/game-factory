// The shading of what the player cannot see or shoot: everything a level shot from his gun (sight.js, the same
// rule the bullets obey) cannot reach lies a little darker. One lookup row of distances, one screen effect that
// reads the depth buffer, so a wall in view stays lit and the room behind it goes dark. Do not edit: change
// game.json instead.
import * as THREE from "three";
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { eyeOf, sightFan } from "./sight.js";

export const RAYS = 360;
export const REACH = 40; // metres the fan looks
const SHADE = 0.7; // how dark what he cannot see lies: plain to read, never black
const EDGE = 0.35; // metres of soft edge where a shadow starts behind a wall

const FRAG = /* glsl */ `
uniform sampler2D fan;
uniform mat4 viewToWorld, clipToView;
uniform vec2 eye;
uniform float reach, shade, edge, on;
float hitAt(float a) { return texture2D(fan, vec2(a, 0.5)).r * reach; }
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  outputColor = inputColor;
  if (on < 0.5 || depth >= 0.9999) return;
  vec4 v = clipToView * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  vec3 w = (viewToWorld * vec4(v.xyz / v.w, 1.0)).xyz;
  vec2 d = vec2(w.x, -w.z) - eye; // map coordinates
  float r = length(d);
  if (r < 0.6) return;
  float a = fract(atan(d.y, d.x) / 6.2831853 + 1.0);
  // five taps across neighbouring angles: no spokes off the corners of walls
  float step = max(1.0 / ${RAYS}.0, 0.4 / max(r, 2.0) / 6.2831853);
  float seen = 0.0;
  float k[5] = float[5](0.08, 0.24, 0.36, 0.24, 0.08);
  for (int i = 0; i < 5; i++) seen += k[i] * (1.0 - smoothstep(hitAt(a + float(i - 2) * step) + 0.15, hitAt(a + float(i - 2) * step) + 0.15 + edge, r));
  float dark = (1.0 - seen) * shade;
  vec3 grey = vec3(dot(inputColor.rgb, vec3(0.3, 0.59, 0.11))); // out of sight: dim and drained of colour
  outputColor = vec4(mix(inputColor.rgb, grey, dark * 0.7) * (1.0 - dark) + vec3(0.004, 0.007, 0.016) * dark, inputColor.a);
}`;

export class SightShade extends Effect {
  constructor() {
    const pixels = new Uint16Array(RAYS * 4);
    const fan = new THREE.DataTexture(pixels, RAYS, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    Object.assign(fan, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, generateMipmaps: false });
    super("SightShade", FRAG, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map([
        ["fan", new THREE.Uniform(fan)],
        ["viewToWorld", new THREE.Uniform(new THREE.Matrix4())],
        ["clipToView", new THREE.Uniform(new THREE.Matrix4())],
        ["eye", new THREE.Uniform(new THREE.Vector2())],
        ["reach", new THREE.Uniform(REACH)],
        ["shade", new THREE.Uniform(SHADE)],
        ["edge", new THREE.Uniform(EDGE)],
        ["on", new THREE.Uniform(0)],
      ]),
    });
    Object.assign(this, { pixels, fanTexture: fan, distances: new Float32Array(RAYS), since: 1, from: null });
  }

  /** Each frame: where the player is, what he can see from his gun, and the camera to read depth with. */
  follow(sim, camera, dt, on = true) {
    const p = sim.player;
    this.uniforms.get("on").value = on && p.alive ? 1 : 0;
    this.uniforms.get("viewToWorld").value.copy(camera.matrixWorld);
    this.uniforms.get("clipToView").value.copy(camera.projectionMatrixInverse);
    this.uniforms.get("eye").value.set(p.x, p.y);
    const z = eyeOf(sim, p);
    const skip = sim.stance(p) !== "stand" && p.cover ? p.cover : null;
    const key = `${p.x.toFixed(2)},${p.y.toFixed(2)},${z},${skip?.id}`;
    this.since += dt;
    if (key === this.from || this.since < 1 / 30) return; // walls stand still: a new fan only when he moves, 30 a second at most
    this.from = key;
    this.since = 0;
    sightFan(sim.solids, p.x, p.y, z, this.distances, REACH, skip);
    for (let i = 0; i < RAYS; i++) this.pixels[i * 4] = THREE.DataUtils.toHalfFloat(this.distances[i] / REACH);
    this.fanTexture.needsUpdate = true;
  }
}
