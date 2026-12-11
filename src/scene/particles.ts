import * as THREE from "three";
import { shared } from "./materials";

export type ParticleMode = "rise" | "fall" | "hover";

export interface ParticleOpts {
  count: number;
  /** Emitter centre (world). */
  origin: THREE.Vector3Tuple;
  /** Horizontal spread radius. */
  radius: number;
  /** Vertical travel. */
  height: number;
  color: THREE.ColorRepresentation;
  /** Optional second colour; each particle picks a mix. */
  color2?: THREE.ColorRepresentation;
  /** World-unit size. */
  size: number;
  /** Cycles per second (lower = slower). */
  speed: number;
  mode: ParticleMode;
  additive?: boolean;
  /** Brightness multiplier (>1 feeds bloom). */
  intensity?: number;
}

/** Pixels per world unit; updated by the camera rig on resize/zoom so particles scale with the ortho view. */
export const pointScale = { value: 30 };

const vert = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uRadius;
  uniform float uHeight;
  uniform float uSize;
  uniform float uScale;
  uniform float uMode;
  uniform float uOn;
  varying float vAlpha;
  varying float vMix;
  void main() {
    float life = fract(uTime * uSpeed * (0.6 + aSeed.y * 0.8) + aSeed.x);
    vec3 p = position;
    float ang = aSeed.z * 6.2831;
    float rr = sqrt(aSeed.w) * uRadius;
    vec3 off = vec3(cos(ang) * rr, 0.0, sin(ang) * rr);
    if (uMode < 0.5) { // rise
      off.xz *= 0.35 + life * 0.9;
      off.y = life * uHeight;
      off.x += sin(uTime * 1.3 + aSeed.x * 20.0) * 0.4 * life;
      vAlpha = sin(life * 3.14159);
    } else if (uMode < 1.5) { // fall
      off.y = (1.0 - life) * uHeight;
      off.x += sin(uTime * 0.9 + aSeed.y * 30.0) * 0.8;
      off.z += cos(uTime * 0.7 + aSeed.x * 30.0) * 0.6 + life * 1.5;
      vAlpha = smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.85, life);
    } else { // hover (fireflies)
      off.y = uHeight * (0.3 + 0.7 * aSeed.y) + sin(uTime * 0.8 + aSeed.x * 40.0) * 0.6;
      off.x += sin(uTime * 0.5 + aSeed.w * 50.0) * 1.2;
      off.z += cos(uTime * 0.43 + aSeed.z * 50.0) * 1.2;
      vAlpha = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 2.5 + aSeed.x * 60.0), 3.0);
    }
    vAlpha *= uOn;
    vMix = aSeed.y;
    vec4 mv = modelViewMatrix * vec4(p + off, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uScale * (0.6 + 0.6 * aSeed.w);
  }
`;

const frag = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uColor2;
  uniform float uIntensity;
  uniform float uAlpha;
  varying float vAlpha;
  varying float vMix;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float a = pow(1.0 - smoothstep(0.0, 0.5, d), 1.6) * vAlpha;
    gl_FragColor = vec4(mix(uColor, uColor2, vMix) * uIntensity, a * uAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createParticles(o: ParticleOpts): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(o.count * 3);
  const seed = new Float32Array(o.count * 4);
  for (let i = 0; i < o.count; i++) {
    pos.set(o.origin, i * 3);
    for (let k = 0; k < 4; k++) seed[i * 4 + k] = Math.random();
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(...o.origin), o.radius + o.height + 4);
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uTime: shared.uTime,
      uScale: pointScale,
      uSpeed: { value: o.speed },
      uRadius: { value: o.radius },
      uHeight: { value: o.height },
      uSize: { value: o.size },
      uMode: { value: o.mode === "rise" ? 0 : o.mode === "fall" ? 1 : 2 },
      uOn: { value: 1 },
      uColor: { value: new THREE.Color(o.color) },
      uColor2: { value: new THREE.Color(o.color2 ?? o.color) },
      uIntensity: { value: o.additive === false ? 1 : (o.intensity ?? 1) },
      uAlpha: { value: o.additive === false ? (o.intensity ?? 1) : 1 },
    },
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = true;
  pts.renderOrder = 5;
  return pts;
}
