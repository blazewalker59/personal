import * as THREE from "three";
import type { ThemeId } from "../sites";
import { Kit, ball, box, compound, cone, cyl, part, roundBox, torus, type V3 } from "./kit";
import { glowMat, shared } from "./materials";
import { createParticles } from "./particles";
import type { Rng } from "./rand";
import type { Ground, TreeStyle } from "./terrain";

export interface IslandCtx {
  kit: Kit;
  /** Group for animated pieces (island-local coords). */
  anim: THREE.Group;
  rng: Rng;
  R: number;
  /** Grass top height. */
  top: number;
  plateau: { x: number; z: number; r: number; y: number } | null;
  /** Register a per-frame animation (t = seconds). */
  tick(fn: (t: number, dt: number) => void): void;
  /** Island world position (for particles, which live in world space). */
  world: THREE.Vector3;
  /** Particles toggled with reduced motion. */
  fx(p: THREE.Object3D): void;
}

export interface Theme {
  ground: Ground;
  trees: TreeStyle;
  treeCount: number;
  plateau: boolean;
  /** Fraction of the top kept clear for the landmark. */
  clearing: number;
  wobble?: number;
  /** Label anchor height above sea level. */
  labelY: number;
  build(c: IslandCtx): void;
}

const P = Math.PI;
const greens = ["#5cbf4a", "#4aa843", "#79cf55"];
const baseGround: Ground = { sand: "#f4cf8b", wetSand: "#d9ad6c", dirt: "#b97a4a", grass: "#67c04a", cliff: "#c9956a" };

// ── small shared builders ───────────────────────────────────────────────
function flag(c: IslandCtx, at: V3, color: string, h = 2.4) {
  c.kit.add(cyl(0.05, 0.06, h, 5), "#f5efe2", { pos: at });
  c.kit.add(box(0.9, 0.5, 0.04), color, { pos: [at[0] + 0.45, at[1] + h - 0.6, at[2]], sway: 0.12 });
}

function cottage(k: Kit, at: V3, walls: string, roof: string, rotY = 0, s = 1, windowsGlow = "#ffcf6b") {
  const [x, y, z] = at;
  const r: V3 = [0, rotY, 0];
  const g = new THREE.Group();
  void g;
  k.add(roundBox(2.2 * s, 1.5 * s, 1.8 * s, 0.1), walls, { pos: [x, y, z], rot: r });
  const roofG = new THREE.CylinderGeometry(0.01, 1.55 * s, 1.2 * s, 4, 1).rotateY(P / 4).scale(1.05, 1, 0.82).translate(0, 0.6 * s, 0);
  k.add(roofG, roof, { pos: [x, y + 1.45 * s, z], rot: r, ao: 0.2 });
  const cs = Math.cos(rotY), sn = Math.sin(rotY);
  const loc = (lx: number, lz: number): [number, number] => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const [dx, dz] = loc(0, 0.91 * s);
  k.add(box(0.45 * s, 0.8 * s, 0.06), "#6b4630", { pos: [dx, y, dz], rot: r });
  for (const lx of [-0.65, 0.65]) {
    const [wx, wz] = loc(lx * s, 0.91 * s);
    k.add(box(0.38 * s, 0.38 * s, 0.05), windowsGlow, { pos: [wx, y + 0.55 * s, wz], rot: r, glow: true });
  }
  const [chx, chz] = loc(0.55 * s, -0.3 * s);
  k.add(box(0.3 * s, 0.9 * s, 0.3 * s), "#b5573b", { pos: [chx, y + 1.5 * s, chz], rot: r });
  return { chimney: [chx, y + 2.4 * s, chz] as V3 };
}

function smoke(c: IslandCtx, local: V3, color = "#f4efe9") {
  c.fx(createParticles({ count: 14, origin: [c.world.x + local[0], local[1], c.world.z + local[2]], radius: 0.3, height: 4, color, size: 0.9, speed: 0.12, mode: "rise", additive: false }));
}

function fence(k: Kit, pts: [number, number][], y: number, color = "#fbf7ee") {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const ang = Math.atan2(bz - az, bx - ax);
    const n = Math.max(1, Math.round(len / 0.5));
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      k.add(box(0.1, 0.6, 0.1), color, { pos: [ax + (bx - ax) * t, y, az + (bz - az) * t], ao: 0.2 });
    }
    for (const h of [0.2, 0.45]) {
      k.add(box(len, 0.07, 0.05), color, { pos: [(ax + bx) / 2, y + h, (az + bz) / 2], rot: [0, -ang, 0], ao: 0 });
    }
  }
}

function stringLights(k: Kit, a: V3, b: V3, color: string, n = 9, sag = 0.5) {
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const y = a[1] + (b[1] - a[1]) * t - Math.sin(t * P) * sag;
    k.add(ball(0.09, 0), color, { pos: [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t], glow: true });
  }
}

function lathe(profile: [number, number][], seg = 12, phiStart = 0, phiLen = P * 2) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg, phiStart, phiLen);
}

