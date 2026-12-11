import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
import { about, polar, siteProblems, sites, type Site, type SiteRule } from "../src/sites";
import { themeMeta } from "../src/theme-meta";
import { themes } from "../src/scene/themes";
import { MAX_ISLANDS } from "../src/scene/ocean";

const root = join(import.meta.dir, "..");

describe("sites config", () => {
  test("follows every site rule (siteProblems is empty)", () => {
    expect(siteProblems(sites)).toEqual([]);
  });

  test("every theme is implemented in 3D and the UI", () => {
    for (const s of sites) {
      expect(themes[s.theme]).toBeDefined();
      expect(themeMeta[s.theme]).toBeDefined();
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

// One corruption of one entry in the real config. Each kind must be reported, on that entry
// (or the partner it now collides with), and nothing unrelated may be reported.
type Corruption = { rule: SiteRule; i: number; j: number; k: number };
const corruption = gen.record({
  rule: gen.constantFrom<SiteRule>(
    "slug",
    "duplicate-id",
    "https",
    "domain-type",
    "name",
    "description",
    "volcano-overlap",
    "island-overlap",
  ),
  i: gen.int({ min: 0, max: sites.length - 1 }),
  j: gen.int({ min: 1, max: sites.length - 1 }),
  k: gen.int({ min: 0, max: 10 }),
});

function corrupt(c: Corruption): { list: Site[]; id: string; partner?: string } {
  const list = sites.map((s) => ({ ...s, position: [...s.position] as [number, number] }));
  const s = list[c.i]!;
  const other = list[(c.i + c.j) % list.length]!;
  switch (c.rule) {
    case "slug":
      s.id = ["Sportsline", "my_app", "a b", "", "x.y"][c.k % 5]!;
      break;
    case "duplicate-id":
      s.id = other.id;
      return { list, id: s.id };
    case "https":
      s.url = c.k % 2 ? s.url.replace("https:", "http:") : "not a url";
      break;
    case "domain-type":
      s.domainType = s.domainType === "custom" ? "blaze-subdomain" : "custom";
      break;
    case "name":
      s.name = " ".repeat(c.k % 3);
      break;
    case "description":
      s.description = c.k % 2 ? "x".repeat(141 + c.k) : "x".repeat(c.k);
      break;
    case "volcano-overlap":
      s.position = polar(c.k * 36, c.k); // radius 0..10: on the volcano, clear of the ring
      break;
    case "island-overlap":
      s.position = [other.position[0] + c.k / 4, other.position[1] - c.k / 5];
      return { list, id: s.id, partner: other.id };
  }
  return { list, id: s.id };
}

propTest(
  "siteProblems reports any single corruption, and only on the corrupted entry",
  property(corruption, (c, cx) => {
    cx.collect(c.rule);
    const { list, id, partner } = corrupt(c);
    const found = siteProblems(list);
    expect(
      found.some((p) => p.rule === c.rule),
      `rule-reported:${c.rule}`,
    ).toBe(true);
    for (const p of found) {
      expect([id, partner], "only-the-corrupted-entry").toContain(p.id);
      expect(p.rule, "no-unrelated-rule").toBe(c.rule);
    }
  }),
);

propTest(
  "polar(deg, r) lands r units from the volcano at deg",
  property(gen.int({ min: -360, max: 360 }), gen.int({ min: 0, max: 60 }), (deg, r, cx) => {
    cx.collect(r === 0 ? "origin" : "ring");
    const [x, z] = polar(deg, r);
    expect(Math.abs(Math.hypot(x, z) - r), "radius").toBeLessThanOrEqual(0.08);
    if (r >= 5) {
      const d = (((((Math.atan2(z, x) * 180) / Math.PI - deg) % 360) + 540) % 360) - 180;
      expect(Math.abs(d), "angle").toBeLessThan(1);
    }
  }),
);
