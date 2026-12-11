import * as THREE from "three";
import type { Site } from "../sites";
import { Kit } from "./kit";
import { shared } from "./materials";
import { hashString, mulberry32, range } from "./rand";
import { buildTerrain, bush, tree } from "./terrain";
import { themes, type IslandCtx } from "./themes";

export interface Island {
  site: Site;
  group: THREE.Group;
  /** Invisible pick target. */
  hit: THREE.Mesh;
  /** Where labels float (world). */
  labelAnchor: THREE.Vector3;
  radius: number;
  /** Shallow-water look around this island (used by the ocean shader). */
  water: { radius: number; tint: THREE.Color; strength: number; glow: number };
  update(t: number, dt: number): void;
  fx: THREE.Object3D[];
  setHighlight(on: boolean): void;
}

export const BASE_RADIUS = 7;

/** Animated foam ring that hugs the island's actual outline. */
export function foamRing(outline: (t: number) => number, R: number, seed: number) {
  const seg = 72;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const o = outline(t);
    for (const [k, r] of [
      [0, R * o - 0.35],
      [1, R * o + 2.4],
    ] as const) {
      pos.push(Math.cos(t) * r, 0, Math.sin(t) * r);
      uv.push(i / seg, k);
    }
    if (i < seg) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: shared.uTime, uSeed: { value: seed }, uFoam: foamColor },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uSeed; uniform vec3 uFoam; varying vec2 vUv;
      void main(){
        float v = vUv.y;
        float wob = sin(vUv.x * 60.0 + uSeed) * 0.03 + sin(vUv.x * 23.0 - uTime * 0.7 + uSeed) * 0.03;
        float shore = 1.0 - smoothstep(0.08, 0.2 + wob, v);
        float a = 0.0;
        for (int i = 0; i < 2; i++) {
          float ph = fract(uTime * 0.18 + float(i) * 0.5 + uSeed * 0.1);
          float line = smoothstep(0.045, 0.0, abs(v - (0.12 + ph * 0.6) + wob));
          a = max(a, line * (1.0 - ph) * 0.9);
        }
        a = max(a, shore * 0.95);
        if (a < 0.02) discard;
        gl_FragColor = vec4(uFoam, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.y = 0.12;
  mesh.renderOrder = 2;
  return mesh;
}

export const foamColor = { value: new THREE.Color("#ffffff") };

export function buildIsland(site: Site): Island {
  const theme = themes[site.theme];
  const seed = hashString(site.id);
  const rng = mulberry32(seed);
  const R = BASE_RADIUS * (site.size ?? 1);
  const spec = theme.terrain(R);
  const kit = new Kit();
  const group = new THREE.Group();
  group.name = `island:${site.id}`;
  const [wx, wz] = site.position;
  group.position.set(wx, 0, wz);

  const terrain = buildTerrain(kit, spec, R, rng);
  const h = terrain.heightAt;
  const clear = (x: number, z: number, pad = 0) =>
    theme.clear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr + pad);

  // scatter trees/bushes on flat ground, away from the landmark's keep-clear zones
  const placed: [number, number][] = [];
  const spot = (minGap: number, margin: number) => {
    for (let tries = 0; tries < 40; tries++) {
      const a = rng() * Math.PI * 2;
      const r = terrain.edge(a) * range(rng, 0.15, 0.95);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (h(x, z) < 0.2 || !terrain.flat(x, z, margin) || clear(x, z)) continue;
      if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < minGap)) continue;
      placed.push([x, z]);
      return [x, z] as const;
    }
    return null;
  };
  for (let i = 0; i < theme.treeCount; i++) {
    const p = spot(1.5, 0.55);
    if (p) tree(kit, rng, [p[0], h(p[0], p[1]), p[1]], theme.trees, theme.treeScale ?? 0.9);
  }
  if (theme.bushes)
    for (let i = 0; i < theme.bushes.count; i++) {
      const p = spot(1.0, 0.45);
      if (p) bush(kit, rng, [p[0], h(p[0], p[1]), p[1]], theme.bushes.color, range(rng, 0.8, 1.2));
    }

  const anim = new THREE.Group();
  const ticks: ((t: number, dt: number) => void)[] = [];
  const fx: THREE.Object3D[] = [];
  const ctx: IslandCtx = {
    kit,
    anim,
    rng,
    R,
    top: theme.top,
    h,
    terrain,
    tick: (fn) => ticks.push(fn),
    world: group.position.clone(),
    fx: (p) => fx.push(p),
  };
  theme.build(ctx);

  group.add(kit.build(`kit:${site.id}`));
  group.add(anim);
  group.add(foamRing((t) => terrain.edge(t) / R, R, (seed % 1000) / 100));

  // highlight ring (shown on hover/focus)
  const maxR = Math.max(
    ...Array.from({ length: 24 }, (_, i) => terrain.edge((i / 24) * Math.PI * 2)),
  );
  const ringMat = new THREE.MeshBasicMaterial({
    color: "#fff4c2",
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const ringGeo = new THREE.RingGeometry(maxR * 1.1, maxR * 1.17, 64).rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.2;
  ring.renderOrder = 3;
  group.add(ring);

  const hit = new THREE.Mesh(
    new THREE.CylinderGeometry(maxR * 1.02, maxR * 1.05, theme.labelY, 12).translate(
      0,
      theme.labelY / 2 - 1,
      0,
    ),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.userData.siteId = site.id;
  group.add(hit);

  const ringBase = new THREE.Color("#fff4c2");
  let hl = 0,
    hlTarget = 0;
  const w = spec.water ?? { tint: "#000000", strength: 0 };
  return {
    site,
    group,
    hit,
    labelAnchor: new THREE.Vector3(wx, theme.labelY, wz),
    radius: R,
    water: { radius: maxR, tint: new THREE.Color(w.tint), strength: w.strength, glow: w.glow ?? 0 },
    fx,
    setHighlight(on) {
      hlTarget = on ? 1 : 0;
    },
    update(t, dt) {
      for (const f of ticks) f(t, dt);
      hl += (hlTarget - hl) * Math.min(1, dt * 8);
      ringMat.opacity = hl * (0.55 + Math.sin(t * 4) * 0.2);
      ringMat.color.copy(ringBase).multiplyScalar(1 + hl);
      const s = 1 + hl * 0.03;
      group.scale.set(s, s, s);
    },
  };
}
