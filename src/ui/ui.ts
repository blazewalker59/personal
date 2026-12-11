import { about, sites, type Site } from "../sites";
import { hostOf, thumbHtml } from "../list";
import { themeMeta } from "../theme-meta";
import type { PickId, World } from "../scene/world";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  html = "",
) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.innerHTML = html;
  return el;
};

const icons = {
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  rotL: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9a8 8 0 1 1 1.5 8"/><path d="M4 4v5h5"/></svg>',
  rotR: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 9a8 8 0 1 0-1.5 8"/><path d="M20 4v5h-5"/></svg>',
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/></svg>',
  moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
  ext: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/></svg>',
};

export class UI {
  private labels = new Map<string, HTMLElement>();
  private labelLayer!: HTMLElement;
  private card: HTMLElement;
  private live: HTMLElement;
  private hint: HTMLElement;
  private chart: HTMLElement;
  private moodBtn!: HTMLButtonElement;
  private current: PickId = null;
  private returnFocus: HTMLElement | null = null;
  private stats: HTMLElement | null = null;
  private mobile = matchMedia("(max-width: 720px)");

  constructor(
    private world: World,
    root: HTMLElement,
  ) {
    root.classList.add("ui");

    const brand = h(
      "header",
      { class: "brand" },
      `<a class="wordmark" href="/" aria-label="blaze.red home">blaze<span>.red</span></a>`,
    );

    // sea chart (accessible list of islands; tab moves between islands)
    this.chart = h("nav", { class: "chart", "aria-label": "Islands" });
    const chartToggle = h(
      "button",
      { class: "chart__toggle", "aria-expanded": "false", "aria-controls": "chart-list" },
      icons.map,
    ) as HTMLButtonElement;
    chartToggle.setAttribute("aria-label", "Islands");
    const items = [
      { id: "volcano", name: "Blaze", glyph: "🌋" },
      ...sites.map((s) => ({ id: s.id, name: s.name, glyph: themeMeta[s.theme].glyph })),
    ];
    const ol = h("ol", { id: "chart-list", class: "chart__list" });
    for (const it of items) {
      const li = h("li");
      const b = h(
        "button",
        { type: "button", "data-id": it.id },
        `<span class="pip" aria-hidden="true">${it.glyph}</span><span class="chart__name">${esc(it.name)}</span>`,
      );
      b.addEventListener("focus", () => world.setHover(it.id));
      b.addEventListener("blur", () => world.setHover(null));
      b.addEventListener("mouseenter", () => world.setHover(it.id));
      b.addEventListener("mouseleave", () => world.setHover(null));
      b.addEventListener("click", () => {
        this.returnFocus = b;
        this.open(it.id);
        if (this.mobile.matches) this.toggleChart(false);
      });
      if (it.id === "volcano") this.bindVolcanoKeys(b);
      li.appendChild(b);
      ol.appendChild(li);
    }
    this.chart.append(ol);
    chartToggle.addEventListener("click", () =>
      this.toggleChart(chartToggle.getAttribute("aria-expanded") !== "true"),
    );
    this.chart.prepend(chartToggle);

    // floating labels
    const labelLayer = (this.labelLayer = h("div", { class: "labels", "aria-hidden": "true" }));
    const mk = (id: string, name: string, glyph: string, accent: string) => {
      const l = h(
        "div",
        { class: "label", "data-id": id, style: `--accent:${accent}` },
        `<span class="chip"><span class="pip">${glyph}</span><span class="txt">${esc(name)}</span></span>`,
      );
      labelLayer.appendChild(l);
      this.labels.set(id, l);
    };
    mk("volcano", "Blaze", "🌋", "#ff5a1f");
    for (const s of sites) mk(s.id, s.name, themeMeta[s.theme].glyph, themeMeta[s.theme].accent);

    // controls
    const controls = h("div", { class: "controls", role: "toolbar", "aria-label": "Map controls" });
    const btn = (label: string, icon: string, fn: () => void, key?: string) => {
      const b = h(
        "button",
        { type: "button", "aria-label": label, "aria-keyshortcuts": key ?? "" },
        icon,
      ) as HTMLButtonElement;
      b.addEventListener("click", fn);
      controls.appendChild(b);
      return b;
    };
    btn("Zoom in", icons.plus, () => world.rig.zoomBy(1.35), "+");
    btn("Zoom out", icons.minus, () => world.rig.zoomBy(1 / 1.35), "-");
    btn("Rotate left", icons.rotL, () => world.rig.rotate(-1), "Q");
    btn("Rotate right", icons.rotR, () => world.rig.rotate(1), "E");
    btn(
      "Reset view",
      icons.home,
      () => {
        this.close();
        world.home();
      },
      "H",
    );
    this.moodBtn = btn("Dusk", icons.moon, () => this.toggleMood(), "M");
    const listLink = h(
      "a",
      { href: "?view=list", class: "controls__link", "aria-label": "List view" },
      icons.list,
    );
    controls.appendChild(listLink);
    this.syncMood();

    // card
    this.card = h("section", {
      class: "card",
      role: "dialog",
      "aria-modal": "false",
      "aria-labelledby": "card-title",
      hidden: "",
    });
    this.card.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        this.close();
      }
    });

    // first visit only, and it fades on its own
    const seen = (() => {
      try {
        return localStorage.getItem("blaze:hinted") === "1";
      } catch {
        return false;
      }
    })();
    this.hint = h(
      "p",
      { class: "hint", "aria-hidden": "true" },
      `<span class="hint__mouse">drag · scroll · click</span><span class="hint__touch">drag · pinch · tap</span>`,
    );
    if (seen) this.hint.classList.add("is-gone");
    else {
      try {
        localStorage.setItem("blaze:hinted", "1");
      } catch {
        /* private mode */
      }
      setTimeout(() => this.interacted(), 6000);
    }
    this.live = h("div", { class: "sr-only", "aria-live": "polite" });

    root.append(labelLayer, brand, this.chart, controls, this.card, this.hint, this.live);
    if (new URLSearchParams(location.search).has("stats")) {
      this.stats = h("pre", { class: "stats" });
      root.appendChild(this.stats);
    }

    const fit = () => {
      world.rig.insetLeft = this.mobile.matches ? 0 : 260;
      world.refit();
      if (!this.current) world.home();
    };
    this.mobile.addEventListener("change", fit);
    fit();

    ol.setAttribute("tabindex", "-1");
    const skip = document.querySelector<HTMLAnchorElement>(".skip");
    if (skip) {
      skip.href = "#chart-list";
      skip.textContent = "Skip to islands";
    }

    this.bindKeys();
    this.loop();
  }

  // ── public hooks from the world ──
  pick(id: PickId) {
    if (!id) {
      if (this.current) this.close();
      return;
    }
    this.returnFocus = null;
    this.open(id);
  }

  hover(id: PickId) {
    for (const [k, l] of this.labels) l.classList.toggle("is-hover", k === id);
  }

  interacted() {
    this.hint.classList.add("is-gone");
  }

  // ── card ──
  open(id: PickId) {
    if (!id) return;
    this.current = id;
    this.interacted();
    const offset = this.mobile.matches
      ? { x: 0, y: -Math.min(window.innerHeight * 0.24, 220) }
      : { x: -210, y: 0 };
    this.world.focus(id, offset);
    if (id === "volcano") {
      this.renderAbout();
      this.live.textContent = about.title;
    } else {
      const s = this.world.siteById(id)!;
      this.renderSite(s);
      this.live.textContent = s.name;
    }
    for (const [k, l] of this.labels) l.classList.toggle("is-active", k === id);
    this.card.hidden = false;
    this.card.classList.remove("is-in");
    void this.card.offsetWidth;
    this.card.classList.add("is-in");
    (this.card.querySelector("#card-title") as HTMLElement).focus({ preventScroll: true });
  }

  close() {
    if (!this.current) return;
    this.current = null;
    this.card.hidden = true;
    for (const l of this.labels.values()) l.classList.remove("is-active");
    this.world.home();
    this.returnFocus?.focus();
  }

  private step(dir: number) {
    const order = ["volcano", ...sites.map((s) => s.id)];
    const i = order.indexOf(this.current ?? "volcano");
    this.open(order[(i + dir + order.length) % order.length]!);
  }

  private cardFrame(inner: string, accent: string, paper: string) {
    this.card.style.setProperty("--accent", accent);
    this.card.style.setProperty("--paper-tint", paper);
    this.card.innerHTML = `
      <div class="card__nav">
        <button type="button" class="card__btn" data-act="prev" aria-label="Previous island">${icons.prev}</button>
        <button type="button" class="card__btn" data-act="next" aria-label="Next island">${icons.next}</button>
        <button type="button" class="card__btn" data-act="close" aria-label="Close">${icons.close}</button>
      </div>${inner}`;
    this.card.querySelector('[data-act="prev"]')!.addEventListener("click", () => this.step(-1));
    this.card.querySelector('[data-act="next"]')!.addEventListener("click", () => this.step(1));
    this.card.querySelector('[data-act="close"]')!.addEventListener("click", () => this.close());
  }

  private renderSite(s: Site) {
    const m = themeMeta[s.theme];
    this.cardFrame(
      `<h2 id="card-title" tabindex="-1">${esc(s.name)}</h2>
      <div class="card__thumb">${thumbHtml(s, false)}</div>
      <p class="card__desc">${esc(s.description)}</p>
      <div class="card__foot">
        <span class="card__host">${esc(hostOf(s.url))}</span>
        <a class="visit" href="${esc(s.url)}" target="_blank" rel="noopener">Visit${icons.ext}<span class="sr-only"> ${esc(s.name)} (new tab)</span></a>
      </div>`,
      m.accent,
      m.paper,
    );
  }

  private renderAbout() {
    const links = about.links
      .map((l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a>`)
      .join(" · ");
    this.cardFrame(
      `<h2 id="card-title" tabindex="-1">${esc(about.title)}</h2>
      ${about.paragraphs.map((p) => `<p class="card__desc card__desc--about">${esc(p)}</p>`).join("")}
      ${links ? `<p class="card__links">${links}</p>` : ""}`,
      "#ff5a1f",
      "#ffe3d3",
    );
  }

  /** Keyboard version of the hold easter egg: hold Enter/Space on the volcano; a quick press opens About. */
  private bindVolcanoKeys(b: HTMLElement) {
    let holding = false;
    const isKey = (e: KeyboardEvent) => e.key === "Enter" || e.key === " ";
    b.addEventListener("keydown", (e) => {
      if (!isKey(e)) return;
      e.preventDefault();
      if (e.repeat || holding) return;
      holding = true;
      this.world.chargeVolcano(true);
    });
    b.addEventListener("keyup", (e) => {
      if (!isKey(e) || !holding) return;
      e.preventDefault();
      holding = false;
      if (!this.world.chargeVolcano(false)) {
        this.returnFocus = b;
        this.open("volcano");
      }
    });
    b.addEventListener("blur", () => {
      if (holding) {
        holding = false;
        this.world.chargeVolcano(false);
      }
    });
  }

  // ── misc ──
  private toggleChart(open: boolean) {
    this.chart.classList.toggle("is-open", open);
    this.chart.querySelector(".chart__toggle")!.setAttribute("aria-expanded", String(open));
    if (open) (this.chart.querySelector(".chart__list button") as HTMLElement)?.focus();
  }

  private toggleMood() {
    this.world.setMood(this.world.mood === "day" ? "dusk" : "day");
    this.syncMood();
    this.live.textContent = this.world.mood === "dusk" ? "Dusk" : "Day";
  }

  private syncMood() {
    const dusk = this.world.mood === "dusk";
    this.moodBtn.innerHTML = dusk ? icons.sun : icons.moon;
    this.moodBtn.setAttribute("aria-label", dusk ? "Day" : "Dusk");
    document.documentElement.dataset.mood = this.world.mood;
  }

  private bindKeys() {
    window.addEventListener("keydown", (e) => {
      const tgt = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(tgt.tagName)) return;
      const r = this.world.rig;
      const step = 60;
      switch (e.key) {
        case "Escape":
          if (this.current) this.close();
          else this.toggleChart(false);
          break;
        case "ArrowLeft":
          if (tgt.closest(".card")) return;
          r.panBy(step, 0);
          break;
        case "ArrowRight":
          if (tgt.closest(".card")) return;
          r.panBy(-step, 0);
          break;
        case "ArrowUp":
          if (tgt.closest(".chart")) return this.moveChartFocus(tgt, -1, e);
          r.panBy(0, step);
          break;
        case "ArrowDown":
          if (tgt.closest(".chart")) return this.moveChartFocus(tgt, 1, e);
          r.panBy(0, -step);
          break;
        case "+":
        case "=":
          r.zoomBy(1.25);
          break;
        case "-":
        case "_":
          r.zoomBy(0.8);
          break;
        case "q":
        case "Q":
          r.rotate(-1);
          break;
        case "e":
        case "E":
          r.rotate(1);
          break;
        case "h":
        case "H":
          this.close();
          this.world.home();
          break;
        case "m":
        case "M":
          this.toggleMood();
          break;
        default:
          return;
      }
      e.preventDefault();
    });
  }

  private moveChartFocus(tgt: HTMLElement, dir: number, e: KeyboardEvent) {
    const btns = [...this.chart.querySelectorAll<HTMLButtonElement>(".chart__list button")];
    const i = btns.indexOf(tgt as HTMLButtonElement);
    btns[(i + dir + btns.length) % btns.length]?.focus();
    e.preventDefault();
  }

  /** Per-label layout state: measured size + eased vertical offset from collision avoidance. */
  private labelBox = new Map<string, { w: number; h: number; off: number }>();
  private measureIn = 0;

  /**
   * Place labels at their projected anchors, then resolve overlaps: labels nearer the viewer
   * (lower on screen) keep their spot; any label whose rect overlaps an already-placed one is
   * stacked upward. Runs every frame, so it follows pans, zooms and 90° rotations.
   */
  private layoutLabels() {
    const compact = this.mobile.matches && this.world.rig.zoom < 1.7;
    if (this.labelLayer.classList.contains("is-compact") !== compact) {
      this.labelLayer.classList.toggle("is-compact", compact);
      this.measureIn = 0;
    }
    if (this.measureIn-- <= 0) {
      // sizes only change with compact mode / fonts, so measure occasionally (layout reads are not free)
      for (const [id, l] of this.labels) {
        const chip = l.firstElementChild as HTMLElement;
        const prev = this.labelBox.get(id);
        this.labelBox.set(id, {
          w: chip.offsetWidth,
          h: chip.offsetHeight + 8,
          off: prev?.off ?? 0,
        });
      }
      this.measureIn = 60;
    }
    const items: {
      id: string;
      l: HTMLElement;
      x: number;
      y: number;
      w: number;
      h: number;
      box: { off: number };
    }[] = [];
    for (const [id, l] of this.labels) {
      const p = this.world.project(id);
      const box = this.labelBox.get(id);
      if (!p || !box) continue;
      items.push({ id, l, x: p.x, y: p.y, w: box.w, h: box.h, box });
    }
    items.sort((a, b) => b.y - a.y);
    const gap = 4;
    const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
    for (const it of items) {
      const x0 = it.x - it.w / 2 - gap,
        x1 = it.x + it.w / 2 + gap;
      let bottom = it.y;
      for (let guard = 0; guard < 12; guard++) {
        const top = bottom - it.h;
        const hit = placed.find((r) => x0 < r.x1 && x1 > r.x0 && top < r.y1 && bottom > r.y0);
        if (!hit) break;
        bottom = hit.y0 - gap;
      }
      placed.push({ x0, x1, y0: bottom - it.h, y1: bottom });
      const target = bottom - it.y; // ≤ 0 (upward)
      it.box.off += (target - it.box.off) * 0.35;
      if (Math.abs(target - it.box.off) < 0.5) it.box.off = target;
      it.l.style.transform = `translate3d(${it.x.toFixed(1)}px, ${(it.y + it.box.off).toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  private loop = () => {
    this.layoutLabels();
    if (this.stats) {
      const s = this.world.stats();
      this.stats.textContent = `${s.fps} fps · ${s.calls} calls · ${(s.triangles / 1000).toFixed(0)}k tris · ${s.tier} @${s.dpr}x`;
    }
    requestAnimationFrame(this.loop);
  };
}
