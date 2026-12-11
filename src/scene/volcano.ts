import * as THREE from "three";
import { Kit, prepare } from "./kit";
import { makeToon, shared, swayDepthMat, toonMat } from "./materials";
import { createParticles } from "./particles";
import { mulberry32, outlineFn, range } from "./rand";
import { TOP_Y, buildBase, rock, tree } from "./terrain";
import { foamRing } from "./island";

const H = 13.5; // cone height above the grass
const RB = 11.5; // base radius
const RT = 3.4; // crater radius

const noise = (a: number, h: number) =>
  0.07 * Math.sin(5 * a + 1.3) +
  0.05 * Math.sin(9 * a + h * 0.7) +
  0.04 * Math.sin(3 * a - h * 1.1);
/** Cone surface radius at angle a and height h (above grass). */
const surfR = (a: number, h: number) => {
  const t = THREE.MathUtils.clamp(h / H, 0, 1);
  return THREE.MathUtils.lerp(RB, RT, Math.pow(t, 0.62)) * (1 + noise(a, h) * (1 - t * 0.5));
};

const lavaVert = /* glsl */ `
  varying vec2 vUv;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const lavaFrag = /* glsl */ `
  uniform float uTime;
  uniform float uHeat;
  uniform float uMode; // 0 river, 1 pool
  varying vec2 vUv;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
  void main() {
    vec2 p;
    float edge = 1.0;
    if (uMode < 0.5) {
      p = vec2(vUv.x * 2.5, vUv.y * 14.0 - uTime * 1.1);
      edge = smoothstep(0.0, 0.42, vUv.x) * smoothstep(1.0, 0.58, vUv.x);
    } else {
      vec2 c = vUv - 0.5;
      float r = length(c), a = atan(c.y, c.x);
      p = vec2(a * 2.0 + uTime * 0.15, r * 7.0 - uTime * 0.4);
      edge = 1.0 - smoothstep(0.18, 0.5, r) * 0.85;
    }
    float n = fbm(p + fbm(p * 0.7 + uTime * 0.1));
    // edge: 0 at the banks → 1 down the centre. Red-orange rim, hot orange-yellow core, thin crust only at the banks.
    vec3 rim = vec3(0.95, 0.12, 0.01);
    vec3 hot = vec3(1.0, 0.34, 0.02);
    vec3 core = vec3(1.0, 0.6, 0.06);
    float h = clamp(edge * 0.75 + n * 0.5, 0.0, 1.0);
    vec3 col = mix(rim, hot, smoothstep(0.15, 0.55, h));
    col = mix(col, core, smoothstep(0.62, 0.92, h));
    float crust = smoothstep(0.32, 0.18, n) * (1.0 - edge) * 0.55;
    col = mix(col, vec3(0.38, 0.09, 0.03), crust);
    // brightness: HDR enough to bloom, capped so ACES keeps it orange-yellow rather than white (even mid-eruption)
    col *= mix(1.0, uHeat, 0.3) * mix(1.05, 1.55, edge) * (uMode < 0.5 ? 1.22 : 1.0);
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export interface Volcano {
  group: THREE.Group;
  hit: THREE.Mesh;
  labelAnchor: THREE.Vector3;
  /** 0–1 camera shake amount right now. */
  shake: number;
  erupt(): void;
  /** Click-and-hold easter egg: building charge rumbles and glows, then erupts at full charge. */
  startCharge(): void;
  /** Ends the hold; returns true if this hold set off an eruption. */
  stopCharge(): boolean;
  /** Current charge 0–1 (for tests). */
  readonly charge: number;
  update(t: number, dt: number): void;
  setAuto(on: boolean): void;
  fx: THREE.Object3D[];
  setHighlight(on: boolean): void;
  /** Secondary lava light (disabled on the low tier). */
  riverLight: THREE.PointLight;
  /** For screenshots/tests: true while erupting. */
  readonly erupting: boolean;
}

function coneGeometry() {
  const seg = 28,
    hs = 9;
  const g = new THREE.CylinderGeometry(1, 1, 1, seg, hs, true);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const h = (y + 0.5) * H;
    const r = surfR(a, h);
    pos.setXYZ(i, Math.cos(a) * r, h + TOP_Y - 0.3, Math.sin(a) * r);
  }
  g.computeVertexNormals();
  return g;
}

