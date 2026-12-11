import * as THREE from "three";
import { sites, type Site } from "../sites";
import { Environment, type Mood } from "./environment";
import { buildIsland, type Island } from "./island";
import { buildBirds, buildBoats, buildClouds } from "./life";
import { shared } from "./materials";
import { buildOcean, MAX_ISLANDS, oceanUniforms } from "./ocean";
import { createParticles } from "./particles";
import { Post, type Tier } from "./post";
import { IsoRig } from "./rig";
import { buildVolcano } from "./volcano";

export type PickId = string | "volcano" | null;

export interface WorldOptions {
  container: HTMLElement;
  tier: Tier;
  /** Lock tier (no adaptive downgrades) — e.g. ?q=high for screenshots. */
  lockTier: boolean;
  reducedMotion: boolean;
  mood: Mood;
  /** Screen-space AO on the high tier (default true). */
  ao?: boolean;
  onPick(id: PickId): void;
  onHover(id: PickId): void;
  onInteract(): void;
}

const TIER_DPR: Record<Tier, number> = { high: 1.5, medium: 1.5, low: 1.25 };

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: IsoRig;
  readonly islands = new Map<string, Island>();
  readonly volcano = buildVolcano();
  private env: Environment;
  private post: Post;
  private timer = new THREE.Timer();
  private raycaster = new THREE.Raycaster();
  private hits: THREE.Object3D[] = [];
  private hoverId: PickId = null;
  private focusId: PickId = null;
  private fx: THREE.Object3D[] = [];
  private life: { update(t: number): void }[] = [];
  private reduced = false;
  private t = 0;
  private frameTimes: number[] = [];
  private visible = true;
  fps = 0;
  tier: Tier;

  constructor(private o: WorldOptions) {
    this.tier = o.tier;
    const r = new THREE.WebGLRenderer({
      antialias: o.tier === "low",
      powerPreference: "high-performance",
      stencil: false,
    });
    r.setPixelRatio(Math.min(window.devicePixelRatio, TIER_DPR[o.tier]));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.info.autoReset = false;
    r.domElement.setAttribute("aria-hidden", "true");
    o.container.appendChild(r.domElement);
    this.renderer = r;

    this.rig = new IsoRig(r.domElement, {
      onTap: (x, y) => {
        const id = this.pick(x, y);
        this.o.onPick(id);
      },
      onHover: (x, y) => this.setHover(this.pick(x, y), true),
      onInteract: () => this.o.onInteract(),
    });

    const mobile = matchMedia("(pointer: coarse)").matches;
    const { group: oceanG, bedMat } = buildOcean(o.tier === "high" ? 180 : mobile ? 90 : 130);
    this.scene.add(oceanG);
    this.env = new Environment(this.scene, bedMat, o.tier === "low" ? 1024 : 2048, r);

    this.volcano.riverLight.visible = o.tier !== "low";
    this.scene.add(this.volcano.group);
    this.hits.push(this.volcano.hit);
    this.fx.push(...this.volcano.fx);

    const isl = oceanUniforms.uIslands.value;
    isl[0]!.set(0, 0, 15.5);
    oceanUniforms.uTints.value[0]!.set(0.12, 0.42, 0.5, 0.45); // darker teal over the black-sand shallows
    sites.slice(0, MAX_ISLANDS - 1).forEach((s, i) => {
      const island = buildIsland(s);
      this.islands.set(s.id, island);
      this.scene.add(island.group);
      this.hits.push(island.hit);
      for (const f of island.fx) {
        this.scene.add(f);
        this.fx.push(f);
      }
      isl[i + 1]!.set(s.position[0], s.position[1], island.water.radius);
      const tw = island.water;
      oceanUniforms.uTints.value[i + 1]!.set(tw.tint.r, tw.tint.g, tw.tint.b, tw.strength);
      oceanUniforms.uGlows.value[i + 1] = tw.glow;
    });

    // fireflies across the archipelago (dusk only)
    for (const s of sites) {
      const ff = createParticles({
        count: 14,
        origin: [s.position[0], 1.5, s.position[1]],
        radius: 6,
        height: 3.5,
        color: "#e8ff7a",
        color2: "#ffd45a",
        size: 0.28,
        speed: 0.1,
        mode: "hover",
        intensity: 2.6,
      });
      this.scene.add(ff);
      this.env.fireflies.push(ff);
      this.fx.push(ff);
    }

    const clouds = buildClouds(mobile ? 6 : 9);
    const birds = buildBirds(6);
    const boats = buildBoats(4);
    this.scene.add(clouds.group, birds.group, boats.group);
    this.life.push(clouds, birds, boats);

    this.env.set(o.mood);
    this.post = new Post(r, this.scene, this.rig.camera, o.tier, o.ao !== false);
    this.setReducedMotion(o.reducedMotion);
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.timer.connect(document);
    document.addEventListener("visibilitychange", () => {
      this.visible = document.visibilityState === "visible";
    });
    this.bindHold(r.domElement);
    // warm up shader programs before first frame to avoid hitches
    r.compile(this.scene, this.rig.camera);
    r.setAnimationLoop((ts) => this.frame(ts));
  }

  // ── API used by the UI ──
  get mood() {
    return this.env.mood;
  }
  setMood(m: Mood) {
    this.env.set(m);
  }

  setReducedMotion(on: boolean) {
    this.reduced = on;
    this.rig.instant = on;
    shared.uWind.value = on ? 0 : 1;
    oceanUniforms.uWaveAmp.value = on ? 0.3 : 1;
    this.volcano.setAuto(!on);
    for (const f of this.fx)
      if (f instanceof THREE.Points)
        f.visible = !on && !(this.env.fireflies.includes(f) && this.env.mood !== "dusk");
  }

  siteById(id: string): Site | undefined {
    return this.islands.get(id)?.site;
  }

  focus(id: PickId, offset = { x: 0, y: 0 }) {
    this.focusId = id;
    if (id === null) {
      this.rig.home();
      return;
    }
    const p = id === "volcano" ? new THREE.Vector3(0, 0, 0) : this.islands.get(id)!.group.position;
    this.rig.focus(p, id === "volcano" ? 1.9 : 2.6, offset);
  }

  home() {
    this.focusId = null;
    this.rig.home();
  }

  setHover(id: PickId, fromPointer = false) {
    if (id === this.hoverId) return;
    if (this.hoverId === "volcano") this.volcano.setHighlight(false);
    else if (this.hoverId) this.islands.get(this.hoverId)?.setHighlight(false);
    this.hoverId = id;
    if (id === "volcano") this.volcano.setHighlight(true);
    else if (id) this.islands.get(id)?.setHighlight(true);
    this.renderer.domElement.style.cursor = id ? "pointer" : "";
    if (fromPointer) this.o.onHover(id);
  }

  erupt() {
    this.volcano.erupt();
  }

  /** Easter egg: hold on the volcano to charge an eruption. Returns true (on release) if it erupted. */
  chargeVolcano(on: boolean): boolean {
    if (on) {
      this.volcano.startCharge();
      return false;
    }
    return this.volcano.stopCharge();
  }

  /** Pointer hold on the volcano (mouse or long-press), cancelled by moving or releasing early. */
  private bindHold(el: HTMLElement) {
    let id: number | null = null,
      sx = 0,
      sy = 0;
    const end = () => {
      if (id !== null) {
        id = null;
        this.volcano.stopCharge();
      }
    };
    el.addEventListener("pointerdown", (e) => {
      if (id !== null || !e.isPrimary || this.pick(e.clientX, e.clientY) !== "volcano") return;
      id = e.pointerId;
      sx = e.clientX;
      sy = e.clientY;
      this.volcano.startCharge();
    });
    el.addEventListener("pointermove", (e) => {
      if (e.pointerId === id && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) end();
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      el.addEventListener(ev, (e) => {
        if (e.pointerId === id) end();
      });
    // long-press on touch must not pop the context menu / selection
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Screen-space positions of label anchors (CSS px), for the DOM label layer. */
  project(id: PickId): { x: number; y: number } | null {
    const a =
      id === "volcano" ? this.volcano.labelAnchor : id ? this.islands.get(id)?.labelAnchor : null;
    if (!a) return null;
    const v = a.clone().project(this.rig.camera);
    const el = this.renderer.domElement;
    return { x: (v.x * 0.5 + 0.5) * el.clientWidth, y: (-v.y * 0.5 + 0.5) * el.clientHeight };
  }

  private pick(x: number, y: number): PickId {
    const el = this.renderer.domElement;
    const ndc = new THREE.Vector2((x / el.clientWidth) * 2 - 1, -(y / el.clientHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const hit = this.raycaster.intersectObjects(this.hits, false)[0];
    return (hit?.object.userData.siteId as string | undefined) ?? null;
  }

  /** Re-fit the camera after UI layout changes. */
  refit() {
    this.resize();
  }

  private resize() {
    const el = this.o.container;
    const w = el.clientWidth,
      h = el.clientHeight;
    this.renderer.setSize(w, h);
    this.rig.resize(w, h, this.renderer.getPixelRatio());
    this.post.setSize(w, h);
  }

  private setTier(t: Tier) {
    this.tier = t;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, TIER_DPR[t]));
    this.post.setTier(t);
    this.resize();
  }

  /** Step quality down if we can't hold ~45fps (measured over ~2s of active frames). */
  private govern(dt: number) {
    if (this.o.lockTier) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 120) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const median = sorted[60]!;
    this.frameTimes.length = 0;
    if (median > 1 / 50) {
      // shed the most expensive pass first (SSAO), then whole tiers; toon bands, baked AO and shadows always stay
      if (this.tier === "high" && this.post.dropAO()) return;
      if (this.tier === "high") this.setTier("medium");
      else if (this.tier === "medium") this.setTier("low");
    }
  }

  private frame(ts: number) {
    this.timer.update(ts);
    if (!this.visible) return;
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.t += dt;
    const t = this.t;
    shared.uTime.value = t;
    if (dt > 0) this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
    this.govern(dt);

    this.volcano.update(t, dt);
    this.rig.shake = this.reduced ? 0 : this.volcano.shake;
    for (const island of this.islands.values()) island.update(t, dt);
    if (!this.reduced) for (const l of this.life) l.update(t);
    this.rig.update(dt);
    this.rig.camera.updateMatrixWorld();
    this.env.follow(this.rig.target, this.rig.zoom, this.rig.camera);

    // tilt-shift: dreamier edges when zoomed into a focused island
    const z = this.rig.zoom;
    this.post.blur = this.focusId
      ? THREE.MathUtils.clamp((z - 1) / 1.6, 0.35, 1)
      : THREE.MathUtils.clamp(0.22 + (z - 1) * 0.4, 0.22, 0.9);
    this.renderer.info.reset();
    this.post.render(dt);
  }

  stats() {
    const info = this.renderer.info.render;
    return {
      fps: Math.round(this.fps),
      calls: info.calls,
      triangles: info.triangles,
      tier: this.tier,
      dpr: this.renderer.getPixelRatio(),
    };
  }
}
