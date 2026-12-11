import * as THREE from "three";
import { shared } from "./materials";

export const MAX_ISLANDS = 16;

export const oceanUniforms = {
  uDeep: { value: new THREE.Color("#1569a8") },
  uMid: { value: new THREE.Color("#1fa0c4") },
  uShallow: { value: new THREE.Color("#4fe0d2") },
  uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.3).normalize() },
  uSunColor: { value: new THREE.Color("#fff1cf") },
  uIslands: { value: Array.from({ length: MAX_ISLANDS }, () => new THREE.Vector3(0, 0, -1)) },
  uWaveAmp: { value: 1 },
  /** Unit vector on the sea plane pointing away from the sun (islands darken the water that way). */
  uShadowOff: { value: new THREE.Vector2(1, 0) },
};

const vert = /* glsl */ `
  uniform float uTime;
  uniform float uWaveAmp;
  uniform vec3 uIslands[${MAX_ISLANDS}];
  uniform vec2 uShadowOff;
  varying vec3 vWorld;
  varying float vShallow;
  varying float vShade;
  #include <fog_pars_vertex>
  float shallowAt(vec2 p) {
    float s = 0.0;
    for (int i = 0; i < ${MAX_ISLANDS}; i++) {
      vec3 isl = uIslands[i];
      if (isl.z <= 0.0) continue;
      float d = distance(p, isl.xy);
      s = max(s, smoothstep(isl.z * 1.75, isl.z * 1.0, d));
    }
    return s;
  }
  // soft darkening hugging each island, pushed toward its shadow side, plus a tight contact band at the shore
  float shadeAt(vec2 p) {
    float s = 0.0;
    for (int i = 0; i < ${MAX_ISLANDS}; i++) {
      vec3 isl = uIslands[i];
      if (isl.z <= 0.0) continue;
      float d = distance(p, isl.xy + uShadowOff * isl.z * 0.42);
      float c = distance(p, isl.xy);
      s = max(s, smoothstep(isl.z * 1.45, isl.z * 0.95, d) * 0.55 + smoothstep(isl.z * 1.22, isl.z * 1.0, c) * 0.45);
    }
    return clamp(s, 0.0, 1.0);
  }
  void main() {
    vec3 p = position;
    vec4 w = modelMatrix * vec4(p, 1.0);
    float sh = shallowAt(w.xz);
    float amp = mix(0.32, 0.08, sh) * uWaveAmp;
    float h = sin(w.x * 0.22 + uTime * 0.9) * 0.6 + sin(w.z * 0.31 - uTime * 1.1) * 0.4 + sin((w.x + w.z) * 0.53 + uTime * 1.7) * 0.25;
    w.y += h * amp;
    vWorld = w.xyz;
    vShallow = sh;
    vShade = shadeAt(w.xz);
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const frag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeep, uMid, uShallow, uSunDir, uSunColor;
  varying vec3 vWorld;
  varying float vShallow;
  varying float vShade;
  #include <fog_pars_fragment>
  void main() {
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (n.y < 0.0) n = -n;
    float far = smoothstep(40.0, 140.0, length(vWorld.xz));
    vec3 base = mix(uMid, uDeep, far);
    // steeper shallow→deep falloff for a more dramatic gradient
    base = mix(base, uShallow, pow(vShallow, 1.6));
    base *= 1.0 - vShade * 0.42;
    float diff = dot(n, uSunDir);
    float band = smoothstep(0.55, 0.62, diff) * 0.12 + smoothstep(0.85, 0.9, diff) * 0.1;
    // view-independent sparkle so it reads in ortho
    float g1 = sin(vWorld.x * 0.45 + uTime * 0.6 + sin(vWorld.z * 0.21)) * sin(vWorld.z * 0.38 - uTime * 0.5 + sin(vWorld.x * 0.17));
    float glint = smoothstep(0.975, 0.998, g1) * (1.0 - vShallow) * 0.22;
    vec3 col = base * (0.84 + band * 1.4) + uSunColor * glint * 0.8;
    gl_FragColor = vec4(col, mix(0.95, 0.74, vShallow));
    #include <fog_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function buildOcean(segments: number) {
  const size = 900;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    fog: true,
    transparent: true,
    depthWrite: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
  });
  Object.assign(mat.uniforms, oceanUniforms, { uTime: shared.uTime });
  const ocean = new THREE.Mesh(geo, mat);
  ocean.renderOrder = 1;
  ocean.frustumCulled = false;

  // dark seabed so deep water reads deep, shelves read shallow
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#0b3d66" }));
  bed.position.y = -6;
  const group = new THREE.Group();
  group.add(bed, ocean);
  return { group, bedMat: bed.material as THREE.MeshBasicMaterial };
}
