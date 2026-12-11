import * as THREE from "three";
import { Kit, ball, box, cyl, roundBox } from "./kit";
import { makeToon } from "./materials";
import { mulberry32, range } from "./rand";

/** Drifting puffy clouds on the map's rim (they cast soft moving shadows over the sea). */
export function buildClouds(count: number) {
  const rng = mulberry32(7);
  const group = new THREE.Group();
  const mat = makeToon({ color: "#e6ecf6" }, "toon-cloud");
  const clouds: { m: THREE.Object3D; a: number; r: number; sp: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    const c = new THREE.Group();
    const n = 3 + Math.floor(rng() * 3);
    for (let j = 0; j < n; j++) {
      const p = new THREE.Mesh(new THREE.IcosahedronGeometry(range(rng, 1.6, 2.8), 1), mat);
      p.position.set(j * 2.2 - n, range(rng, -0.3, 0.6), range(rng, -1, 1));
      p.scale.y = 0.7;
      p.castShadow = true;
      c.add(p);
    }
    const a = (i / count) * Math.PI * 2 + rng();
    clouds.push({
      m: c,
      a,
      r: range(rng, 104, 124),
      sp: range(rng, 0.006, 0.012),
      y: range(rng, 15, 19),
    });
    group.add(c);
  }
  return {
    group,
    update(t: number) {
      for (const c of clouds) {
        const a = c.a + t * c.sp;
        c.m.position.set(Math.cos(a) * c.r, c.y + Math.sin(t * 0.2 + c.a) * 0.4, Math.sin(a) * c.r);
        c.m.rotation.y = -a;
      }
    },
  };
}

/** A few seabirds circling the volcano's plume. */
export function buildBirds(count: number) {
  const group = new THREE.Group();
  const mat = makeToon({ color: "#fdfaf2", side: THREE.DoubleSide }, "toon-bird");
  const birds: {
    root: THREE.Group;
    l: THREE.Mesh;
    r: THREE.Mesh;
    a: number;
    rad: number;
    y: number;
    sp: number;
  }[] = [];
  const wing = new THREE.BufferGeometry();
  wing.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, -0.25, 0, 0, 0.25, 1.1, 0, 0.05], 3),
  );
  wing.computeVertexNormals();
  for (let i = 0; i < count; i++) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.8, 5).rotateX(Math.PI / 2), mat);
    const l = new THREE.Mesh(wing, mat),
      r = new THREE.Mesh(wing, mat);
    r.scale.x = -1;
    root.add(body, l, r);
    group.add(root);
    birds.push({
      root,
      l,
      r,
      a: (i / count) * Math.PI * 2,
      rad: 18 + i * 3.5,
      y: 19 + (i % 3) * 1.5,
      sp: 0.18 + i * 0.015,
    });
  }
  return {
    group,
    update(t: number) {
      for (const b of birds) {
        const a = b.a + t * b.sp;
        b.root.position.set(
          Math.cos(a) * b.rad,
          b.y + Math.sin(t + b.a) * 0.6,
          Math.sin(a) * b.rad,
        );
        b.root.rotation.y = -a;
        const f = Math.sin(t * 7 + b.a * 3) * 0.6;
        b.l.rotation.z = f;
        b.r.rotation.z = -f;
      }
    },
  };
}

/** Little sailboats tacking between the two rings of islands. */
export function buildBoats(count: number) {
  const group = new THREE.Group();
  const sails = ["#ff7a59", "#fff6e6", "#ffd34d", "#7ad0ff"];
  const boats: { m: THREE.Object3D; a: number; r: number; sp: number }[] = [];
  for (let i = 0; i < count; i++) {
    const k = new Kit();
    k.add(roundBox(2.2, 0.5, 0.9, 0.18), "#a0582f", { top: "#d99a5c", ao: 0.2 });
    k.add(cyl(0.05, 0.06, 2.4, 5), "#6b4630", { pos: [0.1, 0.4, 0] });
    k.add(
      new THREE.ConeGeometry(0.9, 1.9, 3).scale(1, 1, 0.08).translate(0, 0.95, 0),
      sails[i % sails.length]!,
      { pos: [-0.25, 0.65, 0], ao: 0 },
    );
    k.add(box(0.5, 0.4, 0.04), sails[(i + 1) % sails.length]!, { pos: [0.1, 2.7, 0], ao: 0 });
    k.add(ball(0.12, 0), "#ffe08a", { pos: [0.9, 0.7, 0], glow: true });
    const m = k.build("boat");
    group.add(m);
    boats.push({
      m,
      a: (i / count) * Math.PI * 2 + 0.4,
      r: i % 2 ? 58 : 25.5,
      sp: (i % 2 ? -1 : 1) * 0.02,
    });
  }
  return {
    group,
    update(t: number) {
      for (const b of boats) {
        const a = b.a + t * b.sp;
        b.m.position.set(
          Math.cos(a) * b.r,
          0.05 + Math.sin(t * 1.4 + b.a) * 0.12,
          Math.sin(a) * b.r,
        );
        b.m.rotation.y = -a + (b.sp > 0 ? -Math.PI / 2 : Math.PI / 2);
        b.m.rotation.z = Math.sin(t * 1.1 + b.a) * 0.06;
      }
    },
  };
}
