import * as THREE from "three";
import { Kit, ball, cone, cyl, type V3 } from "./kit";
import { range, type Rng } from "./rand";

const mixHex = (a: string, b: string, t: number) => "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

export interface Ground {
  sand: string;
  wetSand: string;
  dirt: string;
  grass: string;
  cliff: string;
  plateauTop?: string;
}

/** Extruded slab following a polar outline, between y0 and y1, with chunky rounded edges. */
export function slab(outline: (t: number) => number, radius: number, y0: number, y1: number, bevel = 0.3, seg = 40, offset: [number, number] = [0, 0]) {
  const shape = new THREE.Shape();
  for (let i = 0; i < seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const r = outline(t) * radius - bevel;
    const x = Math.cos(t) * r + offset[0];
    const y = -Math.sin(t) * r + offset[1];
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const depth = Math.max(0.05, y1 - y0 - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
}

export const TOP_Y = 1.3;

/** Island base: underwater shelf, beach ring, grassy top, optional raised plateau. Returns the plateau info. */
export function buildBase(kit: Kit, outline: (t: number) => number, R: number, ground: Ground, rng: Rng, plateau: boolean) {
  // underwater shelf: tinted toward the sea so sunlit sand doesn't glow through the shallows
  kit.add(slab(outline, R * 1.34, -4.5, -1.1, 0.6, 32), mixHex(ground.wetSand, "#2f8f9a", 0.6), { ao: 0.25 });
  kit.add(slab(outline, R, -1.4, 0.5, 0.38, 44), ground.sand, { ao: 0.45 });
  kit.add(slab(outline, R * 0.86, 0.1, TOP_Y, 0.32, 44), ground.dirt, { top: ground.grass, ao: 0.55 });
  let p: { x: number; z: number; r: number; y: number } | null = null;
  if (plateau) {
    const a = rng() * Math.PI * 2;
    const x = Math.cos(a) * R * 0.3, z = Math.sin(a) * R * 0.3;
    const pr = R * 0.36;
    kit.add(slab(outline, pr, 0.8, 3.1, 0.34, 28, [x, -z]), ground.cliff, { top: ground.plateauTop ?? ground.grass, ao: 0.6 });
    p = { x, z, r: pr, y: 3.1 };
  }
  return p;
}

// ── Decor ────────────────────────────────────────────────────────────────

export type TreeKind = "round" | "pine" | "blossom" | "palm" | "dead" | "crystal";

export interface TreeStyle {
  kind: TreeKind;
  leaves: string[];
  trunk?: string;
}

export function tree(kit: Kit, rng: Rng, at: V3, style: TreeStyle, s = 1) {
  const [x, y, z] = at;
  const trunk = style.trunk ?? "#8a5a3c";
  const leaf = style.leaves[Math.floor(rng() * style.leaves.length)]!;
  const sz = s * range(rng, 0.8, 1.25);
  switch (style.kind) {
    case "pine": {
      kit.add(cyl(0.14, 0.2, 0.7), trunk, { pos: [x, y, z], scale: sz });
      for (let i = 0; i < 3; i++) {
        kit.add(cone(1.05 - i * 0.25, 1.3, 7), leaf, { pos: [x, y + (0.5 + i * 0.7) * sz, z], scale: sz, rot: [0, rng() * 3, 0], sway: 0.06 * (i + 1) });
      }
      break;
    }
    case "round":
    case "blossom": {
      kit.add(cyl(0.13, 0.2, 1.1), trunk, { pos: [x, y, z], scale: sz });
      const n = style.kind === "blossom" ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const ox = (rng() - 0.5) * 0.7, oz = (rng() - 0.5) * 0.7;
        kit.add(ball(0.75 - i * 0.12, 1), style.leaves[Math.floor(rng() * style.leaves.length)]!, { pos: [x + ox * sz, y + (1.35 + i * 0.3) * sz, z + oz * sz], scale: sz, sway: 0.12 });
      }
      break;
    }
    case "palm": {
      let px = x, pz = z, py = y;
      const lean = rng() * Math.PI * 2;
      for (let i = 0; i < 4; i++) {
        kit.add(cyl(0.12, 0.15, 0.6, 6), trunk, { pos: [px, py, pz], scale: sz, sway: 0.02 * i });
        px += Math.cos(lean) * 0.12 * sz;
        pz += Math.sin(lean) * 0.12 * sz;
        py += 0.56 * sz;
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        kit.add(cone(0.28, 1.5, 4), leaf, { pos: [px, py, pz], rot: [Math.PI / 2 - 0.4, 0, -a], scale: sz, sway: 0.15 });
      }
      break;
    }
    case "dead": {
      kit.add(cyl(0.08, 0.18, 1.6, 5), trunk, { pos: [x, y, z], scale: sz, rot: [0.1, 0, 0.12] });
      kit.add(cyl(0.04, 0.08, 0.8, 4), trunk, { pos: [x + 0.15, y + 1.0 * sz, z], rot: [0, 0, -0.9], scale: sz });
      kit.add(cyl(0.04, 0.07, 0.6, 4), trunk, { pos: [x - 0.1, y + 1.2 * sz, z], rot: [0.8, 0, 0.5], scale: sz });
      break;
    }
    case "crystal": {
      for (let i = 0; i < 3; i++) {
        const h = range(rng, 0.8, 1.8) * sz;
        kit.add(cone(0.28, h, 5), style.leaves[i % style.leaves.length]!, {
          pos: [x + (rng() - 0.5) * 0.6, y, z + (rng() - 0.5) * 0.6],
          rot: [(rng() - 0.5) * 0.5, rng() * 3, (rng() - 0.5) * 0.5],
          glow: i === 0,
        });
      }
      break;
    }
  }
}

export function rock(kit: Kit, rng: Rng, at: V3, color: string, s = 1) {
  const g = new THREE.DodecahedronGeometry(0.5 * s, 0);
  kit.add(g, color, { pos: [at[0], at[1] + 0.15 * s, at[2]], rot: [rng(), rng() * 3, rng()], scale: [range(rng, 0.9, 1.4), range(rng, 0.6, 0.9), 1] as V3, ao: 0.3 });
}

export function bush(kit: Kit, rng: Rng, at: V3, color: string, s = 1) {
  kit.add(ball(0.45 * s, 0), color, { pos: [at[0], at[1] + 0.25 * s, at[2]], rot: [rng(), rng(), rng()], sway: 0.05 });
  kit.add(ball(0.32 * s, 0), color, { pos: [at[0] + 0.35 * s, at[1] + 0.18 * s, at[2] + 0.1], rot: [rng(), rng(), rng()], sway: 0.05 });
}
