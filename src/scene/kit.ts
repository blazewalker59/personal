import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glowMat, swayDepthMat, toonMat } from "./materials";

export type V3 = [number, number, number];

export interface PartOpts {
  pos?: V3;
  rot?: V3;
  scale?: number | V3;
  /** Unlit + bright (feeds bloom). */
  glow?: boolean;
  /** Baked contact-AO strength at the part's base (0–1). */
  ao?: number;
  /** Wind sway amplitude at the top of the part. */
  sway?: number;
  /** Optional different colour for upward-facing faces (e.g. grass on a cliff). */
  top?: THREE.ColorRepresentation;
  /**
   * Per-face colour override (e.g. rock strata). Called per vertex with the vertex position,
   * normal.y and the y of the triangle's centroid, so bands stay crisp per face.
   */
  colorFn?: (x: number, y: number, z: number, ny: number, cy: number) => THREE.ColorRepresentation;
}

const tmpColor = new THREE.Color();
const tmpTop = new THREE.Color();
const tmpFn = new THREE.Color();
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();

/** Prepare an arbitrary geometry for merging: non-indexed, position/normal/color/aSway only. */
export function prepare(
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  opts: PartOpts = {},
) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes))
    if (name !== "position" && name !== "normal") g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();

  const s = opts.scale ?? 1;
  const sc = typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
  e.set(...(opts.rot ?? [0, 0, 0]));
  q.setFromEuler(e);
  m4.compose(new THREE.Vector3(...(opts.pos ?? [0, 0, 0])), q, sc);
  g.applyMatrix4(m4);

  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const h = Math.max(0.001, bb.max.y - bb.min.y);
  const aoH = Math.min(1.4, h * 0.55 + 0.15);
  const aoStrength = opts.ao ?? 0.58;
  tmpColor.set(color);
  if (opts.top !== undefined) tmpTop.set(opts.top);

  const colors = new Float32Array(pos.count * 3);
  const sway = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ny = nor.getY(i);
    const t = THREE.MathUtils.smoothstep(y, bb.min.y, bb.min.y + aoH);
    let ao = 1 - aoStrength * (1 - t);
    if (ny < -0.4) ao *= 0.6; // underside occlusion
    let c = opts.top !== undefined && ny > 0.55 ? tmpTop : tmpColor;
    if (opts.colorFn) {
      const b = i - (i % 3);
      const cy = (pos.getY(b) + pos.getY(b + 1) + pos.getY(b + 2)) / 3;
      c = tmpFn.set(opts.colorFn(pos.getX(i), y, pos.getZ(i), ny, cy));
    }
    // occlusion darkens *and* cools (crevices shift toward blue-violet rather than grey)
    colors[i * 3] = c.r * ao * (0.78 + 0.22 * ao);
    colors[i * 3 + 1] = c.g * ao * (0.88 + 0.12 * ao);
    colors[i * 3 + 2] = c.b * ao;
    sway[i] = (opts.sway ?? 0) * ((y - bb.min.y) / h) ** 1.5;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setAttribute("aSway", new THREE.BufferAttribute(sway, 1));
  return g;
}

/**
 * Collects many small primitives and merges them into ≤2 draw calls
 * (one lit toon mesh, one glowing mesh). Keeps a dozen islands cheap on phones.
 */
export class Kit {
  private solid: THREE.BufferGeometry[] = [];
  private glow: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, opts: PartOpts = {}): this {
    (opts.glow ? this.glow : this.solid).push(prepare(geo, color, opts));
    return this;
  }

  build(name = "kit"): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    if (this.solid.length) {
      const mesh = new THREE.Mesh(mergeGeometries(this.solid), toonMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = swayDepthMat;
      group.add(mesh);
    }
    if (this.glow.length) {
      const mesh = new THREE.Mesh(mergeGeometries(this.glow), glowMat);
      group.add(mesh);
    }
    this.solid.forEach((g) => g.dispose());
    this.glow.forEach((g) => g.dispose());
    this.solid = [];
    this.glow = [];
    return group;
  }
}

/** A standalone (animatable) mesh using the shared materials. */
export function part(
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  opts: PartOpts = {},
): THREE.Mesh {
  const g = prepare(geo, color, { ...opts, pos: undefined, rot: undefined, scale: undefined });
  const mesh = new THREE.Mesh(g, opts.glow ? glowMat : toonMat);
  if (opts.pos) mesh.position.set(...opts.pos);
  if (opts.rot) mesh.rotation.set(...opts.rot);
  if (typeof opts.scale === "number") mesh.scale.setScalar(opts.scale);
  else if (opts.scale) mesh.scale.set(...opts.scale);
  if (!opts.glow) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  return mesh;
}

/** Merge several prepared parts into one animatable mesh (e.g. a crane jib). */
export function compound(build: (k: Kit) => void): THREE.Group {
  const k = new Kit();
  build(k);
  return k.build("compound");
}

// ── Primitive shorthands (low-poly) ───────────────────────────────────────
export const box = (w: number, h: number, d: number) =>
  new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
export const cyl = (rt: number, rb: number, h: number, seg = 8) =>
  new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, h / 2, 0);
export const cone = (r: number, h: number, seg = 7) =>
  new THREE.ConeGeometry(r, h, seg).translate(0, h / 2, 0);
export const ball = (r: number, detail = 0) => new THREE.IcosahedronGeometry(r, detail);
export const torus = (r: number, t: number, rs = 6, ts = 18, arc = Math.PI * 2) =>
  new THREE.TorusGeometry(r, t, rs, ts, arc);

/** Rounded "toy" block: a box with chamfered edges via a beveled extrude. */
export function roundBox(w: number, h: number, d: number, bevel = 0.12): THREE.BufferGeometry {
  const b = Math.min(bevel, w / 3, d / 3, h / 3);
  const shape = new THREE.Shape();
  const x = w / 2 - b,
    z = d / 2 - b;
  shape.moveTo(-x, -z);
  shape.lineTo(x, -z);
  shape.lineTo(x, z);
  shape.lineTo(-x, z);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: h - 2 * b,
    bevelEnabled: true,
    bevelSize: b,
    bevelThickness: b,
    bevelSegments: 1,
    steps: 1,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, b, 0);
  return g;
}
