import * as THREE from "three";
import { Kit, ball, cone, cyl, type V3 } from "./kit";
import { outlineFn, range, type Rng } from "./rand";

const mixHex = (a: string, b: string, t: number) =>
  "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

export interface Ground {
  sand: string;
  wetSand: string;
  dirt: string;
  grass: string;
  cliff: string;
  plateauTop?: string;
}

/** Extruded slab following a polar outline, between y0 and y1, with chunky rounded edges. */
export function slab(
  outline: (t: number) => number,
  radius: number,
  y0: number,
  y1: number,
  bevel = 0.3,
  seg = 40,
  offset: [number, number] = [0, 0],
  steps = 1,
) {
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
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    steps,
    curveSegments: 1,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
}

export const TOP_Y = 1.3;

/** Island base: underwater shelf, beach ring, grassy top, optional raised plateau. Returns the plateau info. */
export function buildBase(
  kit: Kit,
  outline: (t: number) => number,
  R: number,
  ground: Ground,
  rng: Rng,
  plateau: boolean,
) {
  // underwater shelf: tinted toward the sea so sunlit sand doesn't glow through the shallows
  kit.add(slab(outline, R * 1.34, -4.5, -1.1, 0.6, 32), mixHex(ground.wetSand, "#2f8f9a", 0.6), {
    ao: 0.25,
  });
  kit.add(slab(outline, R, -1.4, 0.5, 0.38, 44), ground.sand, { ao: 0.45 });
  kit.add(slab(outline, R * 0.86, 0.1, TOP_Y, 0.32, 44), ground.dirt, {
    top: ground.grass,
    ao: 0.55,
  });
  let p: { x: number; z: number; r: number; y: number } | null = null;
  if (plateau) {
    const a = rng() * Math.PI * 2;
    const x = Math.cos(a) * R * 0.3,
      z = Math.sin(a) * R * 0.3;
    const pr = R * 0.36;
    kit.add(slab(outline, pr, 0.8, 3.1, 0.34, 28, [x, -z]), ground.cliff, {
      top: ground.plateauTop ?? ground.grass,
      ao: 0.6,
    });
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
        kit.add(cone(1.05 - i * 0.25, 1.3, 7), leaf, {
          pos: [x, y + (0.5 + i * 0.7) * sz, z],
          scale: sz,
          rot: [0, rng() * 3, 0],
          sway: 0.06 * (i + 1),
        });
      }
      break;
    }
    case "round":
    case "blossom": {
      kit.add(cyl(0.13, 0.2, 1.1), trunk, { pos: [x, y, z], scale: sz });
      const n = style.kind === "blossom" ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const ox = (rng() - 0.5) * 0.7,
          oz = (rng() - 0.5) * 0.7;
        kit.add(ball(0.75 - i * 0.12, 1), style.leaves[Math.floor(rng() * style.leaves.length)]!, {
          pos: [x + ox * sz, y + (1.35 + i * 0.3) * sz, z + oz * sz],
          scale: sz,
          sway: 0.12,
        });
      }
      break;
    }
    case "palm": {
      let px = x,
        pz = z,
        py = y;
      const lean = rng() * Math.PI * 2;
      for (let i = 0; i < 4; i++) {
        kit.add(cyl(0.12, 0.15, 0.6, 6), trunk, { pos: [px, py, pz], scale: sz, sway: 0.02 * i });
        px += Math.cos(lean) * 0.12 * sz;
        pz += Math.sin(lean) * 0.12 * sz;
        py += 0.56 * sz;
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        kit.add(cone(0.28, 1.5, 4), leaf, {
          pos: [px, py, pz],
          rot: [Math.PI / 2 - 0.4, 0, -a],
          scale: sz,
          sway: 0.15,
        });
      }
      break;
    }
    case "dead": {
      kit.add(cyl(0.08, 0.18, 1.6, 5), trunk, { pos: [x, y, z], scale: sz, rot: [0.1, 0, 0.12] });
      kit.add(cyl(0.04, 0.08, 0.8, 4), trunk, {
        pos: [x + 0.15, y + 1.0 * sz, z],
        rot: [0, 0, -0.9],
        scale: sz,
      });
      kit.add(cyl(0.04, 0.07, 0.6, 4), trunk, {
        pos: [x - 0.1, y + 1.2 * sz, z],
        rot: [0.8, 0, 0.5],
        scale: sz,
      });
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
  kit.add(g, color, {
    pos: [at[0], at[1] + 0.15 * s, at[2]],
    rot: [rng(), rng() * 3, rng()],
    scale: [range(rng, 0.9, 1.4), range(rng, 0.6, 0.9), 1] as V3,
    ao: 0.3,
  });
}

