import * as THREE from "three";
import { isTap, TAP_SLOP_PX } from "./hold";
import { pointScale } from "./particles";

const ELEV = Math.atan(1 / Math.SQRT2); // true isometric ≈ 35.26°
const DIST = 220;
const MAP_R = 53; // ring of islands reaches ~49 units incl. shelves
const BOUND = 62;

export interface RigEvents {
  onTap(x: number, y: number, pointerType: string): void;
  onHover(x: number, y: number): void;
  onInteract(): void;
}

/** Orthographic diorama camera: pan + zoom + glide, rotation in 90° steps, no free tumbling. */
export class IsoRig {
  readonly camera: THREE.OrthographicCamera;
  readonly target = new THREE.Vector3();
  private goalTarget = new THREE.Vector3();
  yaw = Math.PI / 4;
  private goalYaw = Math.PI / 4;
  zoom = 1;
  private goalZoom = 1;
  minZoom = 0.75;
  maxZoom = 4.5;
  shake = 0;
  instant = false;
  private halfH = 40;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private pointers = new Map<
    number,
    { x: number; y: number; sx: number; sy: number; t: number; type: string }
  >();
  private pinchStart = 0;
  private pinchZoom = 1;
  private moved = false;
  private el: HTMLElement;

  constructor(
    el: HTMLElement,
    private ev: RigEvents,
  ) {
    this.el = el;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 600);
    this.bind();
  }

  resize(w: number, h: number, dpr: number) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const aspect = Math.max(0.3, (w - this.insetLeft) / h);
    // fit the whole archipelago: horizontally its diameter, vertically its foreshortened depth + heights
    this.halfH = Math.max(MAP_R * Math.sin(ELEV) + 10, (MAP_R + 2) / aspect);
    const c = this.camera;
    c.top = this.halfH;
    c.bottom = -this.halfH;
    c.left = (-this.halfH * w) / h;
    c.right = (this.halfH * w) / h;
    c.updateProjectionMatrix();
  }

  /** Screen-space area (px) covered by fixed UI; the overview fits around it. */
  insetLeft = 0;

  /** Default overview: whole archipelago, nudged clear of side UI. */
  home() {
    this.goalTarget.set(0, 0, 0);
    this.goalZoom = 1;
    this.focus(new THREE.Vector3(), this.w / this.h < 0.8 ? 1.12 : 1, {
      x: this.insetLeft / 2,
      y: 6,
    });
  }

  focus(p: THREE.Vector3, zoom: number, offsetPx = { x: 0, y: 0 }) {
    // offset so the island sits beside (desktop) or above (mobile) the info card
    const wpp = this.worldPerPixel(zoom);
    const right = new THREE.Vector3(
      Math.cos(this.goalYaw - Math.PI / 2),
      0,
      Math.sin(this.goalYaw - Math.PI / 2),
    );
    const fwd = new THREE.Vector3(-Math.cos(this.goalYaw), 0, -Math.sin(this.goalYaw));
    this.goalTarget
      .copy(p)
      .setY(0)
      .addScaledVector(right, -offsetPx.x * wpp)
      .addScaledVector(fwd, (offsetPx.y * wpp) / Math.sin(ELEV));
    this.goalZoom = THREE.MathUtils.clamp(zoom, this.minZoom, this.maxZoom);
  }

  rotate(steps: number) {
    this.goalYaw += (steps * Math.PI) / 2;
    this.ev.onInteract();
  }
  zoomBy(f: number) {
    this.goalZoom = THREE.MathUtils.clamp(this.goalZoom * f, this.minZoom, this.maxZoom);
    this.ev.onInteract();
  }
  panBy(dxPx: number, dyPx: number) {
    this.pan(dxPx, dyPx, true);
    this.ev.onInteract();
  }

  get zoomGoal() {
    return this.goalZoom;
  }

  private worldPerPixel(zoom = this.zoom) {
    return (2 * this.halfH) / zoom / this.h;
  }

  private pan(dx: number, dy: number, goalOnly = false) {
    const wpp = this.worldPerPixel();
    const right = new THREE.Vector3(
      Math.cos(this.yaw - Math.PI / 2),
      0,
      Math.sin(this.yaw - Math.PI / 2),
    );
    const fwd = new THREE.Vector3(-Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const d = new THREE.Vector3()
      .addScaledVector(right, -dx * wpp)
      .addScaledVector(fwd, (dy * wpp) / Math.sin(ELEV));
    this.goalTarget.add(d);
    if (!goalOnly) this.target.add(d);
    this.clamp();
  }

  private clamp() {
    for (const v of [this.goalTarget, this.target]) {
      const l = Math.hypot(v.x, v.z);
      if (l > BOUND) {
        v.x *= BOUND / l;
        v.z *= BOUND / l;
      }
    }
  }

  /** World point on the sea plane under a screen pixel. */
  groundAt(x: number, y: number): THREE.Vector3 {
    const ndc = new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p);
    return p;
  }

  private zoomAt(x: number, y: number, newZoom: number) {
    newZoom = THREE.MathUtils.clamp(newZoom, this.minZoom, this.maxZoom);
    const before = this.groundAt(x, y);
    const k = 1 - this.goalZoom / newZoom;
    this.goalTarget.x += (before.x - this.goalTarget.x) * k;
    this.goalTarget.z += (before.z - this.goalTarget.z) * k;
    this.goalZoom = newZoom;
    this.clamp();
  }

  private bind() {
    const el = this.el;
    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        sx: e.clientX,
        sy: e.clientY,
        t: performance.now(),
        type: e.pointerType,
      });
      this.moved = false;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinchStart = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        this.pinchZoom = this.goalZoom;
        this.moved = true;
      }
    });
    el.addEventListener("pointermove", (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) {
        if (e.pointerType === "mouse") this.ev.onHover(e.clientX, e.clientY);
        return;
      }
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y;
      if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > TAP_SLOP_PX) this.moved = true;
      if (this.pointers.size === 1) {
        if (this.moved) {
          this.pan(dx, dy);
          this.ev.onInteract();
          el.style.cursor = "grabbing";
        }
      } else if (this.pointers.size === 2) {
        const before = [...this.pointers.values()];
        const mxB = (before[0]!.x + before[1]!.x) / 2,
          myB = (before[0]!.y + before[1]!.y) / 2;
        p.x = e.clientX;
        p.y = e.clientY;
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const mx = (a!.x + b!.x) / 2,
          my = (a!.y + b!.y) / 2;
        this.pan(mx - mxB, my - myB);
        this.zoomAt(mx, my, this.pinchZoom * (d / Math.max(1, this.pinchStart)));
        this.zoom = this.goalZoom;
        this.ev.onInteract();
        return;
      }
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      el.style.cursor = "";
      if (p && isTap(this.moved, this.pointers.size, performance.now() - p.t))
        this.ev.onTap(e.clientX, e.clientY, e.pointerType);
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", (e) => {
      this.pointers.delete(e.pointerId);
    });
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
        this.zoomAt(e.clientX, e.clientY, this.goalZoom * f);
        this.ev.onInteract();
      },
      { passive: false },
    );
  }

  update(dt: number) {
    const k = this.instant ? 1 : 1 - Math.exp(-dt * 4.2);
    this.target.lerp(this.goalTarget, k);
    this.zoom += (this.goalZoom - this.zoom) * k;
    this.yaw += (this.goalYaw - this.yaw) * (this.instant ? 1 : 1 - Math.exp(-dt * 6));
    const c = this.camera;
    const dir = new THREE.Vector3(
      Math.cos(this.yaw) * Math.cos(ELEV),
      Math.sin(ELEV),
      Math.sin(this.yaw) * Math.cos(ELEV),
    );
    c.position.copy(this.target).addScaledVector(dir, DIST);
    if (this.shake > 0.001) {
      const t = performance.now() / 1000;
      const s = (this.shake * 0.35) / this.zoom;
      c.position.x += Math.sin(t * 53) * s;
      c.position.y += Math.sin(t * 61 + 1) * s * 0.6;
      c.position.z += Math.sin(t * 47 + 2) * s;
    }
    c.lookAt(c.position.clone().sub(dir));
    if (Math.abs(c.zoom - this.zoom) > 1e-5) {
      c.zoom = this.zoom;
      c.updateProjectionMatrix();
    }
    pointScale.value = (this.h * this.dpr) / ((2 * this.halfH) / this.zoom);
  }

  /** Is the camera essentially at rest? (used to idle the renderer) */
  get settled() {
    return (
      this.target.distanceToSquared(this.goalTarget) < 1e-4 &&
      Math.abs(this.zoom - this.goalZoom) < 1e-4 &&
      Math.abs(this.yaw - this.goalYaw) < 1e-4
    );
  }
}
