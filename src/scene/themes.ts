import * as THREE from "three";
import type { ThemeId } from "../sites";
import { Kit, ball, box, compound, cone, cyl, part, roundBox, torus, type V3 } from "./kit";
import { glowMat, shared } from "./materials";
import { createParticles } from "./particles";
import type { Rng } from "./rand";
import type { Terrain, TerrainSpec, TreeStyle } from "./terrain";

export interface IslandCtx {
  kit: Kit;
  /** Group for animated pieces (island-local coords). */
  anim: THREE.Group;
  rng: Rng;
  R: number;
  /** Height of the landmark plane (main tier top). */
  top: number;
  /** Ground height at island-local (x, z). */
  h(x: number, z: number): number;
  terrain: Terrain;
  /** Register a per-frame animation (t = seconds). */
  tick(fn: (t: number, dt: number) => void): void;
  /** Island world position (for particles, which live in world space). */
  world: THREE.Vector3;
  /** Particles toggled with reduced motion. */
  fx(p: THREE.Object3D): void;
}

export interface Theme {
  /** The island base: silhouette, tiers, shoreline and water tint. */
  terrain(R: number): TerrainSpec;
  /** Landmark plane height (top of the main tier). */
  top: number;
  trees: TreeStyle;
  treeCount: number;
  treeScale?: number;
  bushes?: { count: number; color: string };
  /** Keep-clear circles for scattered decor (island-local x, z, radius). */
  clear: [number, number, number][];
  /** Label anchor height above sea level. */
  labelY: number;
  build(c: IslandCtx): void;
}

const P = Math.PI;
const mixHex = (a: string, b: string, t: number) =>
  "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

// ── small shared builders ───────────────────────────────────────────────
function flag(c: IslandCtx, at: V3, color: string, h = 2.4, pole = "#f5efe2") {
  c.kit.add(cyl(0.05, 0.06, h, 5), pole, { pos: at });
  c.kit.add(box(0.9, 0.5, 0.04), color, {
    pos: [at[0] + 0.45, at[1] + h - 0.6, at[2]],
    sway: 0.12,
  });
}

function cottage(
  k: Kit,
  at: V3,
  walls: string,
  roof: string,
  rotY = 0,
  s = 1,
  windowsGlow = "#ffcf6b",
) {
  const [x, y, z] = at;
  const r: V3 = [0, rotY, 0];
  k.add(roundBox(2.2 * s, 1.5 * s, 1.8 * s, 0.1), walls, { pos: [x, y, z], rot: r });
  const roofG = new THREE.CylinderGeometry(0.01, 1.55 * s, 1.2 * s, 4, 1)
    .rotateY(P / 4)
    .scale(1.05, 1, 0.82)
    .translate(0, 0.6 * s, 0);
  k.add(roofG, roof, { pos: [x, y + 1.45 * s, z], rot: r, ao: 0.2 });
  const cs = Math.cos(rotY),
    sn = Math.sin(rotY);
  const loc = (lx: number, lz: number): [number, number] => [
    x + lx * cs + lz * sn,
    z - lx * sn + lz * cs,
  ];
  const [dx, dz] = loc(0, 0.91 * s);
  k.add(box(0.45 * s, 0.8 * s, 0.06), "#6b4630", { pos: [dx, y, dz], rot: r });
  for (const lx of [-0.65, 0.65]) {
    const [wx, wz] = loc(lx * s, 0.91 * s);
    k.add(box(0.38 * s, 0.38 * s, 0.05), windowsGlow, {
      pos: [wx, y + 0.55 * s, wz],
      rot: r,
      glow: true,
    });
  }
  const [chx, chz] = loc(0.55 * s, -0.3 * s);
  k.add(box(0.3 * s, 0.9 * s, 0.3 * s), "#b5573b", { pos: [chx, y + 1.5 * s, chz], rot: r });
  return { chimney: [chx, y + 2.4 * s, chz] as V3 };
}

function smoke(c: IslandCtx, local: V3, color = "#f4efe9") {
  c.fx(
    createParticles({
      count: 14,
      origin: [c.world.x + local[0], local[1], c.world.z + local[2]],
      radius: 0.3,
      height: 4,
      color,
      size: 0.9,
      speed: 0.12,
      mode: "rise",
      additive: false,
    }),
  );
}

function fence(k: Kit, pts: [number, number][], y: number, color = "#fbf7ee") {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!,
      [bx, bz] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const ang = Math.atan2(bz - az, bx - ax);
    const n = Math.max(1, Math.round(len / 0.5));
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      k.add(box(0.1, 0.6, 0.1), color, {
        pos: [ax + (bx - ax) * t, y, az + (bz - az) * t],
        ao: 0.2,
      });
    }
    for (const h of [0.2, 0.45]) {
      k.add(box(len, 0.07, 0.05), color, {
        pos: [(ax + bx) / 2, y + h, (az + bz) / 2],
        rot: [0, -ang, 0],
        ao: 0,
      });
    }
  }
}

function stringLights(k: Kit, a: V3, b: V3, color: string, n = 9, sag = 0.5) {
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const y = a[1] + (b[1] - a[1]) * t - Math.sin(t * P) * sag;
    k.add(ball(0.09, 0), color, {
      pos: [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t],
      glow: true,
    });
  }
}

function lathe(profile: [number, number][], seg = 12, phiStart = 0, phiLen = P * 2) {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
    phiStart,
    phiLen,
  );
}

function canvasPanel(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, cw: number, ch: number) => void,
) {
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
  return {
    mesh,
    redraw: () => {
      draw(g, cv.width, cv.height);
      tex.needsUpdate = true;
    },
  };
}

/** A flat strip (path, stream, driveway) between two island-local points at height y. */
function strip(
  k: Kit,
  a: [number, number],
  b: [number, number],
  y: number,
  width: number,
  color: string,
  glow = false,
) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  k.add(box(len, 0.05, width), color, {
    pos: [(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2],
    rot: [0, -Math.atan2(b[1] - a[1], b[0] - a[0]), 0],
    ao: 0,
    glow,
  });
}

/** Animated falling-water sheet (Tome's waterfall). */
function waterfall(width: number, height: number) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv;
      void main(){
        float streak = sin(vUv.x * 40.0 + sin(vUv.x * 7.0) * 3.0) * 0.5 + 0.5;
        float flow = fract(vUv.y * 3.0 + uTime * 1.6 + streak * 0.4);
        vec3 col = mix(vec3(0.45, 0.72, 1.0), vec3(0.95, 0.98, 1.0), smoothstep(0.55, 0.95, flow) * (0.4 + 0.6 * streak));
        float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        gl_FragColor = vec4(col * 1.25, 0.85 * edge);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0), mat);
}

