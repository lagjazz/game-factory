// The picture's colour, as a film's: cool shadows, warm lights, a little more contrast; and the two looks a scene asks
// for: memory (faded, sepia) and a super's hush (the world drained while the blow glows).
import { Uniform } from "three";
import { Effect } from "postprocessing";

const FRAG = `uniform float uCool; uniform float uFaded; uniform float uHush;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 c = inputColor.rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 shade = mix(vec3(1.0), vec3(0.93, 1.02, 1.03), uCool * (1.0 - smoothstep(0.0, 0.45, l)));
    vec3 light = mix(vec3(1.0), vec3(1.07, 1.01, 0.90), uCool * smoothstep(0.35, 0.95, l));
    c *= shade * light;
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.34 * uCool);
    float g = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, vec3(g) * vec3(1.10, 0.96, 0.76) + 0.02, uFaded);
    float hot = smoothstep(0.55, 0.95, max(c.r, max(c.g, c.b)));
    c = mix(c, vec3(g) * vec3(0.42, 0.48, 0.62), uHush * (1.0 - hot * 0.8));
    outputColor = vec4(c, inputColor.a);
  }`;

export class Grade extends Effect {
  constructor(cool = 1) {
    super("Grade", FRAG, { uniforms: new Map([["uCool", new Uniform(cool)], ["uFaded", new Uniform(0)], ["uHush", new Uniform(0)]]) });
  }
  set(name, v) {
    this.uniforms.get(name).value = v;
  }
}
