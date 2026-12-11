import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { about, sites } from "../src/sites";
import { themeMeta } from "../src/theme-meta";
import { themes } from "../src/scene/themes";
import { MAX_ISLANDS } from "../src/scene/ocean";
import { buildVolcano } from "../src/scene/volcano";

const root = join(import.meta.dir, "..");

describe("sites config", () => {
  test("ids are unique slugs", () => {
    const ids = sites.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  test("urls are https and match their domain type", () => {
    for (const s of sites) {
      const u = new URL(s.url);
      expect(u.protocol).toBe("https:");
      if (s.domainType === "blaze-subdomain") expect(u.hostname.endsWith(".blaze.red")).toBe(true);
      else expect(u.hostname.endsWith("blaze.red")).toBe(false);
    }
  });

  test("every theme is implemented in 3D and the UI", () => {
    for (const s of sites) {
      expect(themes[s.theme]).toBeDefined();
      expect(themeMeta[s.theme]).toBeDefined();
    }
  });

  test("copy is present and short enough for the card", () => {
    for (const s of sites) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.description.length).toBeGreaterThan(10);
      expect(s.description.length).toBeLessThanOrEqual(140);
    }
  });

  test("islands don't overlap each other or the volcano", () => {
    const VOLCANO_R = 15.5 * 1.12;
    const r = (size = 1) => 7 * size * 1.12; // beach radius incl. outline wobble headroom
    for (const [i, a] of sites.entries()) {
      expect(Math.hypot(...a.position)).toBeGreaterThan(VOLCANO_R + r(a.size));
      for (const b of sites.slice(i + 1)) {
        const d = Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1]);
        expect(d).toBeGreaterThan(r(a.size) + r(b.size) + 4);
      }
    }
  });

  test("has the expected number of islands", () => {
    expect(sites.length).toBe(9);
  });

  test("fits the ocean shader's island budget", () => {
    expect(sites.length).toBeLessThan(MAX_ISLANDS);
  });

  test("each site has a screenshot unless explicitly opted out", () => {
    for (const s of sites) {
      if (s.thumbnail === false) continue;
      expect(existsSync(join(root, "public/shots", `${s.id}.jpg`))).toBe(true);
    }
  });

  test("no placeholder copy can reach the page", () => {
    const bad =
      /\b(todo|tbd|lorem|ipsum|placeholder|coming soon|fill (this|me) in|edit me|write this)\b/i;
    const copy = [
      about.title,
      about.summary,
      ...about.paragraphs,
      ...about.links.map((l) => l.label),
      ...sites.flatMap((s) => [s.name, s.description]),
      readFileSync(join(root, "index.html"), "utf8").replace(/<!--[\s\S]*?-->/g, ""),
      readFileSync(join(root, "public/404.html"), "utf8"),
    ];
    for (const text of copy) expect(text).not.toMatch(bad);
  });

  test("UI carries no fluff copy and no erupt button", () => {
    const ui =
      readFileSync(join(root, "src/ui/ui.ts"), "utf8") +
      readFileSync(join(root, "src/list.ts"), "utf8") +
      readFileSync(join(root, "index.html"), "utf8");
    for (const gone of [
      "Make it erupt",
      'data-act="erupt"',
      "islands and counting",
      "The volcano at the centre",
      "card__kicker",
      "Sea chart",
      "an archipelago of things",
      "Island ${",
      "Drag to sail",
    ]) {
      expect(ui).not.toContain(gone);
    }
    expect(about.title).toBe("Hi, I'm Blaze");
    expect(about.paragraphs.at(-1)).toBe("Even building this site has been a blast 🌋");
  });
});

describe("volcano easter egg", () => {
  // the hold is wall-clock based, so advance real time alongside the frames
  const step = async (v: ReturnType<typeof buildVolcano>, secs: number) => {
    const end = performance.now() + secs * 1000;
    let t = 0;
    while (performance.now() < end) {
      await Bun.sleep(20);
      t += 0.02;
      v.update(t, 0.02);
    }
  };

  test("holding ~700ms erupts", async () => {
    const v = buildVolcano();
    v.setAuto(false);
    v.startCharge();
    await step(v, 0.5);
    expect(v.erupting).toBe(false);
    expect(v.charge).toBeGreaterThan(0.5);
    await step(v, 0.3);
    expect(v.erupting).toBe(true);
    expect(v.stopCharge()).toBe(true);
  });

  test("releasing early cancels", async () => {
    const v = buildVolcano();
    v.setAuto(false);
    v.startCharge();
    await step(v, 0.4);
    expect(v.stopCharge()).toBe(false);
    await step(v, 1.0);
    expect(v.erupting).toBe(false);
    expect(v.charge).toBe(0);
  });
});
