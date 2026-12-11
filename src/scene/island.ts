import * as THREE from "three";
import type { Site } from "../sites";
import { Kit, type V3 } from "./kit";
import { shared } from "./materials";
import { hashString, mulberry32, outlineFn, range } from "./rand";
import { TOP_Y, buildBase, bush, rock, tree } from "./terrain";
import { themes, type IslandCtx } from "./themes";

export interface Island {
  site: Site;
  group: THREE.Group;
  /** Invisible pick target. */
  hit: THREE.Mesh;
  /** Where labels float (world). */
  labelAnchor: THREE.Vector3;
  radius: number;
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
    for (const [k, r] of [[0, R * o - 0.35], [1, R * o + 2.4]] as const) {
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
  const outline = outlineFn(rng, theme.wobble ?? 0.14);
  const kit = new Kit();
  const group = new THREE.Group();
  group.name = `island:${site.id}`;
  const [wx, wz] = site.position;
  group.position.set(wx, 0, wz);
  group.rotation.y = 0;

  const plateau = buildBase(kit, outline, R, theme.ground, rng, theme.plateau);

  // scatter trees, bushes, rocks around the rim, keeping the centre clear for the landmark
  const decor: V3[] = [];
  const tries = theme.treeCount * 6;
  for (let i = 0, placed = 0; i < tries && placed < theme.treeCount; i++) {
    const a = rng() * Math.PI * 2;
    const f = range(rng, theme.clearing, 0.95);
    const r = outline(a) * R * 0.86 * f;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (plateau && Math.hypot(x - plateau.x, z - plateau.z) < plateau.r + 0.6) continue;
    if (decor.some(([dx, , dz]) => Math.hypot(dx - x, dz - z) < 1.6)) continue;
    decor.push([x, TOP_Y, z]);
    placed++;
    tree(kit, rng, [x, TOP_Y, z], theme.trees, 0.9);
  }
  for (let i = 0; i < 6; i++) {
    const a = rng() * Math.PI * 2;
    const r = outline(a) * R * range(rng, 0.88, 0.98);
    rock(kit, rng, [Math.cos(a) * r, 0.3, Math.sin(a) * r], theme.ground.cliff, range(rng, 0.6, 1.2));
  }
  for (let i = 0; i < 5; i++) {
    const a = rng() * Math.PI * 2;
    const r = outline(a) * R * range(rng, 0.65, 0.8);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (decor.some(([dx, , dz]) => Math.hypot(dx - x, dz - z) < 1.0)) continue;
    bush(kit, rng, [x, TOP_Y, z], theme.trees.kind === "crystal" ? "#4b3a7a" : theme.trees.kind === "dead" ? "#56685a" : "#4fa84a", range(rng, 0.8, 1.2));
  }
  if (plateau && theme.trees.kind !== "crystal") {
    for (let i = 0; i < 2; i++) {
      const a = rng() * Math.PI * 2;
      tree(kit, rng, [plateau.x + Math.cos(a) * plateau.r * 0.6, plateau.y, plateau.z + Math.sin(a) * plateau.r * 0.6], theme.trees, 0.8);
    }
  }

  const anim = new THREE.Group();
  const ticks: ((t: number, dt: number) => void)[] = [];
  const fx: THREE.Object3D[] = [];
  const ctx: IslandCtx = {
    kit, anim, rng, R, top: TOP_Y, plateau,
    tick: (fn) => ticks.push(fn),
    world: group.position.clone(),
    fx: (p) => fx.push(p),
  };
  theme.build(ctx);

  group.add(kit.build(`kit:${site.id}`));
  group.add(anim);
  group.add(foamRing(outline, R, (seed % 1000) / 100));

  // highlight ring (shown on hover/focus)
  const ringMat = new THREE.MeshBasicMaterial({ color: "#fff4c2", transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const ringGeo = new THREE.RingGeometry(R * 1.12, R * 1.2, 64).rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.2;
  ring.renderOrder = 3;
  group.add(ring);

  const hit = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.05, R * 1.1, theme.labelY, 12).translate(0, theme.labelY / 2 - 1, 0), new THREE.MeshBasicMaterial({ visible: false }));
  hit.userData.siteId = site.id;
  group.add(hit);

  const ringBase = new THREE.Color("#fff4c2");
  let hl = 0, hlTarget = 0;
  return {
    site,
    group,
    hit,
    labelAnchor: new THREE.Vector3(wx, theme.labelY, wz),
    radius: R,
    fx,
    setHighlight(on) { hlTarget = on ? 1 : 0; },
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
