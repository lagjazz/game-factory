// Paving, mud and dry litter in one surface. Where two meet, the higher grain wins, so mud lies in the joints of the paving first.
// Water stands in the low places and is flat and dark.
import * as THREE from "three";
import { LOOK, vec } from "./look.js";
import { layered } from "./textures.js";
import { SCENE } from "./scene.js";
import { HALF, grassy, height, paved, wet } from "./yard.js";

const MAP = 512;

function masks() {
  const d = new Uint8Array(MAP * MAP * 4);
  for (let j = 0; j < MAP; j++)
    for (let i = 0; i < MAP; i++) {
      const x = ((i + 0.5) / MAP - 0.5) * 2 * HALF, z = ((j + 0.5) / MAP - 0.5) * 2 * HALF;
      d.set([paved(x, z) * 255, grassy(x, z) * 255, wet(x, z) * 255, 255], (j * MAP + i) * 4);
    }
  const t = new THREE.DataTexture(d, MAP, MAP);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export const groundUniforms = { uTime: { value: 0 }, uMarks: { value: null } };   // uMarks: what spells left behind (marks.js)

export async function buildGround(scene, renderer) {
  const { colour, relief } = await layered(SCENE.surfaces, renderer);
  const geometry = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, 260, 260).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  Object.assign(groundUniforms, { uColour: { value: colour }, uRelief: { value: relief }, uMask: { value: masks() } });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, groundUniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt; varying vec3 vUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position; vUp = normal;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      precision highp sampler2DArray;
      varying vec3 vAt; varying vec3 vUp;
      uniform sampler2DArray uColour, uRelief; uniform sampler2D uMask, uMarks; uniform float uTime;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
      const mat2 TURN = mat2(.8, -.6, .6, .8);                 // each octave turned: no squares along the axes
      float fb(vec2 p){ vec2 a = TURN * p, b = TURN * a * 2.1 + 7., c = TURN * b * 2.05 + 3.; return .5 * vn(a) + .3 * vn(b) + .2 * vn(c); }
      vec4 gCol, gRel, gMark; float gWater, gDamp, gSnow;`)
      .replace("#include <map_fragment>", `
      {
        vec2 at = vAt.xz; vec2 uv = vec2(at.x, -at.y);
        vec3 m = texture2D(uMask, at / ${(2 * HALF).toFixed(1)} + 0.5).rgb;
        float grain = fb(at * 1.7), broad = fb(at * 0.31 + 9.);
        vec2 u0 = uv / 3.3, u1 = uv / 1.9, u2 = uv / 1.55;
        vec4 c0 = texture(uColour, vec3(u0, 0.)), c1 = texture(uColour, vec3(u1, 1.)), c2 = texture(uColour, vec3(u2, 2.));
        vec4 r0 = texture(uRelief, vec3(u0, 0.)), r1 = texture(uRelief, vec3(u1, 1.)), r2 = texture(uRelief, vec3(u2, 2.));
        // single slabs differ a little in tone
        float slab = vn(at * 1.05 + 30.);
        c0.rgb = mix(vec3(dot(c0.rgb, vec3(.33))), c0.rgb, .55) * (1.12 + .5 * (slab - .5)) * mix(${vec(LOOK.ground.paving)}, ${vec(LOOK.ground.pavingOld)}, broad);
        c0.rgb *= mix(.3, 1.08, smoothstep(.18, .52, c0.a));
        c1.rgb = mix(vec3(dot(c1.rgb, vec3(.33))), c1.rgb, .5) * ${vec(LOOK.ground.mud)};
        c2.rgb *= ${vec(LOOK.ground.litter)};
        float w0 = m.r * 1.25 + .1 + .55 * c0.a, w1 = (1. - m.r) * .95 + .28 * (grain - .5) + .5 * c1.a + .12, w2 = m.g * 1.1 + .4 * c2.a + .2 * (grain - .5);
        float top = max(w0, max(w1, w2)) - .16;
        vec3 w = max(vec3(w0, w1, w2) - top, 0.); w /= w.x + w.y + w.z;
        gCol = c0 * w.x + c1 * w.y + c2 * w.z; gRel = r0 * w.x + r1 * w.y + r2 * w.z;
        gCol.rgb *= .72 + .56 * broad;
        float low = m.b + .16 * (grain - .5) - .38 * (gCol.a - .5);
        gWater = smoothstep(.56, .64, low); gDamp = smoothstep(.12, .56, low);
        diffuseColor.rgb = gCol.rgb * mix(1., .62, gDamp) * mix(1., ${SCENE.liquid === "lava" ? ".05" : ".6"}, gWater);
        // snow fills the low grain first and thins out in patches where the wind took it
        gSnow = smoothstep(.42, .6, ${(0.75 * SCENE.snow).toFixed(3)} + .55 * (broad - .5) + .3 * (grain - .5) - .3 * (gCol.a - .5)) * step(.01, ${SCENE.snow.toFixed(3)});
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.185, .205, .245) * (.82 + .3 * grain), gSnow); gWater *= 1. - gSnow; gDamp *= 1. - gSnow;
        // marks: r glowing cracks, g frost, b poison, a soot. Their edge follows the grain of the ground, not the stamp's circle
        gMark = texture2D(uMarks, at / ${(2 * HALF).toFixed(1)} + .5); float bite = .55 * (fb(at * 3.1) - .5) + .4 * (gCol.a - .5);
        gMark = clamp((gMark + bite * step(.01, gMark)) * 1.35, 0., 1.);
        diffuseColor.rgb *= 1. - .82 * gMark.a;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30,.37,.46) * (.35 + 1.1 * gCol.a), gMark.g * .72);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07,.13,.02), gMark.b * .7);
        gWater *= 1. - max(gMark.g, gMark.a);
      }`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix(mix(clamp(gRel.b * .95 + .05, .5, 1.), .34 + .25 * gRel.b, gDamp), .09, gWater);
      roughnessFactor = mix(roughnessFactor, .32, gMark.g * .8); roughnessFactor = mix(roughnessFactor, .18, gMark.b * .75);`)
      .replace("#include <normal_fragment_maps>", `
      {
        vec3 n = normalize(vec3((gRel.rg * 2. - 1.) * mix(1.35, .8, gDamp) * (1. - .7 * gSnow), 1.));
        vec2 q = vAt.xz * 2.6; float e = .12, t = uTime * .35;
        vec2 rip = vec2(vn(q + vec2(e, t)) - vn(q - vec2(e, -t)), vn(q + vec2(t, e)) - vn(q + vec2(t, -e))) * .16;
        n = normalize(mix(n, vec3(rip, 1.), gWater));
        vec3 up = normalize(vUp);
        vec3 world = normalize(up * n.z + vec3(1., 0., 0.) * n.x + vec3(0., 0., -1.) * n.y);
        normal = normalize((viewMatrix * vec4(world, 0.)).xyz);
      }`)
      .replace("#include <emissivemap_fragment>", `
      { // what still water mirrors at this angle: torn, moonlit cloud high up behind the scene
        vec2 c = vAt.xz * vec2(.22, .3) + (vec2(fb(vAt.xz * 1.3 + uTime * .08), fb(vAt.zx * 1.3 - uTime * .08)) - .5) * .3 + vec2(uTime * .012, 0.);
        float cloud = smoothstep(.42, .78, fb(c * 1.7)) ; float glint = pow(fb(vAt.xz * 7. + uTime * .3) * fb(vAt.zx * 17.) * 1.8, 2.);
        float lava = ${SCENE.liquid === "lava" ? "gWater" : "0."}; gWater -= lava;
        if (lava > .001) { // a skin of black crust that tears open where the melt moves under it
          vec2 f = vAt.xz * .55; float d = uTime * .05; vec2 bend = vec2(fb(f * 1.3 + d), fb(f.yx * 1.3 - d)) - .5; float a = fb(f * 1.6 + bend * 1.9 + vec2(d, -d * .7)), b = fb(f * 5. + bend * 3. - d * 2.);
          float tear = 1. - smoothstep(.0, .13, abs(a - .5)); float hot = clamp(tear * (.55 + .8 * b) + .22 * smoothstep(.6, .85, b) + .5 * smoothstep(.9, .25, lava), 0., 1.3);
          totalEmissiveRadiance += (vec3(.10,.012,.003) + vec3(1.9,.30,.03) * hot * hot + vec3(2.2,1.15,.25) * smoothstep(.8, 1.25, hot)) * lava * (.85 + .3 * vn(vAt.xz + uTime * .6)); }
        totalEmissiveRadiance += ${vec(LOOK.water.mirror)} * (.24 + .6 * cloud) * gWater + vec3(.10,.15,.28) * glint * cloud * gDamp * 1.2;
        float ridge = 1. - abs(2. * fb(vAt.xz * 1.9 + 3.) - 1.); float crack = smoothstep(.86, .985, ridge) + .5 * smoothstep(.9, .99, 1. - abs(2. * fb(vAt.zx * 4.3) - 1.));
        totalEmissiveRadiance += vec3(5.5, 1.15, .16) * crack * gMark.r * (.7 + .5 * vn(vAt.xz * 3. + uTime * 1.7)) + vec3(.02,.05,.09) * gMark.g + vec3(.018,.05,.005) * gMark.b;
      }`)
      .replace("#include <aomap_fragment>", "float ground_ao = mix(gRel.a, 1., gWater); reflectedLight.indirectDiffuse *= ground_ao; reflectedLight.directDiffuse *= mix(1., ground_ao, .5);");
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
