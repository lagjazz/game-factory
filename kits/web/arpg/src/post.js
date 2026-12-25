// The picture after the camera: contact shade, bloom of what really burns, filmic curve, cool shadows and warm lights.
import * as THREE from "three";
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { LOOK, vec } from "./look.js";

class Grade extends Effect {
  constructor() {
    super("Grade", `uniform float uTime; float gr(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
      void mainImage(const in vec4 c, const in vec2 uv, out vec4 o){ vec3 v = c.rgb; float l = dot(v, vec3(.2126, .7152, .0722));
        v = mix(vec3(l), v, ${LOOK.grade.colour.toFixed(3)});
        v += mix(${vec(LOOK.grade.lift)}, vec3(0.), smoothstep(0., .38, l));
        v *= mix(${vec(LOOK.grade.shadows)}, ${vec(LOOK.grade.lights)}, smoothstep(.04, .55, l));
        v = mix(v, v * v * (3. - 2. * v), ${LOOK.grade.contrast.toFixed(3)});
        v += (gr(uv) - .5) * .009; o = vec4(v, c.a); }`, { blendFunction: BlendFunction.NORMAL, uniforms: new Map([["uTime", new THREE.Uniform(0)]]) });
  }
  update(_r, _i, dt) { this.uniforms.get("uTime").value = (this.uniforms.get("uTime").value + dt) % 10; }
}

export function buildPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera);
  Object.assign(ao.configuration, { aoRadius: 0.9, distanceFalloff: 0.8, intensity: 3.2, halfRes: true, gammaCorrection: false });
  composer.addPass(ao);
  const bloom = new BloomEffect({ intensity: LOOK.bloom.strength, luminanceThreshold: LOOK.bloom.from, luminanceSmoothing: 0.35, mipmapBlur: true, radius: 0.72 });
  // one pixel that is no number would be spread by the bloom until the whole picture is black: it is taken out here
  const bright = bloom.luminancePass.fullscreenMaterial, asked = "float l=luminance(texel.rgb);";
  if (!bright.fragmentShader.includes(asked)) throw new Error("post.js: the bloom's first shader has changed, see where to put the guard");
  bright.fragmentShader = bright.fragmentShader.replace(asked, `if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.);${asked}`);
  composer.addPass(new EffectPass(camera, bloom,
    new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new Grade(), new VignetteEffect({ darkness: 0.62, offset: 0.24 }), new SMAAEffect()));
  return composer;
}
