import * as THREE from "three";
import { glowMat, shared } from "./materials";
import { oceanUniforms } from "./ocean";
import { foamColor } from "./island";

export type Mood = "day" | "dusk";

interface MoodSpec {
  sun: string;
  sunI: number;
  sunElev: number;
  sunAz: number;
  sky: string;
  ground: string;
  hemiI: number;
  fog: string;
  deep: string;
  mid: string;
  shallow: string;
  bed: string;
  seaShadow: string;
  seaShadowOpacity: number;
  rim: string;
  rimI: number;
  glow: number;
  foam: string;
  fireflies: number;
  exposure: number;
}

/**
 * Key light is warm and fairly low so shadows run long; the hemisphere fill is cool
 * (blue/violet) and weak, so shadow sides read as hue-shifted rather than grey.
 */
const moods: Record<Mood, MoodSpec> = {
  day: {
    sun: "#ffd7a1",
    sunI: 6.2,
    sunElev: 27,
    sunAz: 166,
    sky: "#7f9cff",
    ground: "#4a3a78",
    hemiI: 1.35,
    fog: "#8fd8e6",
    deep: "#08306f",
    mid: "#0b78b0",
    shallow: "#6cf6dc",
    bed: "#06244e",
    seaShadow: "#0a0f4a",
    seaShadowOpacity: 0.6,
    rim: "#ffe7bd",
    rimI: 0.55,
    glow: 2.4,
    foam: "#ffffff",
    fireflies: 0,
    exposure: 1.0,
  },
  dusk: {
    sun: "#ffa86e",
    sunI: 5.0,
    sunElev: 17,
    sunAz: 152,
    sky: "#6a62d8",
    ground: "#3a2050",
    hemiI: 1.55,
    fog: "#e9958a",
    deep: "#160f52",
    mid: "#2b3f98",
    shallow: "#4fc3c8",
    bed: "#0b0a33",
    seaShadow: "#07042a",
    seaShadowOpacity: 0.55,
    rim: "#ffb27a",
    rimI: 0.7,
    glow: 3.0,
    foam: "#ffe2d6",
    fireflies: 1,
    exposure: 1.05,
  },
};

export class Environment {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.Fog;
  readonly sunDir = new THREE.Vector3();
  mood: Mood = "day";
  /** Set by app; uniforms toggled with mood. */
  fireflies: THREE.Points[] = [];
  private bedMat: THREE.MeshBasicMaterial;
  private catcher: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  private ext = 0;
  private mapSize: number;

  constructor(
    scene: THREE.Scene,
    bedMat: THREE.MeshBasicMaterial,
    shadowSize: number,
    private renderer: THREE.WebGLRenderer,
  ) {
    this.bedMat = bedMat;
    this.mapSize = shadowSize;
    this.sun = new THREE.DirectionalLight("#ffffff", 3);
    this.sun.castShadow = shadowSize > 0;
    if (shadowSize > 0) {
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      const cam = this.sun.shadow.camera;
      cam.near = 20;
      cam.far = 340;
      this.sun.shadow.bias = -0.00035;
      this.sun.shadow.normalBias = 0.035;
      this.sun.shadow.radius = 1.6;
    }
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight("#7f9cff", "#4a3a78", 1.2);
    scene.add(this.hemi);
    this.fog = new THREE.Fog("#8fd8e6", 245, 520);
    scene.fog = this.fog;
    scene.background = this.fog.color;

    // Shadow catcher just above the waves: islands, clouds and the volcano throw shadows across the sea.
    this.catcher = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({
        color: "#0a0f4a",
        opacity: 0.5,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.catcher.position.y = 0.42;
    this.catcher.receiveShadow = true;
    this.catcher.renderOrder = 1.5;
    this.catcher.frustumCulled = false;
    scene.add(this.catcher);
  }

  set(m: Mood) {
    this.mood = m;
    const s = moods[m];
    const el = THREE.MathUtils.degToRad(s.sunElev),
      az = THREE.MathUtils.degToRad(s.sunAz);
    this.sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    this.sun.color.set(s.sun);
    this.sun.intensity = s.sunI;
    this.hemi.color.set(s.sky);
    this.hemi.groundColor.set(s.ground);
    this.hemi.intensity = s.hemiI;
    this.fog.color.set(s.fog);
    this.renderer.toneMappingExposure = s.exposure;
    oceanUniforms.uDeep.value.set(s.deep);
    oceanUniforms.uMid.value.set(s.mid);
    oceanUniforms.uShallow.value.set(s.shallow);
    oceanUniforms.uSunDir.value.copy(this.sunDir);
    oceanUniforms.uSunColor.value.set(s.sun);
    // islands darken the water on their shadow side (direction away from the sun, on the sea plane)
    oceanUniforms.uShadowOff.value.set(-this.sunDir.x, -this.sunDir.z).normalize();
    this.catcher.material.color.set(s.seaShadow);
    this.catcher.material.opacity = s.seaShadowOpacity;
    shared.uRimColor.value.set(s.rim).multiplyScalar(s.rimI);
    this.bedMat.color.set(s.bed);
    glowMat.color.setScalar(s.glow);
    foamColor.value.set(s.foam);
    for (const f of this.fireflies) {
      (f.material as THREE.ShaderMaterial).uniforms.uOn!.value = s.fireflies;
      f.visible = s.fireflies > 0;
    }
    this.ext = 0; // force shadow frustum refit
  }

  /**
   * Fit the shadow frustum to what's on screen (tighter when zoomed in → crisper shadows),
   * snapping to whole shadow texels so edges don't shimmer while panning.
   */
  follow(center: THREE.Vector3, zoom: number, camera: THREE.Camera) {
    // view-space sun direction for the rim term
    shared.uSunView.value.copy(this.sunDir).transformDirection(camera.matrixWorldInverse);
    if (!this.sun.castShadow) {
      this.sun.position.copy(this.sunDir).multiplyScalar(170);
      return;
    }
    const ext = THREE.MathUtils.clamp(Math.ceil(84 / zoom / 4) * 4, 24, 84);
    const cam = this.sun.shadow.camera;
    if (ext !== this.ext) {
      this.ext = ext;
      cam.left = -ext;
      cam.right = ext;
      cam.top = ext;
      cam.bottom = -ext;
      cam.updateProjectionMatrix();
    }
    const texel = (2 * ext) / this.mapSize;
    const d = this.sunDir;
    const right = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, d).normalize();
    const u = Math.round(center.dot(right) / texel) * texel;
    const v = Math.round(center.dot(up) / texel) * texel;
    const w = center.dot(d);
    const snapped = new THREE.Vector3()
      .addScaledVector(right, u)
      .addScaledVector(up, v)
      .addScaledVector(d, w);
    this.sun.target.position.copy(snapped);
    this.sun.position.copy(snapped).addScaledVector(d, 170);
    this.sun.target.updateMatrixWorld();
  }
}

export function defaultMood(): Mood {
  const h = new Date().getHours();
  return h >= 18 || h < 6 ? "dusk" : "day";
}
