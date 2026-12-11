import * as THREE from "three";

/** Uniforms shared by every material so one update per frame drives all ambient motion and lighting extras. */
export const shared = {
  uTime: { value: 0 },
  /** Wind strength multiplier (0 in reduced-motion). */
  uWind: { value: 1 },
  /** Key-light direction in view space (for the lit-edge rim). Updated per frame. */
  uSunView: { value: new THREE.Vector3(0, 1, 0) },
  /** Rim highlight colour × strength. */
  uRimColor: { value: new THREE.Color("#ffe2b0").multiplyScalar(0.55) },
};

/**
 * Cel ramp sampled by dot(N,L)*0.5+0.5. Four bands with short smoothstep transitions:
 * crisp enough to read as toon, soft enough not to alias. The shadow band is 0 so the
 * dark side is lit only by the cool hemisphere fill (hue-shifted, not just darker).
 */
function makeRamp(): THREE.DataTexture {
  const N = 256;
  const bands: [number, number][] = [
    [0.0, 0.0],
    [0.47, 0.32],
    [0.6, 0.72],
    [0.76, 1.0],
  ];
  const soft = 0.018;
  const data = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const x = i / (N - 1);
    let v = bands[0]![1];
    for (let b = 1; b < bands.length; b++) {
      const [edge, val] = bands[b]!;
      const t = THREE.MathUtils.smoothstep(x, edge - soft, edge + soft);
      v = v + (val - v) * t;
    }
    data[i] = Math.round(v * 255);
  }
  const tex = new THREE.DataTexture(data, N, 1, THREE.RedFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export const ramp = makeRamp();

const swayChunk = /* glsl */ `
  #include <begin_vertex>
  {
    vec4 wp = modelMatrix * vec4(transformed, 1.0);
    float ph = uTime * 1.6 + wp.x * 0.35 + wp.z * 0.27;
    transformed.x += sin(ph) * aSway * uWind;
    transformed.z += cos(ph * 0.8) * aSway * 0.6 * uWind;
  }
`;

function addSway(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uTime = shared.uTime;
  shader.uniforms.uWind = shared.uWind;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      "#include <common>\nattribute float aSway;\nuniform float uTime;\nuniform float uWind;",
    )
    .replace("#include <begin_vertex>", swayChunk);
}

/** Lit-edge rim: grazing faces on the sun side get a warm highlight so silhouettes pop. Ortho → view dir is +Z. */
function addRim(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uSunView = shared.uSunView;
  shader.uniforms.uRimColor = shared.uRimColor;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      "#include <common>\nuniform vec3 uSunView;\nuniform vec3 uRimColor;",
    )
    .replace(
      "#include <opaque_fragment>",
      /* glsl */ `{
        float ndv = clamp(dot(normal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
        float rim = smoothstep(0.72, 0.93, 1.0 - ndv);
        float lit = smoothstep(0.05, 0.35, dot(normal, uSunView));
        outgoingLight += uRimColor * (0.45 + 0.55 * diffuseColor.rgb) * rim * lit;
      }
      #include <opaque_fragment>`,
    );
}

/** Toon shading for everything solid: vertex colours (with baked AO), banded key light, cool fill, rim. */
export function makeToon(opts: THREE.MeshToonMaterialParameters = {}, key = "toon") {
  const m = new THREE.MeshToonMaterial({ gradientMap: ramp, ...opts });
  m.onBeforeCompile = (s) => {
    addSway(s);
    addRim(s);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** The one lit material used by (nearly) all solid geometry. */
export const toonMat = makeToon({ vertexColors: true }, "toon-sway-rim");

/** Unlit emissive material (lava trims, windows, neon). Colour scalar is the glow intensity (>1 feeds bloom). */
export const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
glowMat.color.setScalar(1.6);
glowMat.onBeforeCompile = addSway;
glowMat.customProgramCacheKey = () => "glow-sway";

/** Depth material that respects sway so swaying trees cast matching shadows. */
export const swayDepthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
swayDepthMat.onBeforeCompile = addSway;
swayDepthMat.customProgramCacheKey = () => "depth-sway";