function canvasPanel(w: number, h: number, draw: (g: CanvasRenderingContext2D, cw: number, ch: number) => void) {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = Math.round((256 * h) / w);
  const g = cv.getContext("2d")!;
  draw(g, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  mat.color.setScalar(1.25);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return { mesh, redraw: () => { draw(g, cv.width, cv.height); tex.needsUpdate = true; } };
}

// ── Themes ───────────────────────────────────────────────────────────────
export const themes: Record<ThemeId, Theme> = {
  // Sportsline: newsprint-cream floodlit stadium with a live scoreboard.
  stadium: {
    ground: { ...baseGround, grass: "#5dbb4c" },
    trees: { kind: "round", leaves: greens },
    treeCount: 7,
    plateau: false,
    clearing: 0.78,
    labelY: 8,
    build(c) {
      const { kit: k, top: y } = c;
      const sx = 1.25;
      k.add(cyl(3.5, 3.5, 0.12, 28), "#4fae4a", { pos: [0, y, 0], scale: [sx, 1, 1], ao: 0 });
      for (let i = -2; i <= 2; i++) k.add(box(0.06, 0.03, 4.6), "#fbfbf4", { pos: [i * 1.4, y + 0.12, 0], ao: 0 });
      k.add(torus(1.0, 0.05, 3, 20), "#fbfbf4", { pos: [0, y + 0.14, 0], rot: [P / 2, 0, 0], ao: 0 });
      const prof: [number, number][] = [[3.7, 0], [3.7, 0.45], [4.15, 0.45], [4.15, 0.95], [4.6, 0.95], [4.6, 1.45], [5.0, 1.45], [5.0, 2.0], [5.25, 2.0], [5.25, 0]];
      const gap = 1.5;
      k.add(lathe(prof, 30, P / 4 + gap / 2, P * 2 - gap), "#efe7d6", { pos: [0, y, 0], scale: [sx, 1, 1], top: "#e2552c", ao: 0.25 });
      for (const [a, ht] of [[0.4, 6], [2.0, 6], [3.6, 6], [5.0, 6]] as const) {
        const px = Math.cos(a) * 5.7 * sx, pz = Math.sin(a) * 5.7;
        k.add(cyl(0.12, 0.18, ht, 6), "#d9d4c7", { pos: [px, y, pz] });
        k.add(roundBox(1.1, 0.5, 0.3, 0.06), "#3a3a3a", { pos: [px, y + ht, pz], rot: [0, -a + P / 2, 0] });
        k.add(box(0.9, 0.32, 0.05), "#fff7c8", { pos: [px - Math.cos(a) * 0.17, y + ht + 0.09, pz - Math.sin(a) * 0.17], rot: [0, -a + P / 2, 0], glow: true });
      }
      // scoreboard
      const sa = -P * 0.75;
      const bx = Math.cos(sa) * 5.9 * sx, bz = Math.sin(sa) * 5.9;
      k.add(cyl(0.15, 0.2, 3.2, 6), "#3a3a3a", { pos: [bx - 0.9, y, bz + 0.9] });
      k.add(cyl(0.15, 0.2, 3.2, 6), "#3a3a3a", { pos: [bx + 0.9, y, bz - 0.9] });
      k.add(roundBox(3.4, 1.9, 0.4, 0.1), "#22262c", { pos: [bx, y + 2.6, bz], rot: [0, P / 4, 0] });
      let home = 101, away = 98;
      const board = canvasPanel(3.0, 1.5, (g, w, h) => {
        g.fillStyle = "#0b0f14"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#ff6a3d"; g.font = "bold 22px sans-serif"; g.textAlign = "center";
        g.fillText("LIVE · Q4 0:38", w / 2, 28);
        g.font = "bold 56px sans-serif"; g.fillStyle = "#ffe9a8";
        g.fillText(`${away}`, w * 0.27, h - 30); g.fillText(`${home}`, w * 0.73, h - 30);
        g.fillStyle = "#7fd1ff"; g.font = "bold 18px sans-serif";
        g.fillText("AWAY", w * 0.27, 56); g.fillText("HOME", w * 0.73, 56);
      });
      board.mesh.position.set(bx + 0.16, y + 3.55, bz + 0.16);
      board.mesh.rotation.y = P / 4;
      c.anim.add(board.mesh);
      let next = 4;
      c.tick((t) => {
        if (t > next) { next = t + 3 + Math.random() * 4; if (Math.random() < 0.5) home += 2 + (Math.random() < 0.3 ? 1 : 0); else away += 2; board.redraw(); }
      });
      flag(c, [-2.8 * sx, y + 2.0, 4.2], "#e2552c", 2);
      flag(c, [3.2 * sx, y + 2.0, -3.9], "#1f6feb", 2);
    },
  },

  // Dream Team: navy & gold hall of champions — spinning trophy, draft board, podium.
  trophy: {
    ground: { ...baseGround, grass: "#5fbb57", plateauTop: "#77cc60" },
    trees: { kind: "pine", leaves: ["#3f9a4f", "#2f8a49"] },
    treeCount: 8,
    plateau: true,
    clearing: 0.62,
    labelY: 9,
    build(c) {
      const { kit: k, top: y } = c;
      k.add(roundBox(2.4, 1.0, 2.4, 0.15), "#1d2a4d", { pos: [0, y, 0], top: "#2b3d6e" });
      k.add(roundBox(1.8, 0.3, 1.8, 0.08), "#d9a21b", { pos: [0, y + 1.0, 0] });
      const cup = compound((kk) => {
        kk.add(lathe([[0.0, 0], [0.7, 0], [0.7, 0.2], [0.22, 0.35], [0.16, 1.0], [0.3, 1.2], [0.95, 1.6], [1.05, 2.6], [0.95, 2.62], [0.0, 2.1]], 14), "#f2b632", { ao: 0.15 });
        kk.add(torus(0.42, 0.08, 5, 12, P), "#f2b632", { pos: [-1.0, 2.1, 0], rot: [0, 0, P / 2] });
        kk.add(torus(0.42, 0.08, 5, 12, P), "#f2b632", { pos: [1.0, 2.1, 0], rot: [0, 0, -P / 2] });
        kk.add(ball(0.25, 0), "#ffe7a0", { pos: [0, 2.65, 0], glow: true });
      });
      cup.position.set(0, y + 1.3, 0);
      c.anim.add(cup);
      c.tick((t) => { cup.rotation.y = t * 0.5; });
      c.fx(createParticles({ count: 26, origin: [c.world.x, y + 2.3, c.world.z], radius: 1.6, height: 2.2, color: "#fff2b0", size: 0.35, speed: 0.4, mode: "hover", intensity: 2.2 }));
      // draft board
      const ba = P * 1.25;
      const bx = Math.cos(ba) * 3.6, bz = Math.sin(ba) * 3.6;
      k.add(roundBox(4.6, 2.9, 0.35, 0.1), "#1d2a4d", { pos: [bx, y + 0.5, bz], rot: [0, P / 4, 0] });
      k.add(box(0.2, 0.6, 0.2), "#1d2a4d", { pos: [bx - 1.4, y, bz + 1.4] });
      k.add(box(0.2, 0.6, 0.2), "#1d2a4d", { pos: [bx + 1.4, y, bz - 1.4] });
      const team = ["#e85d3a", "#3a8be8", "#f2b632", "#46c07a", "#b56be8"];
      for (let r = 0; r < 4; r++) for (let col = 0; col < 5; col++) {
        const lx = (col - 2) * 0.82, ly = y + 0.75 + r * 0.6;
        const cs = Math.cos(P / 4), sn = Math.sin(P / 4);
        const filled = c.rng() < 0.8;
        k.add(box(0.7, 0.45, 0.06), filled ? team[(r + col) % 5]! : "#2e4170", { pos: [bx + lx * cs + 0.22 * sn, ly, bz - lx * sn + 0.22 * cs], rot: [0, P / 4, 0], ao: 0 });
      }
      // podium
      const pa = P * 0.25;
      const px = Math.cos(pa) * 3.8, pz = Math.sin(pa) * 3.8;
      const steps: [number, number, string][] = [[0, 1.1, "#f2b632"], [-1, 0.75, "#cfd6e0"], [1, 0.5, "#cd7f45"]];
      for (const [o, h, col] of steps) k.add(roundBox(0.95, h, 0.95, 0.08), "#f5f1e6", { pos: [px + o * 0.7, y, pz - o * 0.7], top: col });
      if (c.plateau) {
        const p = c.plateau;
        flag(c, [p.x, p.y, p.z], "#e85d3a", 2.6);
        flag(c, [p.x + 0.9, p.y, p.z + 0.5], "#f2b632", 2.2);
      }
    },
  },

  // npball: ballpark under cherry blossoms, red torii, glowing paper lanterns.
  "ballpark-jp": {
    ground: { ...baseGround, grass: "#6cc35a", plateauTop: "#7fcc63" },
    trees: { kind: "blossom", leaves: ["#f9a8c8", "#ffc4dc", "#f48fb8"], trunk: "#5a3a34" },
    treeCount: 9,
    plateau: true,
    clearing: 0.62,
    labelY: 8,
    build(c) {
      const { kit: k, top: y } = c;
      // diamond
      k.add(cyl(3.6, 3.6, 0.08, 6, ), "#7fd06a", { pos: [0, y, 0], ao: 0 });
      k.add(box(2.8, 0.1, 2.8), "#d39159", { pos: [0.4, y + 0.02, 0.4], rot: [0, P / 4, 0], ao: 0 });
      k.add(box(1.9, 0.12, 1.9), "#7fd06a", { pos: [0.4, y + 0.03, 0.4], rot: [0, P / 4, 0], ao: 0 });
      k.add(cyl(0.35, 0.45, 0.18, 8), "#d39159", { pos: [0.4, y + 0.05, 0.4], ao: 0 });
      for (const [bx, bz] of [[0.4 + 1.95, 0.4], [0.4, 0.4 - 1.95], [0.4 - 1.95, 0.4], [0.4, 0.4 + 1.95]] as const) {
        k.add(box(0.28, 0.12, 0.28), "#ffffff", { pos: [bx, y + 0.08, bz], rot: [0, P / 4, 0], ao: 0 });
      }
      // torii
      const ta = P * 0.25, tr = c.R * 0.66;
      const tx = Math.cos(ta) * tr, tz = Math.sin(ta) * tr;
      const tg = compound((kk) => {
        for (const o of [-1.1, 1.1]) kk.add(cyl(0.16, 0.2, 3.2, 8), "#e0362c", { pos: [o, 0, 0] });
        kk.add(box(3.0, 0.22, 0.32), "#e0362c", { pos: [0, 2.45, 0] });
        kk.add(roundBox(3.8, 0.3, 0.5, 0.08), "#2a2522", { pos: [0, 3.15, 0] });
        kk.add(box(0.18, 0.7, 0.2), "#e0362c", { pos: [0, 2.5, 0] });
      });
      tg.position.set(tx, y, tz);
      tg.rotation.y = -ta + P / 2;
      c.anim.add(tg);
      // lanterns on a string
      const a: V3 = [-3.2, y + 2.2, 2.4], b: V3 = [-0.6, y + 2.2, 3.9];
      k.add(cyl(0.05, 0.06, 2.2, 5), "#5a3a34", { pos: [a[0], y, a[2]] });
      k.add(cyl(0.05, 0.06, 2.2, 5), "#5a3a34", { pos: [b[0], y, b[2]] });
      for (let i = 1; i < 5; i++) {
        const t = i / 5;
        k.add(cyl(0.2, 0.2, 0.42, 8), "#ffb04a", { pos: [a[0] + (b[0] - a[0]) * t, y + 1.55 - Math.sin(t * P) * 0.3, a[2] + (b[2] - a[2]) * t], glow: true, sway: 0.04 });
      }
      // stone lantern on plateau
      if (c.plateau) {
        const p = c.plateau;
        k.add(cyl(0.3, 0.4, 0.3, 6), "#b7b2a6", { pos: [p.x, p.y, p.z] });
        k.add(cyl(0.12, 0.14, 0.9, 6), "#b7b2a6", { pos: [p.x, p.y + 0.3, p.z] });
        k.add(box(0.5, 0.4, 0.5), "#ffd27a", { pos: [p.x, p.y + 1.2, p.z], glow: true });
        k.add(cone(0.6, 0.4, 6), "#9c978c", { pos: [p.x, p.y + 1.6, p.z] });
      }
      c.fx(createParticles({ count: 60, origin: [c.world.x, y, c.world.z], radius: c.R * 0.9, height: 6, color: "#ffc0d8", color2: "#ff8fb5", size: 0.22, speed: 0.06, mode: "fall", additive: false }));
    },
  },

  // Budgy: mint counting-house cove — coin jars, a spinning coin, a home for two.
  "coin-jars": {
    ground: { ...baseGround, grass: "#66c48e", dirt: "#b88356" },
    trees: { kind: "round", leaves: ["#4fbf86", "#3daa78", "#74d29d"] },
    treeCount: 7,
    plateau: false,
    clearing: 0.68,
    labelY: 8,
    build(c) {
      const { kit: k, top: y } = c;
      const lids = ["#7aa2f7", "#f2c94c", "#b58cf0"];
      const fills = [0.65, 0.92, 0.55];
      const glass = new THREE.Group();
      const glassMat = new THREE.MeshPhongMaterial({ color: "#d8fff1", transparent: true, opacity: 0.35, shininess: 80, depthWrite: false });
      lids.forEach((lid, i) => {
        const x = -2.2 + i * 2.0, z = -1.6 + i * 0.6;
        const h = 2.2;
        const nCoins = Math.round((fills[i]! * h) / 0.11);
        for (let j = 0; j < nCoins; j++) k.add(cyl(0.62, 0.62, 0.1, 12), j % 2 ? "#f6c443" : "#e9ae2c", { pos: [x, y + j * 0.11, z], ao: 0.05 });
        k.add(cyl(0.72, 0.72, 0.25, 14), lid, { pos: [x, y + h, z] });
        const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, h, 16, 1, true).translate(0, h / 2, 0), glassMat);
        jar.position.set(x, y, z);
        glass.add(jar);
      });
      c.anim.add(glass);
      // coin pile + spinning giant coin
      for (let i = 0; i < 12; i++) k.add(cyl(0.3, 0.3, 0.08, 10), "#f6c443", { pos: [2.6 + (c.rng() - 0.5) * 1.2, y + Math.floor(i / 4) * 0.08, 1.4 + (c.rng() - 0.5) * 1.2], rot: [0, 0, (c.rng() - 0.5) * 0.3] });
      k.add(roundBox(1.0, 0.8, 1.0, 0.1), "#2fae84", { pos: [-0.4, y, 2.4] });
      const coin = compound((kk) => {
        kk.add(cyl(1.0, 1.0, 0.22, 20), "#f6c443", { rot: [P / 2, 0, 0], pos: [0, 0, -0.11], ao: 0 });
        kk.add(cyl(0.7, 0.7, 0.26, 20), "#2fae84", { rot: [P / 2, 0, 0], pos: [0, 0, -0.13], ao: 0 });
        kk.add(box(0.18, 0.8, 0.3), "#f6c443", { pos: [0, -0.4, -0.15], ao: 0 });
      });
      coin.position.set(-0.4, y + 2.0, 2.4);
      c.anim.add(coin);
      // hopping coin
      const hop = part(cyl(0.3, 0.3, 0.08, 10), "#f6c443", { ao: 0 });
      c.anim.add(hop);
      c.tick((t) => {
        coin.rotation.y = t * 1.2;
        coin.position.y = y + 2.0 + Math.sin(t * 2) * 0.12;
        const u = (t * 0.35) % 1;
        hop.position.set(2.6 + (-0.2 - 2.6) * u, y + 0.4 + Math.sin(u * P) * 3.2 + u * 2.0, 1.4 + (-1.0 - 1.4) * u);
        hop.rotation.x = u * 12;
        hop.visible = u < 0.95;
      });
      cottage(k, [3.2, y, -2.2], "#fbf6ea", "#2fae84", -P / 4, 0.75);
      cottage(k, [1.4, y, -3.6], "#fbf6ea", "#5fd0a6", -P / 4, 0.7);
    },
  },

  // dinnertable: long-table feast in a kitchen garden, string lights, chimney smoke.
  feast: {
    ground: { ...baseGround, grass: "#78c64d" },
    trees: { kind: "round", leaves: ["#6cbf3e", "#8fd14f", "#e8a33b"] },
    treeCount: 6,
    plateau: false,
    clearing: 0.72,
    labelY: 7.5,
    build(c) {
      const { kit: k, top: y } = c;
      const rot: V3 = [0, P / 4, 0];
      const g = new THREE.Group();
      void g;
      const T = (lx: number, lz: number): [number, number] => {
        const cs = Math.cos(P / 4), sn = Math.sin(P / 4);
        return [lx * cs + lz * sn, -lx * sn + lz * cs];
      };
      for (const [lx, lz] of [[-2.2, -0.6], [2.2, -0.6], [-2.2, 0.6], [2.2, 0.6]] as const) {
        const [x, z] = T(lx, lz); k.add(box(0.15, 0.9, 0.15), "#8a5530", { pos: [x, y, z] });
      }
      k.add(roundBox(5.0, 0.18, 1.7, 0.06), "#a8693e", { pos: [0, y + 0.9, 0], rot });
      k.add(box(5.1, 0.04, 1.85), "#fff4e0", { pos: [0, y + 1.08, 0], rot, ao: 0 });
      k.add(box(5.12, 0.045, 0.5), "#d9583b", { pos: [0, y + 1.09, 0], rot, ao: 0 });
      for (const lz of [-1.35, 1.35]) { const [x, z] = T(0, lz); k.add(roundBox(4.6, 0.5, 0.45, 0.06), "#8a5530", { pos: [x, y, z], rot }); }
      for (let i = 0; i < 5; i++) for (const lz of [-0.55, 0.55]) {
        const [x, z] = T(-2 + i, lz);
        k.add(cyl(0.26, 0.2, 0.05, 12), "#ffffff", { pos: [x, y + 1.12, z], ao: 0 });
      }
      const dishes: [number, string, number][] = [[-1.5, "#c0582f", 0.35], [-0.5, "#f2c060", 0.4], [0.5, "#7a3f22", 0.45], [1.5, "#e0473b", 0.3]];
      for (const [lx, col, r] of dishes) {
        const [x, z] = T(lx, 0);
        k.add(cyl(r + 0.1, r, 0.12, 12), "#f6ecd8", { pos: [x, y + 1.12, z], ao: 0 });
        k.add(ball(r, 1), col, { pos: [x, y + 1.25, z], scale: [1, 0.6, 1] as V3, ao: 0 });
      }
      for (const lx of [-2.3, 2.3]) {
        const [x, z] = T(lx, 0);
        k.add(cyl(0.06, 0.08, 0.5, 6), "#fff4e0", { pos: [x, y + 1.12, z] });
        k.add(cone(0.07, 0.2, 5), "#ffc35c", { pos: [x, y + 1.62, z], glow: true });
      }
      const ph = cottage(k, [-2.4, y, -3.0], "#f6dcb4", "#c8642f", P / 4 + 0.2, 0.95);
      smoke(c, ph.chimney);
      // garden beds + pumpkins
      for (let i = 0; i < 3; i++) {
        const [x, z] = T(-0.5 + i * 1.1, 3.0);
        k.add(roundBox(0.8, 0.25, 1.8, 0.06), "#8a5530", { pos: [x, y, z], rot });
        for (let j = 0; j < 3; j++) { const [bx, bz] = T(-0.5 + i * 1.1, 2.4 + j * 0.6); k.add(ball(0.26, 0), i === 1 ? "#f08a2a" : "#4ea83a", { pos: [bx, y + 0.4, bz], sway: 0.03 }); }
      }
      const [ax, az] = T(-2.8, 0), [bx, bz] = T(2.8, 0);
      k.add(cyl(0.06, 0.08, 2.6, 5), "#6b4630", { pos: [ax, y, az] });
      k.add(cyl(0.06, 0.08, 2.6, 5), "#6b4630", { pos: [bx, y, bz] });
      stringLights(k, [ax, y + 2.6, az], [bx, y + 2.6, bz], "#ffe39a", 12, 0.6);
    },
  },

  // Tome: scriptorium tower, giant open book, trading cards orbiting.
  library: {
    ground: { ...baseGround, grass: "#5fb760", plateauTop: "#70c46c" },
    trees: { kind: "round", leaves: ["#3d7a4f", "#4f9a5f", "#5fb36a"] },
    treeCount: 7,
    plateau: false,
    clearing: 0.7,
    labelY: 10,
    build(c) {
      const { kit: k, top: y } = c;
      const tx = -2.0, tz = -2.0;
      k.add(cyl(1.5, 1.7, 4.4, 10), "#e6dcc4", { pos: [tx, y, tz], ao: 0.3 });
      k.add(cyl(1.75, 1.75, 0.3, 10), "#cfc2a4", { pos: [tx, y + 4.4, tz] });
      k.add(cone(1.9, 2.4, 10), "#3d7a4f", { pos: [tx, y + 4.7, tz] });
      k.add(ball(0.18, 0), "#f2c94c", { pos: [tx, y + 7.2, tz], glow: true });
      for (let i = 0; i < 3; i++) {
        const a = P / 4 + (i - 1) * 0.7;
        k.add(roundBox(0.45, 0.8, 0.1, 0.04), "#ffd27a", { pos: [tx + Math.cos(a) * 1.58, y + 1.2 + (i % 2) * 1.6, tz + Math.sin(a) * 1.58], rot: [0, -a + P / 2, 0], glow: true });
      }
      k.add(roundBox(0.7, 1.2, 0.1, 0.05), "#6b4630", { pos: [tx + 1.15, y, tz + 1.15], rot: [0, P / 4, 0] });
      // open book
      const bx = 1.6, bz = 1.4;
      k.add(roundBox(3.6, 0.25, 2.6, 0.08), "#3d7a4f", { pos: [bx, y, bz], rot: [0, P / 4, 0] });
      for (const s of [-1, 1]) {
        const cs = Math.cos(P / 4), sn = Math.sin(P / 4);
        const lx = s * 0.85;
        k.add(box(1.6, 0.22, 2.3), "#fff8e6", { pos: [bx + lx * cs, y + 0.25, bz - lx * sn], rot: [0, P / 4, s * -0.12], ao: 0 });
      }
      // stacks
      const cols = ["#d9583b", "#3a8be8", "#f2c94c", "#8a5cc2", "#2fae84", "#e85d9a"];
      for (const [sx, sz, n] of [[3.4, -1.2, 5], [2.6, -2.4, 3], [-0.4, 3.6, 4]] as const) {
        for (let i = 0; i < n; i++) k.add(roundBox(1.0, 0.24, 0.7, 0.04), cols[(i + n) % cols.length]!, { pos: [sx, y + i * 0.25, sz], rot: [0, c.rng() * 0.6, 0], ao: 0.15 });
      }
      // inkpot + quill
      k.add(cyl(0.25, 0.3, 0.4, 8), "#1c1c28", { pos: [-0.6, y, 0.8] });
      k.add(cone(0.12, 1.5, 4), "#fffdf5", { pos: [-0.55, y + 0.35, 0.8], rot: [0, 0, -0.35], sway: 0.05 });
      // orbiting cards
      const cards = new THREE.Group();
      cards.position.set(bx, y + 2.3, bz);
      const rarity = ["#f2c94c", "#7aa2f7", "#e85d9a", "#46c07a", "#b56be8"];
      rarity.forEach((col, i) => {
        const card = compound((kk) => {
          kk.add(box(0.75, 1.05, 0.05), "#fff8e6", { ao: 0 });
          kk.add(box(0.6, 0.55, 0.06), col, { pos: [0, 0.38, 0], ao: 0 });
        });
        card.userData.i = i;
        cards.add(card);
      });
      c.anim.add(cards);
      c.tick((t) => {
        cards.children.forEach((card, i) => {
          const a = t * 0.5 + (i / 5) * P * 2;
          card.position.set(Math.cos(a) * 1.8, Math.sin(t * 1.3 + i) * 0.25, Math.sin(a) * 1.8);
          card.rotation.y = -a + t * 0.8;
        });
      });
    },
  },

  // Bookworm: dark violet isle with a neon ring portal swallowing a spiral of books.
  wormhole: {
    ground: { sand: "#6b5a8f", wetSand: "#4b3d6e", dirt: "#2d2050", grass: "#3b2a6b", cliff: "#2a1f45" },
    trees: { kind: "crystal", leaves: ["#ff4fd8", "#7a5cff", "#4fe3ff"] },
    treeCount: 8,
    plateau: false,
    clearing: 0.62,
    labelY: 10,
    build(c) {
      const { kit: k, top: y } = c;
      const portal = new THREE.Group();
      portal.position.set(0, y + 3.6, 0);
      portal.rotation.y = P / 4;
      const ringCols = ["#ffc14d", "#ff4fd8", "#a14df0", "#4fe3ff"];
      const rings = ringCols.map((col, i) => {
        const r = part(torus(2.6 - i * 0.45, 0.11, 6, 40), col, { glow: true });
        portal.add(r);
        return r;
      });
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(2.5, 40),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          uniforms: { uTime: shared.uTime },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `uniform float uTime; varying vec2 vUv;
            void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
              float s = sin(a * 5.0 + r * 14.0 - uTime * 3.0) * 0.5 + 0.5;
              vec3 col = mix(vec3(0.62, 0.2, 1.0), vec3(0.2, 0.9, 1.0), s) * (1.0 - r) * 1.6 + vec3(1.0, 0.8, 0.4) * pow(1.0 - r, 6.0) * 2.0;
              gl_FragColor = vec4(col, (1.0 - smoothstep(0.85, 1.0, r)) * 0.9); }`,
        }),
      );
      portal.add(disc);
      c.anim.add(portal);
      for (const s of [-1, 1]) k.add(roundBox(0.6, 1.2, 0.6, 0.1), "#2a1f45", { pos: [s * 1.6 * Math.cos(P / 4), y, -s * 1.6 * Math.sin(P / 4)], top: "#7a5cff" });
      const bookCols = ["#ff4fd8", "#4fe3ff", "#ffc14d", "#7a5cff", "#ff7a59", "#46e0a0"];
      const books = new THREE.Group();
      for (let i = 0; i < 12; i++) books.add(part(roundBox(0.6, 0.8, 0.16, 0.04), bookCols[i % bookCols.length]!, { glow: i % 3 === 0 }));
      books.position.copy(portal.position);
      c.anim.add(books);
      c.tick((t) => {
        rings.forEach((r, i) => { r.rotation.z = t * (0.3 + i * 0.15) * (i % 2 ? -1 : 1); r.rotation.x = Math.sin(t * 0.5 + i) * 0.25; });
        books.children.forEach((b, i) => {
          const u = (t * 0.08 + i / 12) % 1;
          const rad = 5.5 * (1 - u) + 0.2;
          const a = u * P * 4 + i;
          b.position.set(Math.cos(a) * rad, Math.sin(a * 0.7) * (1 - u) * 1.5, Math.sin(a) * rad);
          b.rotation.set(t + i, t * 1.3 + i, 0);
          b.scale.setScalar(1 - u * 0.8);
        });
      });
      c.fx(createParticles({ count: 50, origin: [c.world.x, y, c.world.z], radius: c.R, height: 7, color: "#4fe3ff", color2: "#ff4fd8", size: 0.25, speed: 0.1, mode: "hover", intensity: 2 }));
    },
  },

  // CrimeWeb: moody dusk rock — broadcast tower, TV shack, tape and evidence markers.
  crime: {
    ground: { sand: "#bcae90", wetSand: "#8f8670", dirt: "#4b4238", grass: "#4d6150", cliff: "#5a5650", plateauTop: "#56695a" },
    trees: { kind: "dead", leaves: ["#3b4a3e"], trunk: "#3a332e" },
    treeCount: 6,
    plateau: true,
    clearing: 0.6,
    labelY: 11,
    build(c) {
      const { kit: k, top: y } = c;
      const tx = -1.2, tz = -1.6, H = 7.5;
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const g = new THREE.CylinderGeometry(0.06, 0.09, H, 4).translate(0, H / 2, 0);
        const lean = 0.09;
        k.add(g, "#c9cfd6", { pos: [tx + sx * 0.75, y, tz + sz * 0.75], rot: [-sz * lean, 0, sx * lean], ao: 0.1 });
      }
      for (let i = 1; i < 7; i++) {
        const hh = (i / 7) * H, w = 1.5 * (1 - (i / 7) * 0.85);
        k.add(box(w, 0.06, 0.06), "#e2553a", { pos: [tx, y + hh, tz - w / 2], ao: 0 });
        k.add(box(w, 0.06, 0.06), "#e2553a", { pos: [tx, y + hh, tz + w / 2], ao: 0 });
        k.add(box(0.06, 0.06, w), "#c9cfd6", { pos: [tx - w / 2, y + hh, tz], ao: 0 });
        k.add(box(0.06, 0.06, w), "#c9cfd6", { pos: [tx + w / 2, y + hh, tz], ao: 0 });
      }
      k.add(cyl(0.03, 0.04, 1.5, 4), "#c9cfd6", { pos: [tx, y + H, tz] });
      const beacon = part(ball(0.2, 1), "#ff3b30", { glow: true });
      beacon.position.set(tx, y + H + 1.5, tz);
      c.anim.add(beacon);
      // shack with flickering TV
      k.add(roundBox(2.2, 1.6, 1.8, 0.08), "#6c6e75", { pos: [2.0, y, 0.6], rot: [0, P / 4, 0] });
      k.add(roundBox(2.5, 0.2, 2.1, 0.06), "#3b3d44", { pos: [2.0, y + 1.6, 0.6], rot: [0, P / 4, 0] });
      k.add(cyl(0.05, 0.05, 0.5, 4), "#c9cfd6", { pos: [2.3, y + 1.8, 0.3] });
      k.add(cone(0.55, 0.25, 10), "#e9ecef", { pos: [2.3, y + 2.4, 0.3], rot: [0.9, P / 4, 0] });
      const tv = part(box(0.9, 0.6, 0.05), "#7fd6ff", { glow: true });
      tv.position.set(2.0 + 0.64, y + 0.6, 0.6 + 0.64);
      tv.rotation.y = P / 4;
      c.anim.add(tv);
      const tvMat = (glowMat as THREE.MeshBasicMaterial).clone();
      tv.material = tvMat;
      // tape posts + evidence markers
      const posts: [number, number][] = [[-0.4, 2.0], [1.0, 3.4], [-1.6, 3.8], [-2.6, 2.2]];
      posts.forEach(([x, z]) => k.add(cyl(0.06, 0.07, 1.0, 5), "#2b2b2b", { pos: [x, y, z] }));
      for (let i = 0; i < posts.length; i++) {
        const [ax, az] = posts[i]!, [bx, bz] = posts[(i + 1) % posts.length]!;
        const len = Math.hypot(bx - ax, bz - az);
        k.add(box(len, 0.14, 0.02), "#f2d024", { pos: [(ax + bx) / 2, y + 0.75, (az + bz) / 2], rot: [0, -Math.atan2(bz - az, bx - ax), 0], sway: 0.04, ao: 0 });
      }
      for (const [x, z] of [[-0.8, 2.9], [0.2, 3.2], [-1.6, 2.8]] as const) k.add(cone(0.18, 0.35, 3), "#f2d024", { pos: [x, y, z], ao: 0 });
      // street lamp
      k.add(cyl(0.06, 0.08, 2.8, 6), "#2b2b2b", { pos: [3.4, y, -1.8] });
      k.add(box(0.5, 0.25, 0.3), "#fff0b8", { pos: [3.4, y + 2.8, -1.8], glow: true });
      c.fx(createParticles({ count: 16, origin: [c.world.x, y - 0.4, c.world.z], radius: c.R * 0.9, height: 1.2, color: "#dfe6ea", size: 3.2, speed: 0.05, mode: "hover", additive: false, intensity: 0.45 }));
      c.tick((t) => {
        beacon.visible = Math.sin(t * 3.5) > 0;
        tvMat.color.setScalar(1.3 + Math.sin(t * 23) * 0.25 + Math.sin(t * 7.1) * 0.3);
      });
    },
  },

  // pplanner: building site — a house going up, a crane, and a savings thermometer filling to its goal.
  construction: {
    ground: { ...baseGround, grass: "#86c24f", dirt: "#c08a55" },
    trees: { kind: "round", leaves: ["#7bbf45", "#9ad05a"] },
    treeCount: 6,
    plateau: false,
    clearing: 0.74,
    labelY: 10,
    build(c) {
      const { kit: k, top: y } = c;
      k.add(cyl(3.6, 3.6, 0.08, 9), "#d8a56b", { pos: [0.3, y, 0.3], ao: 0 });
      // house frame
      const hx = -1.0, hz = -0.6;
      k.add(roundBox(3.2, 0.3, 2.6, 0.06), "#c9c3b8", { pos: [hx, y, hz], rot: [0, P / 4, 0] });
      const cs = Math.cos(P / 4), sn = Math.sin(P / 4);
      for (let i = 0; i <= 4; i++) for (const lz of [-1.2, 1.2]) {
        const lx = -1.5 + i * 0.75;
        k.add(box(0.12, 1.8, 0.12), "#e8c07a", { pos: [hx + lx * cs + lz * sn, y + 0.3, hz - lx * sn + lz * cs], rot: [0, P / 4, 0] });
      }
      for (const lz of [-1.2, 1.2]) k.add(box(3.2, 0.12, 0.14), "#e8c07a", { pos: [hx + lz * sn, y + 2.1, hz + lz * cs], rot: [0, P / 4, 0] });
      for (let i = 0; i < 3; i++) {
        const lx = -1.4 + i * 0.7;
        const tr = new THREE.CylinderGeometry(0.01, 1.5, 1.1, 3, 1).rotateZ(0).scale(1, 1, 0.06).rotateY(P / 2).translate(0, 0.55, 0);
        k.add(tr, "#e8c07a", { pos: [hx + lx * cs, y + 2.2, hz - lx * sn], rot: [0, P / 4, 0], ao: 0 });
      }
      // crane
      const cx = 2.4, cz = -2.4, H = 7.0;
      k.add(roundBox(1.2, 0.4, 1.2, 0.08), "#4b4f57", { pos: [cx, y, cz] });
      k.add(box(0.5, H, 0.5), "#f2b632", { pos: [cx, y + 0.4, cz] });
      for (let i = 0; i < 9; i++) k.add(box(0.56, 0.06, 0.56), "#d9971f", { pos: [cx, y + 0.8 + i * 0.75, cz], ao: 0 });
      const jib = compound((kk) => {
        kk.add(box(6.5, 0.35, 0.35), "#f2b632", { pos: [-1.5, 0, 0], ao: 0 });
        kk.add(roundBox(1.0, 0.7, 0.7, 0.08), "#4b4f57", { pos: [1.4, -0.2, 0] });
        kk.add(roundBox(0.7, 0.6, 0.6, 0.08), "#f08a1c", { pos: [0, 0.3, 0] });
        kk.add(box(0.03, 2.2, 0.03), "#2b2b2b", { pos: [-4.0, -2.2, 0], ao: 0 });
        kk.add(roundBox(0.9, 0.5, 0.9, 0.06), "#d9583b", { pos: [-4.0, -2.75, 0] });
      });
      jib.position.set(cx, y + H + 0.6, cz);
      c.anim.add(jib);
      // savings thermometer
      const gx = 2.4, gz = 2.2;
      k.add(roundBox(1.2, 0.4, 1.2, 0.1), "#4b4f57", { pos: [gx, y, gz] });
      const tubeMat = new THREE.MeshPhongMaterial({ color: "#e6fbff", transparent: true, opacity: 0.35, depthWrite: false });
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 4.2, 14, 1, true).translate(0, 2.1, 0), tubeMat);
      tube.position.set(gx, y + 0.4, gz);
      c.anim.add(tube);
      const fill = part(cyl(0.34, 0.34, 1, 12), "#46c07a", { ao: 0 });
      fill.position.set(gx, y + 0.4, gz);
      c.anim.add(fill);
      k.add(ball(0.2, 1), "#ffd34d", { pos: [gx, y + 4.9, gz], glow: true });
      flag(c, [gx + 0.5, y + 0.4, gz - 0.5], "#46c07a", 4.4);
      for (let i = 1; i < 5; i++) k.add(box(0.25, 0.04, 0.04), "#ffffff", { pos: [gx + 0.5, y + 0.4 + i * 0.84, gz], ao: 0 });
      // bricks + cones
      for (let i = 0; i < 9; i++) k.add(box(0.5, 0.22, 0.25), "#c8553a", { pos: [-1.8 + (i % 3) * 0.52, y + Math.floor(i / 3) * 0.23, 2.8] });
      for (const [x, z] of [[0.6, 3.6], [-3.2, 1.6], [3.8, 0.2]] as const) {
        k.add(cone(0.25, 0.6, 8), "#f08a1c", { pos: [x, y, z] });
        k.add(cyl(0.16, 0.19, 0.1, 8), "#ffffff", { pos: [x, y + 0.25, z], ao: 0 });
      }
      c.tick((t) => {
        jib.rotation.y = Math.sin(t * 0.25) * 1.3;
        const u = (t * 0.06) % 1.2;
        const f = Math.min(1, u) * 4.0 + 0.1;
        fill.scale.set(1, f, 1);
      });
    },
  },

  // Ember: campfire chat circle — flickering flames, sparks, rising speech bubbles.
  campfire: {
    ground: { ...baseGround, grass: "#5bb24a" },
    trees: { kind: "pine", leaves: ["#2f8a49", "#3f9a4f", "#4fae5a"] },
    treeCount: 11,
    plateau: false,
    clearing: 0.62,
    labelY: 8,
    build(c) {
      const { kit: k, top: y } = c;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * P * 2;
        k.add(new THREE.DodecahedronGeometry(0.28, 0), "#9b9488", { pos: [Math.cos(a) * 0.9, y + 0.15, Math.sin(a) * 0.9], rot: [i, i * 2, 0], ao: 0.2 });
      }
      k.add(cyl(0.12, 0.12, 1.3, 6), "#6b4630", { pos: [0, y + 0.15, -0.6], rot: [0.5, 0, 0] });
      k.add(cyl(0.12, 0.12, 1.3, 6), "#6b4630", { pos: [0.55, y + 0.15, 0.3], rot: [0.5, 2.1, 0] });
      k.add(cyl(0.12, 0.12, 1.3, 6), "#6b4630", { pos: [-0.55, y + 0.15, 0.3], rot: [0.5, -2.1, 0] });
      const flames = [["#ff5a1f", 0.55, 1.6], ["#ffa31a", 0.38, 1.2], ["#ffe066", 0.2, 0.8]] as const;
      const fl = flames.map(([col, r, h]) => { const m = part(cone(r, h, 6), col, { glow: true }); m.position.set(0, y + 0.2, 0); c.anim.add(m); return m; });
      c.fx(createParticles({ count: 40, origin: [c.world.x, y + 0.6, c.world.z], radius: 0.4, height: 4.5, color: "#ffb347", color2: "#ff5a1f", size: 0.18, speed: 0.5, mode: "rise", intensity: 2.5 }));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * P * 2 + 0.4;
        k.add(cyl(0.3, 0.3, 1.4, 8), "#8a5a3c", { pos: [Math.cos(a) * 2.3, y + 0.3, Math.sin(a) * 2.3], rot: [P / 2, 0, -a + P / 2], top: "#d9a66b" });
      }
      const tent = (x: number, z: number, col: string, r: number) => {
        const g = new THREE.CylinderGeometry(0.01, 1.4, 1.6, 4, 1).rotateY(P / 4).scale(1, 1, 1.3).translate(0, 0.8, 0);
        k.add(g, col, { pos: [x, y, z], rot: [0, r, 0] });
        k.add(new THREE.CylinderGeometry(0.01, 0.45, 0.9, 3).translate(0, 0.45, 0).scale(1, 1, 0.1), "#2b2420", { pos: [x + Math.cos(r) * 0.95, y, z - Math.sin(r) * 0.95], rot: [0, r + P / 2, 0], ao: 0 });
      };
      tent(-3.0, -1.6, "#f0562b", 0.3);
      tent(-1.2, -3.4, "#2fae9b", 1.2);
      // chat bubbles
      const bubCols = ["#ffffff", "#ffe0d1", "#d9f4ff"];
      const bubbles = bubCols.map((col) => {
        const b = compound((kk) => {
          kk.add(roundBox(1.3, 0.8, 0.3, 0.14), col, { ao: 0 });
          kk.add(new THREE.ConeGeometry(0.18, 0.35, 3).rotateZ(P), col, { pos: [-0.3, -0.1, 0], ao: 0 });
          for (const o of [-0.32, 0, 0.32]) kk.add(ball(0.09, 0), "#f0562b", { pos: [o, 0.4, 0.17], ao: 0 });
        });
        b.rotation.y = P / 4;
        c.anim.add(b);
        return b;
      });
      c.tick((t) => {
        fl.forEach((m, i) => {
          const s = 1 + Math.sin(t * (9 + i * 3) + i) * 0.12 + Math.sin(t * 17 + i * 2) * 0.06;
          m.scale.set(1 + Math.sin(t * 7 + i) * 0.08, s, 1 + Math.cos(t * 6 + i) * 0.08);
          m.rotation.y = t * (0.5 + i);
        });
        bubbles.forEach((b, i) => {
          const u = (t * 0.12 + i / 3) % 1;
          const a = i * 2.1;
          b.position.set(Math.cos(a) * 2.3, y + 2.2 + u * 3.5, Math.sin(a) * 2.3);
          const s = Math.min(1, u * 6) * (1 - Math.max(0, (u - 0.8) * 5));
          b.scale.setScalar(Math.max(0.001, s));
        });
      });
    },
  },

  // Homefolio: tidy homestead — green-roofed house, picket fence, garden, mailbox.
  home: {
    ground: { ...baseGround, grass: "#5db857" },
    trees: { kind: "round", leaves: ["#2c5e42", "#3f7d57", "#5aa56f"] },
    treeCount: 7,
    plateau: false,
    clearing: 0.72,
    labelY: 9,
    build(c) {
      const { kit: k, top: y } = c;
      const ch = cottage(k, [-0.6, y, -0.8], "#f4ecd8", "#2c5e42", P / 4, 1.5);
      smoke(c, ch.chimney);
      k.add(roundBox(1.0, 0.2, 0.8, 0.05), "#c9b99a", { pos: [-0.6 + 1.45, y, -0.8 + 1.45], rot: [0, P / 4, 0] });
      for (let i = 0; i < 5; i++) k.add(cyl(0.25, 0.25, 0.06, 7), "#d8cdb5", { pos: [0.5 + i * 0.55, y, 0.5 + i * 0.55], ao: 0 });
      const yard: [number, number][] = [[-3.5, 1.0], [-1.0, 3.6], [1.2, 3.6], [3.6, 1.2], [3.6, -1.0]];
      fence(k, yard, y);
      const flowerCols = ["#ff6b8b", "#ffd34d", "#b56be8", "#ff9a3d", "#ffffff"];
      for (let i = 0; i < 14; i++) {
        const t = i / 14;
        const x = -2.8 + t * 2.0 + (c.rng() - 0.5) * 0.3, z = 1.3 + t * 2.0 + (c.rng() - 0.5) * 0.3;
        k.add(ball(0.15, 0), flowerCols[i % flowerCols.length]!, { pos: [x, y + 0.2, z], sway: 0.04, ao: 0 });
        k.add(ball(0.18, 0), "#3f8a4a", { pos: [x, y + 0.05, z], ao: 0.2 });
      }
      // mailbox with flag
      k.add(box(0.1, 1.0, 0.1), "#6b4630", { pos: [2.8, y, 3.0] });
      k.add(roundBox(0.6, 0.4, 0.35, 0.1), "#2c5e42", { pos: [2.8, y + 1.0, 3.0], rot: [0, P / 4, 0] });
      const mf = part(box(0.05, 0.35, 0.05), "#e0362c", { ao: 0 });
      mf.position.set(2.95, y + 1.15, 2.85);
      c.anim.add(mf);
      // shed
      k.add(roundBox(1.2, 1.1, 1.0, 0.06), "#a65e3a", { pos: [2.4, y, -2.6], rot: [0, P / 4, 0] });
      k.add(roundBox(1.5, 0.15, 1.3, 0.04), "#2c5e42", { pos: [2.4, y + 1.1, -2.6], rot: [0.12, P / 4, 0] });
      c.tick((t) => { mf.rotation.z = Math.sin(t * 0.6) > 0.6 ? -P / 2 : 0; });
    },
  },

  // doco: fog-wrapped isle with a tarp-covered crate under lock — deliberately neutral.
  mystery: {
    ground: { sand: "#e2d7bd", wetSand: "#b8ab8c", dirt: "#7f7a70", grass: "#7fa08c", cliff: "#8d8a84", plateauTop: "#8fae99" },
    trees: { kind: "pine", leaves: ["#5f8a78", "#6f9a86"] },
    treeCount: 7,
    plateau: true,
    clearing: 0.6,
    labelY: 8,
    build(c) {
      const { kit: k, top: y } = c;
      k.add(roundBox(2.6, 1.8, 2.0, 0.08), "#a8784f", { pos: [0, y, 0], rot: [0, P / 4, 0] });
      k.add(roundBox(2.9, 1.6, 2.3, 0.3), "#5f7aa8", { pos: [0, y + 0.4, 0], rot: [0, P / 4, 0], ao: 0.15 });
      k.add(box(3.0, 0.08, 0.1), "#d9c08a", { pos: [0, y + 1.6, 0], rot: [0, -P / 4, 0], ao: 0 });
      const lock = compound((kk) => {
        kk.add(torus(0.22, 0.06, 5, 12, P), "#f2c94c", { pos: [0, 0.3, 0], ao: 0 });
        kk.add(roundBox(0.55, 0.45, 0.18, 0.06), "#f2c94c", { pos: [0, -0.15, 0], ao: 0 });
      });
      lock.position.set(1.0, y + 1.0, 1.0);
      lock.rotation.y = P / 4;
      c.anim.add(lock);
      // stone arch ruin
      k.add(box(0.5, 2.4, 0.5), "#b9b4aa", { pos: [-2.8, y, 1.2] });
      k.add(box(0.5, 1.6, 0.5), "#b9b4aa", { pos: [-1.6, y, 2.6] });
      k.add(box(2.2, 0.45, 0.55), "#a9a499", { pos: [-2.3, y + 2.4, 1.8], rot: [0, -0.85, 0.25] });
      // blank signpost
      k.add(box(0.12, 1.6, 0.12), "#6b4630", { pos: [2.6, y, 1.6] });
      k.add(roundBox(1.2, 0.5, 0.08, 0.04), "#e6d3a8", { pos: [2.6, y + 1.2, 1.6], rot: [0, P / 4, 0] });
      k.add(box(0.5, 0.12, 0.09), "#6b4630", { pos: [2.6, y + 1.42, 1.62], rot: [0, P / 4, 0], ao: 0 });
      c.fx(createParticles({ count: 22, origin: [c.world.x, y - 0.6, c.world.z], radius: c.R * 1.05, height: 1.6, color: "#eef3f7", size: 3.8, speed: 0.04, mode: "hover", additive: false, intensity: 0.5 }));
      c.tick((t) => { lock.rotation.z = Math.sin(t * 1.4) * 0.12; });
    },
  },
};