export function bush(kit: Kit, rng: Rng, at: V3, color: string, s = 1) {
  kit.add(ball(0.45 * s, 0), color, {
    pos: [at[0], at[1] + 0.25 * s, at[2]],
    rot: [rng(), rng(), rng()],
    sway: 0.05,
  });
  kit.add(ball(0.32 * s, 0), color, {
    pos: [at[0] + 0.35 * s, at[1] + 0.18 * s, at[2] + 0.1],
    rot: [rng(), rng(), rng()],
    sway: 0.05,
  });
}

// ── Per-island terrain ─────────────────────────────────────────────────────
// Each theme describes its base as a shape + a stack of tiers (terraces, mesas, cliffs…),
// a shoreline treatment and a water tint. Everything merges into the island's Kit.

export type ShapeSpec =
  | { kind: "blob"; wobble: number }
  | { kind: "squircle"; n: number; sx?: number; sz?: number; rot?: number; wobble?: number }
  | { kind: "jagged"; wobble: number; spikes: number };

export interface TierSpec {
  /** Outline scale relative to the island radius. */
  scale: number;
  y0: number;
  y1: number;
  side: string;
  top: string;
  /** Centre offset (island-local x, z). */
  off?: [number, number];
  bevel?: number;
  /** Rock strata colours for the side faces, banded every `band` units. */
  strata?: string[];
  band?: number;
}

export interface ShoreSpec {
  kind: "rocks" | "basalt" | "pebbles" | "coins" | "none";
  color?: string;
  color2?: string;
  count?: number;
}

export interface TerrainSpec {
  shape: ShapeSpec;
  tiers: TierSpec[];
  /** Underwater shelf colour. */
  shelf: string;
  shore?: ShoreSpec;
  /** Shallow-water tint around the island (strength 0–1) and optional emissive glow. */
  water?: { tint: string; strength: number; glow?: number };
}

export interface Terrain {
  outline: (t: number) => number;
  /** Ground height at island-local (x, z); -1 in the sea. */
  heightAt(x: number, z: number): number;
  /** Is (x, z) on a flat part of a tier (not near an edge)? */
  flat(x: number, z: number, margin?: number): boolean;
  /** Radius of the outermost tier at angle t. */
  edge(t: number): number;
}

export function shapeFn(spec: ShapeSpec, rng: Rng): (t: number) => number {
  if (spec.kind === "blob") return outlineFn(rng, spec.wobble);
  if (spec.kind === "squircle") {
    const { n, sx = 1, sz = 1, rot = 0 } = spec;
    const w = outlineFn(rng, spec.wobble ?? 0.03);
    return (t) => {
      const p = t - rot;
      const r =
        1 / Math.pow(Math.abs(Math.cos(p) / sx) ** n + Math.abs(Math.sin(p) / sz) ** n, 1 / n);
      return r * w(t);
    };
  }
  const base = outlineFn(rng, spec.wobble);
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28];
  return (t) =>
    base(t) *
    (1 +
      spec.spikes *
        (0.5 * Math.sin(7 * t + ph[0]!) +
          0.3 * Math.sin(11 * t + ph[1]!) +
          0.2 * Math.abs(Math.sin(5 * t + ph[2]!)) -
          0.1));
}

