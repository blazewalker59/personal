import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";

/** GTAO at half resolution: crevice/contact occlusion on top of the baked vertex AO, at a quarter of the cost. */
class HalfResGTAO extends GTAOPass {
  override setSize(w: number, h: number) {
    super.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
  }
}

export type Tier = "high" | "medium" | "low";

/** Diorama finish: tilt-shift blur outside a focus band, gentle saturation lift, warm vignette. */
const DioramaShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: 0.5 },
    uBand: { value: 0.16 },
    uBlur: { value: 1.0 },
    uDof: { value: 1.0 },
    uSat: { value: 1.22 },
    uContrast: { value: 1.08 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uFocus, uBand, uBlur, uDof, uSat, uContrast;
    varying vec2 vUv;
    const vec2 taps[12] = vec2[12](
      vec2(-0.326,-0.406), vec2(-0.840,-0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
      vec2( 0.962,-0.195), vec2( 0.473,-0.480), vec2( 0.519, 0.767), vec2( 0.185,-0.893),
      vec2( 0.507, 0.064), vec2( 0.896, 0.412), vec2(-0.322,-0.933), vec2(-0.792,-0.598));
    void main(){
      float d = abs(vUv.y - uFocus);
      float k = smoothstep(uBand, uBand + 0.32, d) * uBlur * uDof;
      vec4 c = texture2D(tDiffuse, vUv);
      if (k > 0.01) {
        vec2 r = k * 6.0 / uRes;
        vec4 acc = c;
        for (int i = 0; i < 12; i++) acc += texture2D(tDiffuse, vUv + taps[i] * r);
        c = acc / 13.0;
      }
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = max(vec3(0.0), mix(vec3(l), c.rgb, uSat));
      // contrast around a mid-grey pivot in linear HDR (before ACES): deeper darks, hotter highlights
      c.rgb = 0.18 * pow(max(c.rgb, vec3(0.0)) / 0.18, vec3(uContrast));
      gl_FragColor = c;
    }`,
};

export class Post {
  composer: EffectComposer | null = null;
  bloom: UnrealBloomPass | null = null;
  ao: GTAOPass | null = null;
  diorama: ShaderPass | null = null;
  tier: Tier;

  /** Allow SSAO on the high tier (can be disabled with ?ao=0 or by the governor). */
  aoEnabled = true;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.Camera,
    tier: Tier,
    ao = true,
  ) {
    this.aoEnabled = ao;
    this.tier = tier;
    this.build();
  }

  private build() {
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    this.diorama = null;
    this.ao?.dispose();
    this.ao = null;
    if (this.tier === "low") return;
    const size = this.renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: this.tier === "high" ? 2 : 0,
    });
    const c = new EffectComposer(this.renderer, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    if (this.tier === "high" && this.aoEnabled) {
      const ao = new HalfResGTAO(this.scene, this.camera, size.x, size.y);
      ao.updateGtaoMaterial({
        radius: 1.6,
        distanceExponent: 1.4,
        thickness: 2.5,
        scale: 1.25,
        samples: 8,
        distanceFallOff: 1,
      });
      ao.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 5,
        rings: 2,
        samples: 8,
      });
      ao.blendIntensity = 0.85;
      c.addPass(ao);
      this.ao = ao;
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.6, 0.38, 1.7);
    c.addPass(this.bloom);
    this.diorama = new ShaderPass(DioramaShader);
    this.diorama.uniforms.uDof!.value = this.tier === "high" ? 1 : 0;
    c.addPass(this.diorama);
    c.addPass(new OutputPass());
    this.composer = c;
    this.setSize(size.x, size.y);
  }

  /** Drop SSAO (the most expensive pass) without changing tier. Returns false if it was already off. */
  dropAO(): boolean {
    if (!this.ao) return false;
    this.aoEnabled = false;
    this.build();
    return true;
  }

  setTier(t: Tier) {
    if (t === this.tier) return;
    this.tier = t;
    this.build();
  }

  setSize(w: number, h: number) {
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    const pr = this.renderer.getPixelRatio();
    this.diorama?.uniforms.uRes!.value.set(w * pr, h * pr);
  }

  /** 0 = crisp everywhere, 1 = full tilt-shift. */
  set blur(v: number) {
    if (this.diorama) this.diorama.uniforms.uBlur!.value = v;
  }

  render(dt: number) {
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}
