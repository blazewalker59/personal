import { expect } from "bun:test";
import * as THREE from "three";
import { assume, gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
import { IsoRig } from "../src/scene/rig";
import { sites } from "../src/sites";

// The real rig, minus the DOM: an EventTarget stands in for the canvas (no events are sent),
// and `instant` makes every glide land in one update.
function rigAt(w: number, h: number, insetLeft: number, rotations: number) {
  const rig = new IsoRig(new EventTarget() as unknown as HTMLElement, {
    onTap() {},
    onHover() {},
    onInteract() {},
  });
  rig.instant = true;
  rig.insetLeft = insetLeft;
  rig.resize(w, h, 1);
  if (rotations) rig.rotate(rotations);
  return rig;
}

function settle(rig: IsoRig) {
  rig.update(1 / 60);
  rig.camera.updateMatrixWorld();
}

function screenOf(rig: IsoRig, p: THREE.Vector3, w: number, h: number) {
  const v = p.clone().project(rig.camera);
  return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
}

/** Does the ray under this pixel reach the sea? (groundAt can't tell: it returns 0,0,0 on a miss) */
function seesSea(rig: IsoRig, x: number, y: number, w: number, h: number) {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1), rig.camera);
  return (
    ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()) !==
    null
  );
}

const viewport = gen.record({
  w: gen.int({ min: 32, max: 192 }).map((i) => i * 10), // 320..1920 px
  h: gen.int({ min: 48, max: 108 }).map((i) => i * 10), // 480..1080 px
  rotations: gen.int({ min: -3, max: 3 }),
});

propTest(
  "focus(p, zoom, offset) puts p at the screen centre plus the offset, for any yaw and viewport",
  property(
    viewport,
    gen.int({ min: 0, max: sites.length }),
    gen.int({ min: 75, max: 450 }).map((z) => z / 100),
    gen.record({ x: gen.int({ min: -300, max: 0 }), y: gen.int({ min: -220, max: 0 }) }),
    ({ w, h, rotations }, idx, zoom, offset, cx) => {
      cx.collect(rotations % 4 === 0 ? "default yaw" : "rotated");
      const rig = rigAt(w, h, 0, rotations);
      const site = sites[idx];
      const p = site
        ? new THREE.Vector3(site.position[0], 0, site.position[1])
        : new THREE.Vector3();
      rig.focus(p, zoom, offset);
      settle(rig);
      const s = screenOf(rig, p, w, h);
      expect(Math.abs(s.x - (w / 2 + offset.x)), "screen-x").toBeLessThan(0.5);
      expect(Math.abs(s.y - (h / 2 + offset.y)), "screen-y").toBeLessThan(0.5);
      expect(rig.zoom, "zoom").toBeCloseTo(zoom, 6);
    },
  ),
);

propTest(
  "zooming at a cursor keeps the sea point under it fixed",
  property(
    viewport,
    gen.record({ x: gen.int({ min: 0, max: 100 }), y: gen.int({ min: 0, max: 100 }) }),
    gen.int({ min: 80, max: 400 }).map((z) => z / 100),
    ({ w, h, rotations }, at, zoom, cx) => {
      const rig = rigAt(w, h, 0, rotations);
      settle(rig);
      const x = (at.x / 100) * w,
        y = (at.y / 100) * h;
      // Known bug #3: on tall, zoomed-out views the bottom rows miss the sea (pinned below).
      assume(seesSea(rig, x, y, w, h));
      const before = rig.groundAt(x, y);
      // the wheel/pinch path (private): zoom about the cursor, then glide there
      (rig as unknown as { zoomAt(x: number, y: number, z: number): void }).zoomAt(x, y, zoom);
      settle(rig);
      const clamped = Math.hypot(rig.target.x, rig.target.z) >= 62 - 1e-6;
      cx.collect(clamped ? "hit the pan bound" : "free");
      if (clamped) return; // the pan bound wins over the anchor, by design
      assume(seesSea(rig, x, y, w, h)); // #3 again, after zooming out
      const after = rig.groundAt(x, y);
      expect(after.distanceTo(before), "anchor-fixed").toBeLessThan(1e-3);
    },
  )
    // https://github.com/blazewalker59/personal/issues/3: fails until groundAt handles a miss
    .xfailExample([{ w: 320, h: 970, rotations: 0 }, { x: 0, y: 97 }, 1.01]),
);

propTest(
  "the overview (home) shows every island whole, beside the side panel, at any yaw",
  property(
    viewport.map((v) => ({ ...v, w: Math.max(v.w, Math.ceil(v.h * 0.8)) })), // desktop-ish: w/h ≥ 0.8
    gen.bool(),
    ({ w, h, rotations }, panel, cx) => {
      const inset = panel && w > 720 ? 260 : 0; // the chart panel only docks on desktop widths
      cx.collect(inset ? "with side panel" : "full width");
      const rig = rigAt(w, h, inset, rotations);
      rig.home();
      settle(rig);
      for (const s of sites) {
        const r = 7 * (s.size ?? 1) * 1.12; // beach radius, as in siteProblems
        for (const [dx, dz] of [
          [r, 0],
          [-r, 0],
          [0, r],
          [0, -r],
        ] as const) {
          const q = screenOf(
            rig,
            new THREE.Vector3(s.position[0] + dx, 0, s.position[1] + dz),
            w,
            h,
          );
          expect(q.x, `on-screen-left:${s.id}`).toBeGreaterThanOrEqual(inset);
          expect(q.x, `on-screen-right:${s.id}`).toBeLessThanOrEqual(w);
          expect(q.y, `on-screen-top:${s.id}`).toBeGreaterThanOrEqual(0);
          expect(q.y, `on-screen-bottom:${s.id}`).toBeLessThanOrEqual(h);
        }
      }
    },
  ),
);