/** Colour by altitude: lush skirt → warm rock → dark basalt → glowing rim. */
function paintCone(g: THREE.BufferGeometry) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = g.attributes.color as THREE.BufferAttribute;
  const stops: [number, THREE.Color][] = [
    [0.0, new THREE.Color("#4f9a3c")],
    [0.18, new THREE.Color("#6fa046")],
    [0.3, new THREE.Color("#9a6a48")],
    [0.55, new THREE.Color("#6c4a3e")],
    [0.82, new THREE.Color("#3d2c2c")],
    [1.0, new THREE.Color("#c2471f")],
  ];
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - TOP_Y) / H, 0, 1);
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1]![0]) k++;
    const [t0, c0] = stops[k]!,
      [t1, c1] = stops[k + 1]!;
    c.copy(c0).lerp(c1, THREE.MathUtils.smoothstep(t, t0, t1));
    const ao = 0.75 + 0.25 * Math.min(1, t * 5);
    col.setXYZ(i, c.r * ao, c.g * ao, c.b * ao);
  }
}

function riverGeometry(a0: number, hTop: number, hEnd: number) {
  const n = 26;
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const h = THREE.MathUtils.lerp(hTop, hEnd, t);
    const a = a0 + Math.sin(t * 5 + a0) * 0.08 + t * 0.12;
    const r = surfR(a, h) + 0.16;
    const w = THREE.MathUtils.lerp(0.85, 1.5, t) / r;
    for (const s of [-1, 1]) {
      const aa = a + s * w * 0.5;
      const rr = surfR(aa, h) + 0.16;
      pos.push(Math.cos(aa) * rr, h + TOP_Y - 0.3 + 0.05, Math.sin(aa) * rr);
      uv.push(s < 0 ? 0 : 1, t * 3);
    }
    if (i < n) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function buildVolcano(): Volcano {
  const group = new THREE.Group();
  group.name = "volcano";
  const rng = mulberry32(59);
  const outline = outlineFn(rng, 0.1);
  const R = 15.5;
  const kit = new Kit();
  // black-sand beaches and dark volcanic rock under a lush palm ring
  buildBase(
    kit,
    outline,
    R,
    { sand: "#3b3539", wetSand: "#1f3a40", dirt: "#3a2f2e", grass: "#5fbf48", cliff: "#2e2626" },
    rng,
    false,
  );
  // palm ring + boulders
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rng() * 0.3;
    const r = outline(a) * R * range(rng, 0.76, 0.84);
    if (r < RB + 0.8) continue;
    tree(
      kit,
      rng,
      [Math.cos(a) * r, TOP_Y, Math.sin(a) * r],
      i % 3
        ? { kind: "palm", leaves: ["#3fae4a", "#58c454"], trunk: "#a87a4e" }
        : { kind: "round", leaves: ["#4aa843", "#79cf55"] },
      0.95,
    );
  }
  for (let i = 0; i < 10; i++) {
    const a = rng() * Math.PI * 2;
    rock(
      kit,
      rng,
      [Math.cos(a) * (RB + 0.4), TOP_Y - 0.1, Math.sin(a) * (RB + 0.4)],
      "#5a4038",
      range(rng, 0.8, 1.6),
    );
  }
  group.add(kit.build("volcano-base"));
  group.add(foamRing(outline, R, 3.1));

  // cone
  const coneG = prepare(coneGeometry(), "#ffffff", { ao: 0 });
  paintCone(coneG);
  const cone = new THREE.Mesh(coneG, toonMat);
  cone.castShadow = cone.receiveShadow = true;
  cone.customDepthMaterial = swayDepthMat;
  group.add(cone);

  // crater lip + inner wall (double-sided, flat toon)
  const top = H + TOP_Y - 0.3;
  const lipProfile = [
    new THREE.Vector2(RT * 1.02, top - 0.05),
    new THREE.Vector2(RT * 0.98, top + 0.35),
    new THREE.Vector2(RT * 0.86, top + 0.2),
    new THREE.Vector2(RT * 0.82, top - 1.3),
  ];
  const lipG = new THREE.LatheGeometry(lipProfile, 28);
  const lipMat = makeToon({ vertexColors: true, side: THREE.DoubleSide }, "toon-lip");
  const lipP = prepare(lipG, "#3d2c2c", { ao: 0 });
  {
    const pos = lipP.attributes.position as THREE.BufferAttribute;
    const col = lipP.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp((top + 0.35 - pos.getY(i)) / 1.6, 0, 1);
      const c = new THREE.Color("#4a302a").lerp(new THREE.Color("#ff6a1f"), t * t);
      col.setXYZ(i, c.r * (1 + t), c.g * (1 + t), c.b * (1 + t));
    }
  }
  const lip = new THREE.Mesh(lipP, lipMat);
  lip.castShadow = true;
  group.add(lip);

  const heat = { value: 1 };
  const lavaMat = (mode: number) =>
    new THREE.ShaderMaterial({
      vertexShader: lavaVert,
      fragmentShader: lavaFrag,
      fog: true,
      toneMapped: false,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMode: { value: mode } }]),
    });
  const poolMat = lavaMat(1);
  poolMat.uniforms.uTime = shared.uTime;
  poolMat.uniforms.uHeat = heat;
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(RT * 0.84, 32).rotateX(-Math.PI / 2),
    poolMat,
  );
  pool.position.y = top - 0.55;
  group.add(pool);

  const riverMat = lavaMat(0);
  riverMat.uniforms.uTime = shared.uTime;
  riverMat.uniforms.uHeat = heat;
  riverMat.polygonOffset = true;
  riverMat.polygonOffsetFactor = -2;
  const riverEnds: THREE.Vector3[] = [];
  for (const [a, end] of [
    [0.55, 2.0],
    [2.5, 3.2],
    [4.2, 1.2],
  ] as const) {
    const g = riverGeometry(a, H - 0.15, end);
    const m = new THREE.Mesh(g, riverMat);
    group.add(m);
    const ea = a + Math.sin(5 + a) * 0.08 + 0.12;
    const er = surfR(ea, end);
    riverEnds.push(new THREE.Vector3(Math.cos(ea) * er, end + TOP_Y, Math.sin(ea) * er));
  }

  // Lava throws warm light onto the slopes: one light in the crater, one hugging the front river.
  const light = new THREE.PointLight("#ff8a33", 40, 20, 1.6);
  light.position.set(0, top + 1.5, 0);
  group.add(light);
  const ra = 0.55,
    rh = H * 0.45;
  const riverLight = new THREE.PointLight("#ff7a26", 16, 8, 1.8);
  riverLight.position.set(
    Math.cos(ra) * (surfR(ra, rh) + 1.6),
    rh + TOP_Y + 0.6,
    Math.sin(ra) * (surfR(ra, rh) + 1.6),
  );
  group.add(riverLight);

  // ── FX ──
  const fx: THREE.Object3D[] = [];
  const embers = createParticles({
    count: 90,
    origin: [0, top - 0.4, 0],
    radius: RT * 0.7,
    height: 11,
    color: "#ffcf5a",
    color2: "#ff4a12",
    size: 0.32,
    speed: 0.22,
    mode: "rise",
    intensity: 2.6,
  });
  fx.push(embers);
  for (const e of riverEnds)
    fx.push(
      createParticles({
        count: 12,
        origin: [e.x, e.y, e.z],
        radius: 0.5,
        height: 3,
        color: "#ffffff",
        size: 1.1,
        speed: 0.2,
        mode: "rise",
        additive: false,
        intensity: 0.9,
      }),
    );

  // smoke puffs (instanced)
  const SMOKE = 34;
  const smokeMat = makeToon({ color: "#ffffff" }, "toon-smoke");
  const smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), smokeMat, SMOKE);
  smoke.castShadow = true;
  smoke.frustumCulled = false;
  const puffs = Array.from({ length: SMOKE }, () => ({
    age: 1e9,
    life: 1,
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    s: 1,
    dark: 0,
  }));
  const lightSmoke = new THREE.Color("#f1ebe6"),
    darkSmoke = new THREE.Color("#6b605c"),
    tmpC = new THREE.Color();
  fx.push(smoke);

  // lava bombs (instanced)
  const BOMBS = 26;
  const bombMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#ff7a1f").multiplyScalar(2.4),
    toneMapped: false,
  });
  const bombs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.35, 0), bombMat, BOMBS);
  bombs.frustumCulled = false;
  const bombState = Array.from({ length: BOMBS }, () => ({
    alive: false,
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
  }));
  fx.push(bombs);
  group.add(...fx);

  const hit = new THREE.Mesh(
    new THREE.CylinderGeometry(RB, R, H + 4, 12).translate(0, (H + 4) / 2, 0),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.userData.siteId = "volcano";
  group.add(hit);

  const ringMat = new THREE.MeshBasicMaterial({
    color: "#ffd2a0",
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(R * 1.1, R * 1.16, 72).rotateX(-Math.PI / 2),
    ringMat,
  );
  ring.position.y = 0.2;
  group.add(ring);

  const dummy = new THREE.Object3D();
  let spawnT = 0;
  let auto = true;
  let nextAuto = 9 + Math.random() * 6;
  let phase: "idle" | "rumble" | "burst" = "idle";
  let phaseT = 0;
  let hl = 0,
    hlT = 0;
  const HOLD = 0.7; // seconds of holding to erupt
  let charging = false,
    charge = 0,
    fired = false,
    chargeStart = 0;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const burst = () => {
    phase = "burst";
    phaseT = 0;
    for (const b of bombState) {
      b.alive = true;
      const a = Math.random() * Math.PI * 2,
        sp = range(Math.random, 2.5, 7);
      b.p.set(0, top, 0);
      b.v.set(Math.cos(a) * sp, range(Math.random, 9, 17), Math.sin(a) * sp);
    }
    for (let i = 0; i < 12; i++) spawnPuff(1, 1);
  };

  const spawnPuff = (dark: number, big: number) => {
    const p = puffs.find((q) => q.age >= q.life);
    if (!p) return;
    p.age = 0;
    p.life = range(Math.random, 4, 7) * (1 + big * 0.3);
    p.p.set((Math.random() - 0.5) * RT, top + 0.4, (Math.random() - 0.5) * RT);
    p.v.set(
      0.6 + Math.random() * 0.6,
      1.6 + Math.random() * 1.2 + big * 3,
      (Math.random() - 0.5) * 0.8,
    );
    p.s = range(Math.random, 0.9, 1.5) * (1 + big);
    p.dark = dark;
  };

  const v: Volcano = {
    group,
    hit,
    fx,
    riverLight,
    labelAnchor: new THREE.Vector3(0, top + 6, 0),
    shake: 0,
    get erupting() {
      return phase !== "idle";
    },
    erupt() {
      if (phase !== "idle") return;
      phase = "rumble";
      phaseT = 0;
    },
    get charge() {
      return charge;
    },
    startCharge() {
      if (phase === "burst") return;
      charging = true;
      fired = false;
      chargeStart = now() - charge * HOLD * 1000; // resume from any leftover glow
    },
    stopCharge() {
      charging = false;
      const f = fired;
      fired = false;
      return f;
    },
    setAuto(on) {
      auto = on;
    },
    setHighlight(on) {
      hlT = on ? 1 : 0;
    },
    update(t, dt) {
      hl += (hlT - hl) * Math.min(1, dt * 8);
      ringMat.opacity = hl * (0.5 + Math.sin(t * 4) * 0.2);
      if (auto && phase === "idle" && t > nextAuto) {
        v.erupt();
        nextAuto = t + 22 + Math.random() * 14;
      }
      phaseT += dt;
      let shake = 0;
      const eu = embers.material as THREE.ShaderMaterial;
      if (phase === "rumble") {
        shake = 0.15 + (phaseT / 1.6) * 0.35;
        heat.value = 1 + phaseT * 0.3;
        light.intensity = 45 + Math.sin(t * 40) * 18;
        riverLight.intensity = 18 + Math.sin(t * 33) * 6;
        if (Math.random() < dt * 8) spawnPuff(0.6, 0.2);
        if (phaseT > 1.6) burst();
      } else if (phase === "burst") {
        const k = Math.max(0, 1 - phaseT / 4.5);
        shake = 0.9 * k * k;
        heat.value = 1 + 0.9 * k;
        light.intensity = 40 + 60 * k;
        riverLight.intensity = 16 + 16 * k;
        eu.uniforms.uIntensity!.value = 2.6 + 4 * k;
        eu.uniforms.uSpeed!.value = 0.22 + 0.5 * k;
        if (phaseT > 4.5) {
          phase = "idle";
          phaseT = 0;
        }
      } else {
        heat.value = 1 + Math.sin(t * 1.3) * 0.08;
        light.intensity = 38 + Math.sin(t * 2.1) * 6 + Math.sin(t * 7.3) * 3;
        riverLight.intensity = 15 + Math.sin(t * 3.1 + 1) * 3;
        eu.uniforms.uIntensity!.value = 2.6;
        eu.uniforms.uSpeed!.value = 0.22;
      }
      // hold-to-erupt: charge builds a rumble + glow; full charge skips straight to the burst
      if (charging && !fired && phase !== "burst") {
        // wall-clock based so slow frames can't stretch the hold
        charge = Math.min(1, (now() - chargeStart) / (HOLD * 1000));
        if (charge >= 1) {
          fired = true;
          charge = 0;
          burst();
        }
      } else charge = Math.max(0, charge - dt * 3);
      if (charge > 0) {
        shake = Math.max(shake, 0.12 + charge * charge * 0.55);
        heat.value += charge * 0.6;
        light.intensity += charge * 70 + Math.sin(t * 38) * 12 * charge;
        riverLight.intensity += charge * 20;
        eu.uniforms.uIntensity!.value = Math.max(
          eu.uniforms.uIntensity!.value as number,
          2.6 + charge * 3,
        );
        if (Math.random() < dt * 10 * charge) spawnPuff(0.5, 0.2);
      }
      v.shake = shake;

      spawnT -= dt;
      if (spawnT <= 0) {
        spawnPuff(0, 0);
        spawnT = 0.45;
      }
      for (let i = 0; i < SMOKE; i++) {
        const p = puffs[i]!;
        if (p.age < p.life) {
          p.age += dt;
          p.p.addScaledVector(p.v, dt);
          p.v.y *= 1 - dt * 0.25;
          const u = p.age / p.life;
          const s = p.s * Math.sin(Math.min(1, u) * Math.PI) * (0.6 + u * 1.6);
          dummy.position.copy(p.p);
          dummy.scale.setScalar(Math.max(0.001, s));
          dummy.rotation.set(u * 2, u * 3 + i, 0);
        } else {
          dummy.scale.setScalar(0.0001);
        }
        dummy.updateMatrix();
        smoke.setMatrixAt(i, dummy.matrix);
        smoke.setColorAt(
          i,
          tmpC.copy(lightSmoke).lerp(darkSmoke, p.dark * (1 - Math.min(1, p.age / p.life) * 0.6)),
        );
      }
      smoke.instanceMatrix.needsUpdate = true;
      if (smoke.instanceColor) smoke.instanceColor.needsUpdate = true;

      for (let i = 0; i < BOMBS; i++) {
        const b = bombState[i]!;
        if (b.alive) {
          b.v.y -= 18 * dt;
          b.p.addScaledVector(b.v, dt);
          if (b.p.y < 0.3) b.alive = false;
          dummy.position.copy(b.p);
          dummy.scale.setScalar(1);
          dummy.rotation.set(t * 3 + i, t * 2, 0);
        } else dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        bombs.setMatrixAt(i, dummy.matrix);
      }
      bombs.instanceMatrix.needsUpdate = true;
    },
  };
  return v;
}