// ── Themes ───────────────────────────────────────────────────────────────
export const themes: Record<ThemeId, Theme> = {
  // Sportsline: a "stadium mesa" — burnt-orange clay strata, dusty infield, floodlights and a live scoreboard.
  stadium: {
    terrain: () => ({
      shape: { kind: "squircle", n: 3, sx: 1.15, sz: 0.96, rot: 0, wobble: 0.04 },
      tiers: [
        {
          scale: 1.0,
          y0: -1.6,
          y1: 0.45,
          side: "#b8573a",
          top: "#d39a68",
          off: [-0.7, 0.8],
          strata: ["#c4653f", "#a9472c", "#d27a4b"],
          band: 0.5,
        },
        {
          scale: 0.88,
          y0: -0.4,
          y1: 2.2,
          side: "#b4452a",
          top: "#d98e55",
          strata: ["#b4452a", "#cf6a3c", "#9e3622", "#dd8550"],
          band: 0.55,
          bevel: 0.22,
        },
      ],
      shelf: "#7a8f7a",
      shore: { kind: "rocks", color: "#a8482c", count: 9 },
      water: { tint: "#6fd8c4", strength: 0.25 },
    }),
    top: 2.2,
    trees: { kind: "round", leaves: ["#8a9a3a", "#6e8f34", "#9aa84a"] },
    treeCount: 6,
    treeScale: 0.8,
    clear: [[0, 0, 6.6]],
    labelY: 11,
    build(c) {
      const { kit: k, top: y } = c;
      const sx = 1.25;
      k.add(cyl(3.5, 3.5, 0.12, 28), "#4fae4a", { pos: [0, y, 0], scale: [sx, 1, 1], ao: 0 });
      for (let i = -2; i <= 2; i++)
        k.add(box(0.06, 0.03, 4.6), "#fbfbf4", { pos: [i * 1.4, y + 0.12, 0], ao: 0 });
      k.add(torus(1.0, 0.05, 3, 20), "#fbfbf4", {
        pos: [0, y + 0.14, 0],
        rot: [P / 2, 0, 0],
        ao: 0,
      });
      // dusty infield ring between pitch and stands
      k.add(torus(3.6, 0.22, 3, 32), "#e8b27c", {
        pos: [0, y + 0.02, 0],
        rot: [P / 2, 0, 0],
        scale: [sx, 1, 1],
        ao: 0,
      });
      const prof: [number, number][] = [
        [3.7, 0],
        [3.7, 0.45],
        [4.15, 0.45],
        [4.15, 0.95],
        [4.6, 0.95],
        [4.6, 1.45],
        [5.0, 1.45],
        [5.0, 2.0],
        [5.25, 2.0],
        [5.25, 0],
      ];
      const gap = 1.5;
      k.add(lathe(prof, 30, P / 4 + gap / 2, P * 2 - gap), "#efe7d6", {
        pos: [0, y, 0],
        scale: [sx, 1, 1],
        top: "#e2552c",
        ao: 0.25,
      });
      for (const [a, ht] of [
        [0.4, 6],
        [2.0, 6],
        [3.6, 6],
        [5.0, 6],
      ] as const) {
        const px = Math.cos(a) * 5.7 * sx,
          pz = Math.sin(a) * 5.7;
        k.add(cyl(0.12, 0.18, ht, 6), "#d9d4c7", { pos: [px, y, pz] });
        k.add(roundBox(1.1, 0.5, 0.3, 0.06), "#3a3a3a", {
          pos: [px, y + ht, pz],
          rot: [0, -a + P / 2, 0],
        });
        k.add(box(0.9, 0.32, 0.05), "#fff7c8", {
          pos: [px - Math.cos(a) * 0.17, y + ht + 0.09, pz - Math.sin(a) * 0.17],
          rot: [0, -a + P / 2, 0],
          glow: true,
        });
      }
      // floodlight haze over the pitch
      c.fx(
        createParticles({
          count: 22,
          origin: [c.world.x, y + 3.5, c.world.z],
          radius: 4.5,
          height: 2.5,
          color: "#fff4c8",
          size: 0.7,
          speed: 0.05,
          mode: "hover",
          intensity: 1.1,
        }),
      );
      // scoreboard
      const sa = -P * 0.75;
      const bx = Math.cos(sa) * 5.9 * sx,
        bz = Math.sin(sa) * 5.9;
      k.add(cyl(0.15, 0.2, 3.2, 6), "#3a3a3a", { pos: [bx - 0.9, y, bz + 0.9] });
      k.add(cyl(0.15, 0.2, 3.2, 6), "#3a3a3a", { pos: [bx + 0.9, y, bz - 0.9] });
      k.add(roundBox(3.4, 1.9, 0.4, 0.1), "#22262c", {
        pos: [bx, y + 2.6, bz],
        rot: [0, P / 4, 0],
      });
      let home = 101,
        away = 98;
      const board = canvasPanel(3.0, 1.5, (g, w, h) => {
        g.fillStyle = "#0b0f14";
        g.fillRect(0, 0, w, h);
        g.fillStyle = "#ff6a3d";
        g.font = "bold 22px sans-serif";
        g.textAlign = "center";
        g.fillText("LIVE · Q4 0:38", w / 2, 28);
        g.font = "bold 56px sans-serif";
        g.fillStyle = "#ffe9a8";
        g.fillText(`${away}`, w * 0.27, h - 30);
        g.fillText(`${home}`, w * 0.73, h - 30);
        g.fillStyle = "#7fd1ff";
        g.font = "bold 18px sans-serif";
        g.fillText("AWAY", w * 0.27, 56);
        g.fillText("HOME", w * 0.73, 56);
      });
      (board.mesh.material as THREE.MeshBasicMaterial).color.setScalar(1.6);
      board.mesh.position.set(bx + 0.16, y + 3.55, bz + 0.16);
      board.mesh.rotation.y = P / 4;
      c.anim.add(board.mesh);
      let next = 4;
      c.tick((t) => {
        if (t > next) {
          next = t + 3 + Math.random() * 4;
          if (Math.random() < 0.5) home += 2 + (Math.random() < 0.3 ? 1 : 0);
          else away += 2;
          board.redraw();
        }
      });
      flag(c, [-2.8 * sx, y + 2.0, 4.2], "#e2552c", 2);
      flag(c, [3.2 * sx, y + 2.0, -3.9], "#1f6feb", 2);
      // switchback ramp down the clay to the lower ledge
      for (let i = 0; i < 6; i++)
        k.add(box(1.2, y - 0.45 - i * 0.3, 0.8), "#e3ad7a", {
          pos: [-4.6 - i * 0.25, 0.45, 5.0 + i * 0.35],
          rot: [0, 0.5, 0],
          ao: 0.3,
        });
      // drifting clay dust
      c.fx(
        createParticles({
          count: 18,
          origin: [c.world.x, 0.8, c.world.z],
          radius: c.R * 1.1,
          height: 2.5,
          color: "#e8b48a",
          size: 1.4,
          speed: 0.04,
          mode: "hover",
          additive: false,
          intensity: 0.35,
        }),
      );
    },
  },

  // Dream Team: a golden stepped podium — amber terraces rising to the trophy, royal-purple banners, confetti.
  trophy: {
    terrain: () => ({
      shape: { kind: "squircle", n: 2.4, rot: P / 4, wobble: 0.03 },
      tiers: [
        { scale: 1.0, y0: -1.4, y1: 0.35, side: "#c99a4a", top: "#f6dc9a" },
        {
          scale: 0.84,
          y0: -0.2,
          y1: 1.2,
          side: "#b8741f",
          top: "#eab04a",
          strata: ["#a8661c", "#c88426"],
          band: 0.5,
          bevel: 0.18,
        },
        {
          scale: 0.62,
          y0: 0.8,
          y1: 2.2,
          side: "#b8741f",
          top: "#f2c255",
          strata: ["#9a5a14", "#bd7a20"],
          band: 0.5,
          bevel: 0.16,
        },
        {
          scale: 0.42,
          y0: 1.8,
          y1: 3.2,
          side: "#9a5a14",
          top: "#ffd36a",
          strata: ["#8a4c10", "#b06e1c"],
          band: 0.5,
          bevel: 0.14,
        },
      ],
      shelf: "#8aa07a",
      shore: { kind: "pebbles", color: "#f2d89a", color2: "#d8b46a", count: 12 },
      water: { tint: "#ffe08a", strength: 0.3, glow: 0.06 },
    }),
    top: 3.2,
    trees: { kind: "pine", leaves: ["#2f6b3a", "#3a7a44"] },
    treeCount: 7,
    treeScale: 0.7,
    clear: [
      [0, 0, 4.6],
      [-3.6, -3.6, 2.6],
      [3.6, 3.6, 1.8],
    ],
    labelY: 11,
    build(c) {
      const { kit: k, top: y } = c;
      k.add(roundBox(2.4, 1.0, 2.4, 0.15), "#2a1d5c", { pos: [0, y, 0], top: "#3c2a7a" });
      k.add(roundBox(1.8, 0.3, 1.8, 0.08), "#d9a21b", { pos: [0, y + 1.0, 0] });
      const cup = compound((kk) => {
        kk.add(
          lathe(
            [
              [0.0, 0],
              [0.7, 0],
              [0.7, 0.2],
              [0.22, 0.35],
              [0.16, 1.0],
              [0.3, 1.2],
              [0.95, 1.6],
              [1.05, 2.6],
              [0.95, 2.62],
              [0.0, 2.1],
            ],
            14,
          ),
          "#f2b632",
          { ao: 0.15 },
        );
        kk.add(torus(0.42, 0.08, 5, 12, P), "#f2b632", { pos: [-1.0, 2.1, 0], rot: [0, 0, P / 2] });
        kk.add(torus(0.42, 0.08, 5, 12, P), "#f2b632", { pos: [1.0, 2.1, 0], rot: [0, 0, -P / 2] });
        kk.add(ball(0.25, 0), "#ffe7a0", { pos: [0, 2.65, 0], glow: true });
      });
      cup.position.set(0, y + 1.3, 0);
      c.anim.add(cup);
      c.tick((t) => {
        cup.rotation.y = t * 0.5;
      });
      c.fx(
        createParticles({
          count: 26,
          origin: [c.world.x, y + 2.3, c.world.z],
          radius: 1.6,
          height: 2.2,
          color: "#fff2b0",
          size: 0.35,
          speed: 0.4,
          mode: "hover",
          intensity: 2.2,
        }),
      );
      // confetti drifting down over the terraces
      c.fx(
        createParticles({
          count: 46,
          origin: [c.world.x, y, c.world.z],
          radius: 5.5,
          height: 6,
          color: "#b06bff",
          color2: "#ffd34d",
          size: 0.2,
          speed: 0.07,
          mode: "fall",
          intensity: 1.6,
        }),
      );
      // draft board on the second terrace
      const ty = 1.2;
      const bx = -3.6,
        bz = -3.6;
      k.add(roundBox(4.6, 2.9, 0.35, 0.1), "#2a1d5c", {
        pos: [bx, ty + 0.5, bz],
        rot: [0, P / 4, 0],
      });
      k.add(box(0.2, 0.6, 0.2), "#2a1d5c", { pos: [bx - 1.4, ty, bz + 1.4] });
      k.add(box(0.2, 0.6, 0.2), "#2a1d5c", { pos: [bx + 1.4, ty, bz - 1.4] });
      const team = ["#e85d3a", "#3a8be8", "#f2b632", "#46c07a", "#b56be8"];
      for (let r = 0; r < 4; r++)
        for (let col = 0; col < 5; col++) {
          const lx = (col - 2) * 0.82,
            ly = ty + 0.75 + r * 0.6;
          const cs = Math.cos(P / 4),
            sn = Math.sin(P / 4);
          const filled = c.rng() < 0.8;
          k.add(box(0.7, 0.45, 0.06), filled ? team[(r + col) % 5]! : "#3c2a7a", {
            pos: [bx + lx * cs + 0.22 * sn, ly, bz - lx * sn + 0.22 * cs],
            rot: [0, P / 4, 0],
            ao: 0,
          });
        }
      // winners' podium on the front terrace
      const px = 3.6,
        pz = 3.6;
      const steps: [number, number, string][] = [
        [0, 1.1, "#f2b632"],
        [-1, 0.75, "#cfd6e0"],
        [1, 0.5, "#cd7f45"],
      ];
      for (const [o, h, col] of steps)
        k.add(roundBox(0.95, h, 0.95, 0.08), "#f5f1e6", {
          pos: [px + o * 0.7, ty, pz - o * 0.7],
          top: col,
        });
      // royal-purple banners at the corners of the third tier
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * P * 2;
        flag(
          c,
          [Math.cos(a) * 3.7, 2.2, Math.sin(a) * 3.7],
          i % 2 ? "#6a3fd0" : "#8b5cf6",
          2.4,
          "#f2c255",
        );
      }
    },
  },

  // npball: terraced rice-paddy hills in spring greens, a stone path up to the torii, mist and petals.
  "ballpark-jp": {
    terrain: () => ({
      shape: { kind: "blob", wobble: 0.12 },
      tiers: [
        { scale: 1.0, y0: -1.4, y1: 0.35, side: "#d9c49a", top: "#f3e4bd" },
        { scale: 0.9, y0: -0.2, y1: 0.95, side: "#6b4a32", top: "#a6e06e", bevel: 0.2 },
        {
          scale: 0.54,
          y0: 0.5,
          y1: 1.75,
          side: "#6b4a32",
          top: "#93db64",
          off: [-1.5, -1.5],
          strata: ["#6b4a32", "#7c5a3c"],
          band: 0.4,
          bevel: 0.12,
        },
        {
          scale: 0.4,
          y0: 1.3,
          y1: 2.55,
          side: "#6b4a32",
          top: "#86d058",
          off: [-1.9, -1.9],
          strata: ["#6b4a32", "#7c5a3c"],
          band: 0.4,
          bevel: 0.12,
        },
        {
          scale: 0.28,
          y0: 2.1,
          y1: 3.35,
          side: "#6b4a32",
          top: "#7cc54f",
          off: [-2.2, -2.2],
          strata: ["#6b4a32", "#7c5a3c"],
          band: 0.4,
          bevel: 0.12,
        },
      ],
      shelf: "#6fa58e",
      shore: { kind: "pebbles", color: "#c9c3b6", color2: "#a9a397", count: 14 },
      water: { tint: "#8ff2d6", strength: 0.35 },
    }),
    top: 0.95,
    trees: { kind: "blossom", leaves: ["#f9a8c8", "#ffc4dc", "#f48fb8"], trunk: "#5a3a34" },
    treeCount: 10,
    clear: [
      [2.4, 2.4, 3.1],
      [-2.2, -2.2, 1.7],
      [-0.6, -0.6, 0.9],
      [0.2, 4.9, 1.4],
      [1.0, -2.6, 0.9],
    ],
    labelY: 10,
    build(c) {
      const { kit: k, top: y } = c;
      // ballfield on the lowest paddy
      const fx = 2.4,
        fz = 2.4;
      k.add(cyl(2.9, 2.9, 0.08, 6), "#7fd06a", { pos: [fx, y, fz], ao: 0 });
      k.add(box(2.8, 0.1, 2.8), "#d39159", { pos: [fx, y + 0.02, fz], rot: [0, P / 4, 0], ao: 0 });
      k.add(box(1.9, 0.12, 1.9), "#7fd06a", { pos: [fx, y + 0.03, fz], rot: [0, P / 4, 0], ao: 0 });
      k.add(cyl(0.35, 0.45, 0.18, 8), "#d39159", { pos: [fx, y + 0.05, fz], ao: 0 });
      for (const [bx, bz] of [
        [fx + 1.95, fz],
        [fx, fz - 1.95],
        [fx - 1.95, fz],
        [fx, fz + 1.95],
      ] as const) {
        k.add(box(0.28, 0.12, 0.28), "#ffffff", {
          pos: [bx, y + 0.08, bz],
          rot: [0, P / 4, 0],
          ao: 0,
        });
      }
      // paddy water sheen + rice tufts on the terraces
      for (let i = 0; i < 36; i++) {
        const a = c.rng() * P * 2,
          r = 0.5 + c.rng() * 3.2;
        const x = -1.6 + Math.cos(a) * r,
          z = -1.6 + Math.sin(a) * r;
        const hh = c.h(x, z);
        if (hh < 1.7 || !c.terrain.flat(x, z, 0.3)) continue;
        k.add(cone(0.12, 0.45, 4), "#b9ec7a", { pos: [x, hh, z], sway: 0.05, ao: 0.2 });
      }
      // stone path from the field up the terraces to the torii
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const x = 1.0 + (-2.2 - 1.0) * t,
          z = 1.0 + (-2.2 - 1.0) * t;
        k.add(box(0.75, 0.14, 0.5), "#c9c3b6", {
          pos: [x, c.h(x, z), z],
          rot: [0, P / 4, 0],
          ao: 0.2,
        });
      }
      // torii crowning the hill
      const tg = compound((kk) => {
        for (const o of [-1.0, 1.0]) kk.add(cyl(0.16, 0.2, 3.0, 8), "#e0362c", { pos: [o, 0, 0] });
        kk.add(box(2.7, 0.22, 0.32), "#e0362c", { pos: [0, 2.3, 0] });
        kk.add(roundBox(3.5, 0.3, 0.5, 0.08), "#2a2522", { pos: [0, 2.95, 0] });
        kk.add(box(0.18, 0.7, 0.2), "#e0362c", { pos: [0, 2.35, 0] });
      });
      tg.position.set(-2.2, 3.35, -2.2);
      tg.rotation.y = P / 4;
      c.anim.add(tg);
      // lanterns on a string along the front shore
      const a: V3 = [-1.0, y + 2.2, 4.6],
        b: V3 = [1.4, y + 2.2, 5.3];
      k.add(cyl(0.05, 0.06, 2.2, 5), "#5a3a34", { pos: [a[0], y, a[2]] });
      k.add(cyl(0.05, 0.06, 2.2, 5), "#5a3a34", { pos: [b[0], y, b[2]] });
      for (let i = 1; i < 5; i++) {
        const t = i / 5;
        k.add(cyl(0.2, 0.2, 0.42, 8), "#ffb04a", {
          pos: [
            a[0] + (b[0] - a[0]) * t,
            y + 1.55 - Math.sin(t * P) * 0.3,
            a[2] + (b[2] - a[2]) * t,
          ],
          glow: true,
          sway: 0.04,
        });
      }
      // stone lantern on the second paddy
      const lx = 1.0,
        lz = -2.6,
        ly = c.h(lx, lz);
      k.add(cyl(0.3, 0.4, 0.3, 6), "#b7b2a6", { pos: [lx, ly, lz] });
      k.add(cyl(0.12, 0.14, 0.9, 6), "#b7b2a6", { pos: [lx, ly + 0.3, lz] });
      k.add(box(0.5, 0.4, 0.5), "#ffd27a", { pos: [lx, ly + 1.2, lz], glow: true });
      k.add(cone(0.6, 0.4, 6), "#9c978c", { pos: [lx, ly + 1.6, lz] });
      c.fx(
        createParticles({
          count: 60,
          origin: [c.world.x, y, c.world.z],
          radius: c.R * 0.9,
          height: 6,
          color: "#ffc0d8",
          color2: "#ff8fb5",
          size: 0.22,
          speed: 0.06,
          mode: "fall",
          additive: false,
        }),
      );
      // morning mist clinging to the terraces
      c.fx(
        createParticles({
          count: 14,
          origin: [c.world.x - 1.6, 1.2, c.world.z - 1.6],
          radius: 4.2,
          height: 1.6,
          color: "#f4fbff",
          size: 3.4,
          speed: 0.04,
          mode: "hover",
          additive: false,
          intensity: 0.4,
        }),
      );
    },
  },

  // Budgy: a friendly mint island with hedged plots like a ledger grid, copper-coin rocks and a turquoise lagoon.
  "coin-jars": {
    terrain: () => ({
      shape: { kind: "blob", wobble: 0.07 },
      tiers: [
        { scale: 1.0, y0: -1.4, y1: 0.35, side: "#e3d1a8", top: "#fff1cf", bevel: 0.45 },
        { scale: 0.82, y0: -0.1, y1: 0.9, side: "#4f9e80", top: "#8fe0b8", bevel: 0.35 },
      ],
      shelf: "#8fe8d8",
      shore: { kind: "coins", color: "#c87a3f", color2: "#e8a25a", count: 12 },
      water: { tint: "#3ff0e0", strength: 0.85, glow: 0.1 },
    }),
    top: 0.9,
    trees: { kind: "round", leaves: ["#4fbf86", "#3daa78", "#74d29d"] },
    treeCount: 5,
    clear: [
      [0, 0, 4.4],
      [4.45, -1.6, 1.5],
      [1.6, -4.45, 1.5],
    ],
    labelY: 8,
    build(c) {
      const { kit: k, top: y } = c;
      // ledger grid: 3×3 tidy plots inside a hedge border
      const plots = ["#7fd7a8", "#a6ebc6", "#6cc99a", "#b9f0d2"];
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          k.add(roundBox(2.1, 0.14, 2.1, 0.05), plots[(i + j + 4) % plots.length]!, {
            pos: [i * 2.3, y, j * 2.3],
            ao: 0.1,
          });
        }
      for (const s of [-1, 1]) {
        k.add(roundBox(7.3, 0.4, 0.28, 0.1), "#2f8f63", { pos: [0, y, s * 3.55], ao: 0.4 });
        k.add(roundBox(0.28, 0.4, 7.3, 0.1), "#2f8f63", { pos: [s * 3.55, y, 0], ao: 0.4 });
        k.add(roundBox(6.8, 0.22, 0.14, 0.05), "#3fa877", { pos: [0, y, s * 1.15], ao: 0.3 });
        k.add(roundBox(0.14, 0.22, 6.8, 0.05), "#3fa877", { pos: [s * 1.15, y, 0], ao: 0.3 });
      }
      const lids = ["#7aa2f7", "#f2c94c", "#b58cf0"];
      const fills = [0.65, 0.92, 0.55];
      const glass = new THREE.Group();
      const glassMat = new THREE.MeshPhongMaterial({
        color: "#d8fff1",
        transparent: true,
        opacity: 0.35,
        shininess: 80,
        depthWrite: false,
      });
      lids.forEach((lid, i) => {
        const x = -2.3 + i * 2.3,
          z = -2.3;
        const hgt = 2.2;
        const nCoins = Math.round((fills[i]! * hgt) / 0.11);
        for (let j = 0; j < nCoins; j++)
          k.add(cyl(0.62, 0.62, 0.1, 12), j % 2 ? "#f6c443" : "#e9ae2c", {
            pos: [x, y + 0.14 + j * 0.11, z],
            ao: 0.05,
          });
        k.add(cyl(0.72, 0.72, 0.25, 14), lid, { pos: [x, y + 0.14 + hgt, z] });
        const jar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.72, 0.72, hgt, 16, 1, true).translate(0, hgt / 2, 0),
          glassMat,
        );
        jar.position.set(x, y + 0.14, z);
        glass.add(jar);
      });
      c.anim.add(glass);
      // coin pile + spinning giant coin
      for (let i = 0; i < 12; i++)
        k.add(cyl(0.3, 0.3, 0.08, 10), "#f6c443", {
          pos: [
            2.3 + (c.rng() - 0.5) * 1.2,
            y + 0.14 + Math.floor(i / 4) * 0.08,
            2.3 + (c.rng() - 0.5) * 1.2,
          ],
          rot: [0, 0, (c.rng() - 0.5) * 0.3],
        });
      k.add(roundBox(1.0, 0.8, 1.0, 0.1), "#2fae84", { pos: [0, y + 0.14, 0] });
      const coin = compound((kk) => {
        kk.add(cyl(1.0, 1.0, 0.22, 20), "#f6c443", {
          rot: [P / 2, 0, 0],
          pos: [0, 0, -0.11],
          ao: 0,
        });
        kk.add(cyl(0.7, 0.7, 0.26, 20), "#2fae84", {
          rot: [P / 2, 0, 0],
          pos: [0, 0, -0.13],
          ao: 0,
        });
        kk.add(box(0.18, 0.8, 0.3), "#f6c443", { pos: [0, -0.4, -0.15], ao: 0 });
      });
      coin.position.set(0, y + 2.2, 0);
      c.anim.add(coin);
      const hop = part(cyl(0.3, 0.3, 0.08, 10), "#f6c443", { ao: 0 });
      c.anim.add(hop);
      c.tick((t) => {
        coin.rotation.y = t * 1.2;
        coin.position.y = y + 2.2 + Math.sin(t * 2) * 0.12;
        const u = (t * 0.35) % 1;
        hop.position.set(
          2.3 + (0.0 - 2.3) * u,
          y + 0.5 + Math.sin(u * P) * 3.2 + u * 1.6,
          2.3 + (-2.3 - 2.3) * u,
        );
        hop.rotation.x = u * 12;
        hop.visible = u < 0.95;
      });
      cottage(k, [4.45, y, -1.6], "#fbf6ea", "#2fae84", -P / 4, 0.72, "#ffc46b");
      cottage(k, [1.6, y, -4.45], "#fbf6ea", "#5fd0a6", -P / 4, 0.68, "#ffc46b");
      // little coin glints over the lagoon
      c.fx(
        createParticles({
          count: 20,
          origin: [c.world.x, 0.6, c.world.z],
          radius: c.R * 1.25,
          height: 1.2,
          color: "#ffe28a",
          size: 0.25,
          speed: 0.15,
          mode: "hover",
          intensity: 2.0,
        }),
      );
    },
  },

  // dinnertable: a long farmhouse island — orchard, vegetable rows and wheat in harvest tones, a dock, string lights.
  feast: {
    terrain: () => ({
      shape: { kind: "squircle", n: 2.2, sx: 1.3, sz: 0.82, rot: 0.35, wobble: 0.05 },
      tiers: [
        { scale: 1.0, y0: -1.4, y1: 0.45, side: "#8a5a38", top: "#c9a06a", bevel: 0.35 },
        { scale: 0.86, y0: 0.0, y1: 1.0, side: "#7a4a2c", top: "#a7bf78", bevel: 0.28 },
      ],
      shelf: "#7f9a78",
      shore: { kind: "rocks", color: "#9a7a5a", count: 7 },
      water: { tint: "#7fd6b4", strength: 0.2 },
    }),
    top: 1.0,
    trees: { kind: "round", leaves: ["#7aa84a", "#d98a3a", "#c9a23a"] },
    treeCount: 3,
    clear: [
      [0, 0, 3.2],
      [4.3, 1.55, 2.6],
      [-4.3, -1.55, 2.4],
      [-4.0, 1.0, 1.6],
      [0.6, 2.4, 1.6],
    ],
    labelY: 8.5,
    build(c) {
      const { kit: k, top: y } = c;
      const A = 0.35,
        ca = Math.cos(A),
        sa = Math.sin(A);
      // island-local frame along the long axis: u = along, v = across
      const W = (u: number, v: number): [number, number] => [u * ca - v * sa, u * sa + v * ca];
      const rot: V3 = [0, -A, 0];
      // the feast table, aligned with the island
      for (const [lu, lv] of [
        [-2.2, -0.6],
        [2.2, -0.6],
        [-2.2, 0.6],
        [2.2, 0.6],
      ] as const) {
        const [x, z] = W(lu, lv);
        k.add(box(0.15, 0.9, 0.15), "#8a5530", { pos: [x, y, z] });
      }
      k.add(roundBox(5.0, 0.18, 1.7, 0.06), "#a8693e", { pos: [0, y + 0.9, 0], rot });
      k.add(box(5.1, 0.04, 1.85), "#fff4e0", { pos: [0, y + 1.08, 0], rot, ao: 0 });
      k.add(box(5.12, 0.045, 0.5), "#d9583b", { pos: [0, y + 1.09, 0], rot, ao: 0 });
      for (const lv of [-1.35, 1.35]) {
        const [x, z] = W(0, lv);
        k.add(roundBox(4.6, 0.5, 0.45, 0.06), "#8a5530", { pos: [x, y, z], rot });
      }
      for (let i = 0; i < 5; i++)
        for (const lv of [-0.55, 0.55]) {
          const [x, z] = W(-2 + i, lv);
          k.add(cyl(0.26, 0.2, 0.05, 12), "#ffffff", { pos: [x, y + 1.12, z], ao: 0 });
        }
      const dishes: [number, string, number][] = [
        [-1.5, "#c0582f", 0.35],
        [-0.5, "#f2c060", 0.4],
        [0.5, "#7a3f22", 0.45],
        [1.5, "#e0473b", 0.3],
      ];
      for (const [lu, col, r] of dishes) {
        const [x, z] = W(lu, 0);
        k.add(cyl(r + 0.1, r, 0.12, 12), "#f6ecd8", { pos: [x, y + 1.12, z], ao: 0 });
        k.add(ball(r, 1), col, { pos: [x, y + 1.25, z], scale: [1, 0.6, 1] as V3, ao: 0 });
      }
      for (const lu of [-2.3, 2.3]) {
        const [x, z] = W(lu, 0);
        k.add(cyl(0.06, 0.08, 0.5, 6), "#fff4e0", { pos: [x, y + 1.12, z] });
        k.add(cone(0.07, 0.2, 5), "#ffc35c", { pos: [x, y + 1.62, z], glow: true });
      }
      const [ax, az] = W(-2.9, 0),
        [bx, bz] = W(2.9, 0);
      k.add(cyl(0.06, 0.08, 2.6, 5), "#6b4630", { pos: [ax, y, az] });
      k.add(cyl(0.06, 0.08, 2.6, 5), "#6b4630", { pos: [bx, y, bz] });
      stringLights(k, [ax, y + 2.6, az], [bx, y + 2.6, bz], "#ffe39a", 12, 0.6);
      // farmhouse at the west end
      const [hx, hz] = W(-4.6, -1.3);
      const ph = cottage(k, [hx, y, hz], "#f6dcb4", "#c8642f", -A + P / 2, 0.95);
      smoke(c, ph.chimney);
      // vegetable rows: terracotta soil with sage, pumpkin and beet tops
      const veg = ["#8fae7a", "#f08a2a", "#b8434a"];
      for (let r = 0; r < 3; r++) {
        const [vx, vz] = W(-4.2, 1.0 + r * 0.7);
        k.add(roundBox(2.6, 0.16, 0.45, 0.05), "#b8643a", { pos: [vx, y, vz], rot, ao: 0.2 });
        for (let j = 0; j < 5; j++) {
          const [px, pz] = W(-5.2 + j * 0.5, 1.0 + r * 0.7);
          k.add(ball(0.18, 0), veg[r]!, { pos: [px, y + 0.25, pz], sway: 0.03, ao: 0.15 });
        }
      }
      // wheat field across the middle
      const [wx2, wz2] = W(0.6, 2.4);
      k.add(roundBox(3.6, 0.12, 1.3, 0.05), "#c9a23a", { pos: [wx2, y, wz2], rot, ao: 0.1 });
      for (let i = 0; i < 22; i++) {
        const [tx, tz] = W(-1.0 + (i % 11) * 0.32, 2.0 + Math.floor(i / 11) * 0.7);
        k.add(cone(0.14, 0.7, 4), "#f0cf6a", { pos: [tx, y + 0.1, tz], sway: 0.06, ao: 0.2 });
      }
      // orchard at the east end: two rows of fruit trees
      for (let r = 0; r < 2; r++)
        for (let j = 0; j < 3; j++) {
          const [ox, oz] = W(3.3 + j * 1.15, -0.9 + r * 1.9);
          k.add(cyl(0.12, 0.18, 0.9, 6), "#7a4f30", { pos: [ox, y, oz] });
          k.add(ball(0.7, 1), "#6f9e3a", { pos: [ox, y + 1.35, oz], sway: 0.08 });
          for (let f = 0; f < 4; f++) {
            const fa = f * 1.7 + r + j;
            k.add(ball(0.11, 0), f % 2 ? "#e8452f" : "#f29a2e", {
              pos: [ox + Math.cos(fa) * 0.55, y + 1.2 + (f % 2) * 0.35, oz + Math.sin(fa) * 0.55],
              ao: 0,
            });
          }
        }
      // little dock off the front-left shore
      const da = P * 0.72;
      const er = c.terrain.edge(da);
      for (let i = 0; i < 6; i++) {
        const r = er - 1.2 + i * 0.55;
        k.add(box(0.5, 0.1, 1.3), "#a87a4e", {
          pos: [Math.cos(da) * r, 0.5, Math.sin(da) * r],
          rot: [0, -da, 0],
          ao: 0.1,
        });
        if (i % 2)
          for (const s of [-1, 1])
            k.add(cyl(0.07, 0.07, 1.6, 5), "#6b4630", {
              pos: [
                Math.cos(da) * r - Math.sin(da) * s * 0.6,
                -1.0,
                Math.sin(da) * r + Math.cos(da) * s * 0.6,
              ],
            });
      }
      // falling orchard leaves
      c.fx(
        createParticles({
          count: 16,
          origin: [c.world.x + W(4.4, 0)[0], y + 0.5, c.world.z + W(4.4, 0)[1]],
          radius: 2.2,
          height: 2.6,
          color: "#f29a2e",
          color2: "#d9583b",
          size: 0.2,
          speed: 0.07,
          mode: "fall",
          additive: false,
        }),
      );
    },
  },

  // Tome: a tall craggy slate-blue cliff island — scriptorium on the crag, parchment paths, a waterfall, drifting pages.
  library: {
    terrain: () => ({
      shape: { kind: "jagged", wobble: 0.14, spikes: 0.1 },
      tiers: [
        {
          scale: 1.0,
          y0: -1.6,
          y1: 2.6,
          side: "#4a5c8c",
          top: "#5c9a86",
          strata: ["#3d4d7a", "#4a5c8c", "#33416a", "#56699c"],
          band: 0.6,
          bevel: 0.2,
        },
        {
          scale: 0.5,
          y0: 2.0,
          y1: 5.4,
          side: "#2f3a66",
          top: "#6aa592",
          off: [-1.9, -1.7],
          strata: ["#2f3a66", "#3a4878", "#28325a"],
          band: 0.6,
          bevel: 0.18,
        },
      ],
      shelf: "#4f6aa0",
      shore: { kind: "rocks", color: "#3a4570", count: 11 },
      water: { tint: "#2a4fb0", strength: 0.55 },
    }),
    top: 2.6,
    trees: { kind: "pine", leaves: ["#2f6f5f", "#3f7f6a", "#2a5f58"] },
    treeCount: 8,
    treeScale: 0.85,
    clear: [
      [-1.9, -1.7, 2.0],
      [1.6, 1.4, 2.4],
      [3.0, -0.5, 1.1],
      [4.6, -0.8, 1.2],
      [0.3, 0.2, 1.0],
      [-0.4, 3.6, 0.9],
      [-3.4, 2.4, 0.9],
    ],
    labelY: 14,
    build(c) {
      const { kit: k, top: y } = c;
      // scriptorium tower on the crag
      const tx = -1.9,
        tz = -1.7,
        ty = 5.4;
      k.add(cyl(1.4, 1.6, 4.0, 10), "#e6dcc4", { pos: [tx, ty, tz], ao: 0.3 });
      k.add(cyl(1.65, 1.65, 0.3, 10), "#cfc2a4", { pos: [tx, ty + 4.0, tz] });
      k.add(cone(1.8, 2.3, 10), "#3d7a4f", { pos: [tx, ty + 4.3, tz] });
      k.add(ball(0.18, 0), "#f2c94c", { pos: [tx, ty + 6.7, tz], glow: true });
      for (let i = 0; i < 3; i++) {
        const a = P / 4 + (i - 1) * 0.7;
        k.add(roundBox(0.45, 0.8, 0.1, 0.04), "#ffd27a", {
          pos: [tx + Math.cos(a) * 1.48, ty + 1.1 + (i % 2) * 1.5, tz + Math.sin(a) * 1.48],
          rot: [0, -a + P / 2, 0],
          glow: true,
        });
      }
      // stair up the crag + parchment path to the book
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const x = 0.9 + (-0.4 - 0.9) * t,
          z = 0.9 + (-0.2 - 0.9) * t;
        const top = y + (ty - y) * t + 0.15;
        k.add(box(0.9, top - y + 0.1, 0.6), "#f1e2bd", {
          pos: [x, y - 0.1, z],
          rot: [0, P / 4, 0],
          ao: 0.35,
        });
      }
      strip(k, [0.9, 0.9], [2.6, 3.4], y + 0.03, 0.7, "#f1e2bd");
      strip(k, [1.2, 1.2], [-0.4, 3.6], y + 0.03, 0.55, "#f1e2bd");
      // open book on the plateau
      const bx = 1.6,
        bz = 1.4;
      k.add(roundBox(3.6, 0.25, 2.6, 0.08), "#3d7a4f", { pos: [bx, y, bz], rot: [0, P / 4, 0] });
      for (const s of [-1, 1]) {
        const cs = Math.cos(P / 4),
          sn = Math.sin(P / 4);
        const lx = s * 0.85;
        k.add(box(1.6, 0.22, 2.3), "#fff8e6", {
          pos: [bx + lx * cs, y + 0.25, bz - lx * sn],
          rot: [0, P / 4, s * -0.12],
          ao: 0,
        });
      }
      const cols = ["#d9583b", "#3a8be8", "#f2c94c", "#8a5cc2", "#2fae84", "#e85d9a"];
      for (const [sx, sz, n] of [
        [-0.4, 3.6, 4],
        [-3.4, 2.4, 5],
      ] as const) {
        for (let i = 0; i < n; i++)
          k.add(roundBox(1.0, 0.24, 0.7, 0.04), cols[(i + n) % cols.length]!, {
            pos: [sx, y + i * 0.25, sz],
            rot: [0, c.rng() * 0.6, 0],
            ao: 0.15,
          });
      }
      // stream across the plateau to a waterfall off the east cliff
      const fa = -0.17;
      const er = c.terrain.edge(fa) * 0.995;
      const ex = Math.cos(fa) * er,
        ez = Math.sin(fa) * er;
      strip(k, [1.4, -0.25], [ex, ez], y + 0.04, 0.8, "#7fc4ff", true);
      const fall = waterfall(1.1, y + 0.2);
      fall.position.set(ex + Math.cos(fa) * 0.12, -0.2, ez + Math.sin(fa) * 0.12);
      fall.rotation.y = P / 2 - fa;
      fall.renderOrder = 4;
      c.anim.add(fall);
      c.fx(
        createParticles({
          count: 14,
          origin: [c.world.x + ex + Math.cos(fa) * 0.6, 0.1, c.world.z + ez + Math.sin(fa) * 0.6],
          radius: 0.7,
          height: 1.6,
          color: "#ffffff",
          size: 1.2,
          speed: 0.25,
          mode: "rise",
          additive: false,
          intensity: 0.7,
        }),
      );
      // orbiting trading cards over the book
      const cards = new THREE.Group();
      cards.position.set(bx, y + 2.3, bz);
      const rarity = ["#f2c94c", "#7aa2f7", "#e85d9a", "#46c07a", "#b56be8"];
      rarity.forEach((col) => {
        cards.add(
          compound((kk) => {
            kk.add(box(0.75, 1.05, 0.05), "#fff8e6", { ao: 0 });
            kk.add(box(0.6, 0.55, 0.06), col, { pos: [0, 0.38, 0], ao: 0 });
          }),
        );
      });
      c.anim.add(cards);
      c.tick((t) => {
        cards.children.forEach((card, i) => {
          const a = t * 0.5 + (i / 5) * P * 2;
          card.position.set(Math.cos(a) * 1.8, Math.sin(t * 1.3 + i) * 0.25, Math.sin(a) * 1.8);
          card.rotation.y = -a + t * 0.8;
        });
      });
      // loose pages drifting around the crag
      c.fx(
        createParticles({
          count: 26,
          origin: [c.world.x - 1.0, 3.0, c.world.z - 1.0],
          radius: 5.0,
          height: 7,
          color: "#fff6dc",
          color2: "#f1e2bd",
          size: 0.32,
          speed: 0.05,
          mode: "hover",
          additive: false,
        }),
      );
    },
  },

  // Bookworm: dark violet isle with a neon ring portal swallowing a spiral of books. (The bar — base kept as-is.)
  wormhole: {
    terrain: () => ({
      shape: { kind: "blob", wobble: 0.14 },
      tiers: [
        { scale: 1.0, y0: -1.4, y1: 0.5, side: "#6b5a8f", top: "#6b5a8f", bevel: 0.38 },
        { scale: 0.86, y0: 0.1, y1: 1.3, side: "#2d2050", top: "#3b2a6b", bevel: 0.32 },
      ],
      shelf: mixHex("#4b3d6e", "#2f8f9a", 0.6),
      shore: { kind: "rocks", color: "#2a1f45", count: 6 },
      water: { tint: "#a14df0", strength: 0.5, glow: 0.3 },
    }),
    top: 1.3,
    trees: { kind: "crystal", leaves: ["#ff4fd8", "#7a5cff", "#4fe3ff"] },
    treeCount: 8,
    bushes: { count: 5, color: "#4b3a7a" },
    clear: [[0, 0, 3.7]],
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
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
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
      for (const s of [-1, 1])
        k.add(roundBox(0.6, 1.2, 0.6, 0.1), "#2a1f45", {
          pos: [s * 1.6 * Math.cos(P / 4), y, -s * 1.6 * Math.sin(P / 4)],
          top: "#7a5cff",
        });
      const bookCols = ["#ff4fd8", "#4fe3ff", "#ffc14d", "#7a5cff", "#ff7a59", "#46e0a0"];
      const books = new THREE.Group();
      for (let i = 0; i < 12; i++)
        books.add(
          part(roundBox(0.6, 0.8, 0.16, 0.04), bookCols[i % bookCols.length]!, {
            glow: i % 3 === 0,
          }),
        );
      books.position.copy(portal.position);
      c.anim.add(books);
      c.tick((t) => {
        rings.forEach((r, i) => {
          r.rotation.z = t * (0.3 + i * 0.15) * (i % 2 ? -1 : 1);
          r.rotation.x = Math.sin(t * 0.5 + i) * 0.25;
        });
        books.children.forEach((b, i) => {
          const u = (t * 0.08 + i / 12) % 1;
          const rad = 5.5 * (1 - u) + 0.2;
          const a = u * P * 4 + i;
          b.position.set(Math.cos(a) * rad, Math.sin(a * 0.7) * (1 - u) * 1.5, Math.sin(a) * rad);
          b.rotation.set(t + i, t * 1.3 + i, 0);
          b.scale.setScalar(1 - u * 0.8);
        });
      });
      c.fx(
        createParticles({
          count: 50,
          origin: [c.world.x, y, c.world.z],
          radius: c.R,
          height: 7,
          color: "#4fe3ff",
          color2: "#ff4fd8",
          size: 0.25,
          speed: 0.1,
          mode: "hover",
          intensity: 2,
        }),
      );
    },
  },

  // CrimeWeb: a jagged black basalt rock — sea stacks, red warning lights, red tape, wet sheen and fog.
  crime: {
    terrain: () => ({
      shape: { kind: "jagged", wobble: 0.2, spikes: 0.16 },
      tiers: [
        {
          scale: 1.0,
          y0: -1.4,
          y1: 0.5,
          side: "#17171b",
          top: "#2a282c",
          strata: ["#141418", "#1d1d22"],
          band: 0.5,
          bevel: 0.2,
        },
        {
          scale: 0.82,
          y0: -0.2,
          y1: 1.6,
          side: "#1a1a1f",
          top: "#363a38",
          strata: ["#1a1a1f", "#24242b", "#121216", "#2a2a31"],
          band: 0.45,
          bevel: 0.16,
        },
      ],
      shelf: "#1b2a30",
      shore: { kind: "basalt", color: "#1f1f25", color2: "#3a3a44", count: 9 },
      water: { tint: "#0e1d24", strength: 0.9 },
    }),
    top: 1.6,
    trees: { kind: "dead", leaves: ["#3b4a3e"], trunk: "#2a2522" },
    treeCount: 5,
    clear: [
      [-1.2, -1.6, 1.7],
      [2.0, 0.6, 1.9],
      [-0.9, 2.9, 2.3],
      [3.4, -1.8, 0.7],
    ],
    labelY: 11,
    build(c) {
      const { kit: k, top: y } = c;
      const tx = -1.2,
        tz = -1.6,
        H = 7.5;
      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        const g = new THREE.CylinderGeometry(0.06, 0.09, H, 4).translate(0, H / 2, 0);
        const lean = 0.09;
        k.add(g, "#c9cfd6", {
          pos: [tx + sx * 0.75, y, tz + sz * 0.75],
          rot: [-sz * lean, 0, sx * lean],
          ao: 0.1,
        });
      }
      for (let i = 1; i < 7; i++) {
        const hh = (i / 7) * H,
          w = 1.5 * (1 - (i / 7) * 0.85);
        k.add(box(w, 0.06, 0.06), "#e0262b", { pos: [tx, y + hh, tz - w / 2], ao: 0 });
        k.add(box(w, 0.06, 0.06), "#e0262b", { pos: [tx, y + hh, tz + w / 2], ao: 0 });
        k.add(box(0.06, 0.06, w), "#c9cfd6", { pos: [tx - w / 2, y + hh, tz], ao: 0 });
        k.add(box(0.06, 0.06, w), "#c9cfd6", { pos: [tx + w / 2, y + hh, tz], ao: 0 });
      }
      k.add(cyl(0.03, 0.04, 1.5, 4), "#c9cfd6", { pos: [tx, y + H, tz] });
      // blinking red warning lights: tower top, tower mid, and the sea stacks
      const lights: THREE.Mesh[] = [];
      const warn = (x: number, yy: number, z: number, r = 0.2) => {
        const m = part(ball(r, 1), "#ff2a22", { glow: true });
        m.position.set(x, yy, z);
        c.anim.add(m);
        lights.push(m);
      };
      warn(tx, y + H + 1.5, tz);
      warn(tx + 0.5, y + H * 0.55, tz + 0.5, 0.14);
      // jagged sea stacks standing off the island
      for (let i = 0; i < 4; i++) {
        const a = -0.4 + i * 1.6 + c.rng() * 0.4;
        const r = c.terrain.edge(a) * (1.2 + c.rng() * 0.2);
        const sx = Math.cos(a) * r,
          sz = Math.sin(a) * r;
        let hh = -1.2,
          rad = 0.9 + c.rng() * 0.4;
        const tiers = 2 + Math.floor(c.rng() * 2);
        for (let j = 0; j < tiers; j++) {
          const seg = 1.6 + c.rng() * 1.6;
          k.add(cyl(rad * 0.8, rad, seg, 6), j % 2 ? "#24242b" : "#1a1a1f", {
            pos: [sx + (c.rng() - 0.5) * 0.3, hh, sz + (c.rng() - 0.5) * 0.3],
            rot: [0, c.rng(), (c.rng() - 0.5) * 0.12],
            top: "#3a3a44",
            ao: 0.35,
          });
          hh += seg;
          rad *= 0.72;
        }
        if (i % 2 === 0) warn(sx, hh + 0.25, sz, 0.16);
      }
      // shack with a red-glowing screen
      k.add(roundBox(2.2, 1.6, 1.8, 0.08), "#2c2d33", { pos: [2.0, y, 0.6], rot: [0, P / 4, 0] });
      k.add(roundBox(2.5, 0.2, 2.1, 0.06), "#16161a", {
        pos: [2.0, y + 1.6, 0.6],
        rot: [0, P / 4, 0],
      });
      k.add(cyl(0.05, 0.05, 0.5, 4), "#c9cfd6", { pos: [2.3, y + 1.8, 0.3] });
      k.add(cone(0.55, 0.25, 10), "#e9ecef", { pos: [2.3, y + 2.4, 0.3], rot: [0.9, P / 4, 0] });
      const tv = part(box(0.9, 0.6, 0.05), "#ff4a3d", { glow: true });
      tv.position.set(2.0 + 0.64, y + 0.6, 0.6 + 0.64);
      tv.rotation.y = P / 4;
      c.anim.add(tv);
      const tvMat = (glowMat as THREE.MeshBasicMaterial).clone();
      tv.material = tvMat;
      // red tape + evidence markers
      const posts: [number, number][] = [
        [-0.4, 2.0],
        [1.0, 3.4],
        [-1.6, 3.8],
        [-2.6, 2.2],
      ];
      posts.forEach(([x, z]) => k.add(cyl(0.06, 0.07, 1.0, 5), "#0e0e10", { pos: [x, y, z] }));
      for (let i = 0; i < posts.length; i++) {
        const [ax, az] = posts[i]!,
          [bx, bz] = posts[(i + 1) % posts.length]!;
        const len = Math.hypot(bx - ax, bz - az);
        k.add(box(len, 0.14, 0.02), "#e0262b", {
          pos: [(ax + bx) / 2, y + 0.75, (az + bz) / 2],
          rot: [0, -Math.atan2(bz - az, bx - ax), 0],
          sway: 0.04,
          ao: 0,
        });
      }
      for (const [x, z] of [
        [-0.8, 2.9],
        [0.2, 3.2],
        [-1.6, 2.8],
      ] as const)
        k.add(cone(0.18, 0.35, 3), "#e0262b", { pos: [x, y, z], ao: 0 });
      // street lamp
      k.add(cyl(0.06, 0.08, 2.8, 6), "#0e0e10", { pos: [3.4, y, -1.8] });
      k.add(box(0.5, 0.25, 0.3), "#ffd9b8", { pos: [3.4, y + 2.8, -1.8], glow: true });
      // wet sheen: glossy black puddles on the rock
      const puddleMat = new THREE.MeshPhongMaterial({
        color: "#0b0b10",
        specular: "#9aa6c8",
        shininess: 120,
      });
      const puddles = new THREE.Group();
      for (const [x, z, r] of [
        [0.4, -0.8, 0.9],
        [-2.6, 0.2, 0.7],
        [1.2, 2.2, 0.6],
        [-0.2, -3.2, 0.6],
      ] as const) {
        const m = new THREE.Mesh(new THREE.CircleGeometry(r, 14).rotateX(-P / 2), puddleMat);
        m.position.set(x, y + 0.02, z);
        m.scale.set(1.4, 1, 1);
        m.receiveShadow = true;
        puddles.add(m);
      }
      c.anim.add(puddles);
      c.fx(
        createParticles({
          count: 20,
          origin: [c.world.x, y - 0.6, c.world.z],
          radius: c.R * 1.2,
          height: 1.4,
          color: "#d6dee4",
          size: 3.4,
          speed: 0.05,
          mode: "hover",
          additive: false,
          intensity: 0.45,
        }),
      );
      c.tick((t) => {
        lights.forEach((m, i) => {
          m.visible = Math.sin(t * 3.5 + i * 1.3) > 0;
        });
        tvMat.color.setScalar(1.3 + Math.sin(t * 23) * 0.25 + Math.sin(t * 7.1) * 0.3);
      });
    },
  },

  // Homefolio: a neat suburban lot — stone seawall, striped lawn, driveway, fenced garden, warm windows.
  home: {
    terrain: () => ({
      shape: { kind: "squircle", n: 4.5, rot: 0, wobble: 0.015 },
      tiers: [
        {
          scale: 0.95,
          y0: -1.6,
          y1: 0.75,
          side: "#cfc9bb",
          top: "#e4ded0",
          strata: ["#cfc9bb", "#bdb6a6", "#c6bfb0"],
          band: 0.42,
          bevel: 0.08,
        },
        { scale: 0.88, y0: 0.3, y1: 0.85, side: "#bdb6a6", top: "#6fcf5a", bevel: 0.08 },
      ],
      shelf: "#8fb8b0",
      shore: { kind: "none" },
      water: { tint: "#5fe8e0", strength: 0.2 },
    }),
    top: 0.85,
    trees: { kind: "round", leaves: ["#2c5e42", "#3f7d57", "#5aa56f"] },
    treeCount: 6,
    clear: [
      [-0.6, -0.8, 2.8],
      [-3.1, 3.1, 2.3],
      [2.4, -1.6, 1.1],
      [4.2, -1.6, 1.1],
      [5.3, 0.3, 0.7],
      [2.6, -4.0, 1.2],
    ],
    labelY: 9,
    build(c) {
      const { kit: k, top: y } = c;
      // mown lawn stripes
      for (let i = -5; i <= 5; i++) {
        if (i % 2) k.add(box(11.2, 0.02, 1.0), "#7ddb66", { pos: [0, y, i * 1.0], ao: 0 });
      }
      const ch = cottage(k, [-0.6, y, -0.8], "#f4ecd8", "#2c5e42", P / 4, 1.5);
      smoke(c, ch.chimney);
      // driveway to the seawall, path stones to the door
      k.add(box(5.6, 0.06, 1.5), "#9aa0a6", { pos: [3.4, y, -1.6], ao: 0 });
      for (let i = 0; i < 4; i++)
        k.add(cyl(0.25, 0.25, 0.06, 7), "#d8cdb5", {
          pos: [0.6 + i * 0.5, y, 0.4 - i * 0.45],
          ao: 0,
        });
      // fenced flower garden
      fence(
        k,
        [
          [-4.8, 1.4],
          [-4.8, 4.8],
          [-1.4, 4.8],
          [-1.4, 1.4],
          [-2.6, 1.4],
        ],
        y,
      );
      const flowerCols = ["#ff6b8b", "#ffd34d", "#b56be8", "#ff9a3d", "#ffffff"];
      for (let i = 0; i < 18; i++) {
        const x = -4.4 + (i % 6) * 0.55 + (c.rng() - 0.5) * 0.2,
          z = 1.9 + Math.floor(i / 6) * 1.0 + (c.rng() - 0.5) * 0.2;
        k.add(ball(0.15, 0), flowerCols[i % flowerCols.length]!, {
          pos: [x, y + 0.2, z],
          sway: 0.04,
          ao: 0,
        });
        k.add(ball(0.18, 0), "#3f8a4a", { pos: [x, y + 0.05, z], ao: 0.2 });
      }
      // mailbox with flag
      k.add(box(0.1, 1.0, 0.1), "#6b4630", { pos: [5.3, y, 0.3] });
      k.add(roundBox(0.6, 0.4, 0.35, 0.1), "#2c5e42", {
        pos: [5.3, y + 1.0, 0.3],
        rot: [0, P / 4, 0],
      });
      const mf = part(box(0.05, 0.35, 0.05), "#e0362c", { ao: 0 });
      mf.position.set(5.45, y + 1.15, 0.15);
      c.anim.add(mf);
      // shed
      k.add(roundBox(1.2, 1.1, 1.0, 0.06), "#a65e3a", { pos: [2.6, y, -4.0], rot: [0, P / 4, 0] });
      k.add(roundBox(1.5, 0.15, 1.3, 0.04), "#2c5e42", {
        pos: [2.6, y + 1.1, -4.0],
        rot: [0.12, P / 4, 0],
      });
      // seawall railing posts along the front edge
      for (let i = 0; i < 8; i++) {
        const t = -P / 4 + (i / 7) * (P / 2) + P / 4;
        const r = c.terrain.edge(t) - 0.25;
        k.add(cyl(0.06, 0.06, 0.5, 5), "#f4ecd8", {
          pos: [Math.cos(t) * r, 0.75, Math.sin(t) * r],
          ao: 0,
        });
      }
      c.tick((t) => {
        mf.rotation.z = Math.sin(t * 0.6) > 0.6 ? -P / 2 : 0;
      });
    },
  },
};