export function buildTerrain(kit: Kit, spec: TerrainSpec, R: number, rng: Rng): Terrain {
  const outline = shapeFn(spec.shape, rng);
  const seg = spec.shape.kind === "jagged" ? 64 : 48;
  const t0 = spec.tiers[0]!;
  kit.add(slab(outline, R * t0.scale * 1.3, -4.5, -1.1, 0.6, 32), spec.shelf, { ao: 0.25 });
  for (const t of spec.tiers) {
    const off = t.off ?? [0, 0];
    const band = t.band ?? 0.55;
    const steps = t.strata ? Math.max(1, Math.ceil((t.y1 - t.y0) / band)) : 1;
    const g = slab(outline, R * t.scale, t.y0, t.y1, t.bevel ?? 0.3, seg, [off[0], -off[1]], steps);
    if (t.strata) {
      const strata = t.strata;
      kit.add(g, t.side, {
        ao: 0.5,
        colorFn: (_x, _y, _z, ny, cy) =>
          ny > 0.55 ? t.top : strata[Math.abs(Math.floor((cy - t.y0) / band)) % strata.length]!,
      });
    } else kit.add(g, t.side, { top: t.top, ao: 0.5 });
  }
  const inside = (t: TierSpec, x: number, z: number, margin: number) => {
    const [ox, oz] = t.off ?? [0, 0];
    const lx = x - ox,
      lz = z - oz;
    return Math.hypot(lx, lz) < outline(Math.atan2(lz, lx)) * R * t.scale - margin;
  };
  const terrain: Terrain = {
    outline,
    heightAt(x, z) {
      for (let i = spec.tiers.length - 1; i >= 0; i--)
        if (inside(spec.tiers[i]!, x, z, 0.15)) return spec.tiers[i]!.y1;
      return -1;
    },
    flat(x, z, margin = 0.7) {
      const h = terrain.heightAt(x, z);
      for (let i = spec.tiers.length - 1; i >= 0; i--) {
        const t = spec.tiers[i]!;
        if (t.y1 !== h) continue;
        if (!inside(t, x, z, margin)) return false;
        // not under the lip of a higher tier
        return !spec.tiers.some((u) => u.y1 > h && inside(u, x, z, -margin));
      }
      return false;
    },
    edge: (t) => outline(t) * R * t0.scale,
  };

  // shoreline treatment
  const sh = spec.shore;
  if (sh && sh.kind !== "none") {
    const n = sh.count ?? 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng() * 0.4;
      const r = terrain.edge(a) * range(rng, 0.94, 1.04);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (sh.kind === "rocks")
        rock(kit, rng, [x, -0.2, z], sh.color ?? "#8a7a6a", range(rng, 0.8, 1.7));
      else if (sh.kind === "pebbles")
        rock(
          kit,
          rng,
          [x, 0.0, z],
          rng() < 0.5 ? (sh.color ?? "#b9b4aa") : (sh.color2 ?? "#9a958a"),
          range(rng, 0.4, 0.8),
        );
      else if (sh.kind === "coins") {
        const k = 1 + Math.floor(rng() * 3);
        for (let j = 0; j < k; j++)
          kit.add(
            cyl(0.45, 0.45, 0.14, 10),
            j % 2 ? (sh.color2 ?? "#e0954f") : (sh.color ?? "#c87a3f"),
            {
              pos: [x, 0.3 + j * 0.15, z],
              rot: [range(rng, -0.15, 0.15), 0, range(rng, -0.15, 0.15)],
              ao: 0.15,
            },
          );
      } else {
        // basalt: clusters of hexagonal columns stepping up from the surf
        const k = 2 + Math.floor(rng() * 3);
        for (let j = 0; j < k; j++) {
          const h = range(rng, 1.2, 3.2);
          const ox = x + (rng() - 0.5) * 1.4,
            oz = z + (rng() - 0.5) * 1.4;
          kit.add(cyl(0.42, 0.46, h, 6), sh.color ?? "#1f1f25", {
            pos: [ox, -1.0, oz],
            rot: [0, rng(), 0],
            top: sh.color2 ?? "#3a3a44",
            ao: 0.4,
          });
        }
      }
    }
  }
  return terrain;
}
