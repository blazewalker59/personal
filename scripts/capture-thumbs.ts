// Captures a screenshot of each live site's public landing page into public/shots/<id>.jpg
// Usage: bun scripts/capture-thumbs.ts [id ...]   (no ids = all sites)
//
// Same viewport, crop and quality for every site. The browser uses its default (light)
// colour scheme, so sites that are dark by design stay dark and the rest look as most
// visitors first see them.
import type { Page } from "playwright";
import { launch } from "./browser";
import { sites } from "../src/sites";

/** Per-site "ready" checks for animated or late-settling landing pages. */
const ready: Record<string, (page: Page) => Promise<void>> = {
  // Sportsline's 2.5D stage drops plays onto a slowly drifting conveyor. Capture once ≥4 have
  // landed, a BIG PLAY card is fully in frame, nothing is mid-drop, and every card has finished
  // its landing bounce (stable size, only slow drift) — so the frame is crisp, not motion-blurred.
  async sportsline(page) {
    const deadline = Date.now() + 90_000;
    const snap = () =>
      page.evaluate(() => {
        const vw = innerWidth,
          vh = innerHeight;
        return [...document.querySelectorAll<HTMLElement>("button.hs-card")].map((c) => {
          const r = c.getBoundingClientRect();
          return {
            x: r.x,
            y: r.y,
            w: r.width,
            landed: c.hasAttribute("data-landed"),
            big: /big play/i.test(c.textContent ?? ""),
            on: r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh,
            inside: r.left >= 8 && r.right <= vw - 8 && r.top >= 0 && r.bottom <= vh,
          };
        });
      });
    while (Date.now() < deadline) {
      const a = await snap();
      await page.waitForTimeout(250);
      const b = await snap();
      const on = b.filter((c) => c.on);
      const steady =
        a.length === b.length &&
        b.every(
          (c, i) =>
            !c.on || (Math.abs(c.w - a[i]!.w) < 1 && Math.hypot(c.x - a[i]!.x, c.y - a[i]!.y) < 8),
        );
      if (
        steady &&
        on.every((c) => c.landed) &&
        on.length >= 4 &&
        on.some((c) => c.big && c.inside)
      )
        return;
      await page.waitForTimeout(120);
    }
    throw new Error("sportsline: stage never settled with a BIG PLAY in frame");
  },
};

const browser = await launch();
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
});
const only = process.argv.slice(2);
let failed = 0;
for (const s of sites.filter((x) => !only.length || only.includes(x.id))) {
  const url = s.captureUrl ?? s.url;
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 45_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(2500);
    await ready[s.id]?.(page);
    await page.screenshot({ path: `public/shots/${s.id}.jpg`, type: "jpeg", quality: 70 });
    console.log("ok", s.id, page.url());
  } catch (e) {
    failed++;
    console.log("fail", s.id, url, String(e).slice(0, 160));
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
