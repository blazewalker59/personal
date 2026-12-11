// Renders marketing/QA screenshots of the built site with headless Chromium + SwiftShader WebGL.
// Usage: bun run build && bun scripts/capture-shots.ts [outDir] [--only=name,name]
// Starts (and stops) its own `vite preview` server.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import type { Page } from "playwright";
import { launch } from "./browser";

const outDir = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "shots-out";
const only = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
mkdirSync(outDir, { recursive: true });

const PORT = 4179;
const server = spawn("bunx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
  stdio: "pipe",
});
const base = `http://localhost:${PORT}`;
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(base)).ok) break;
  } catch {
    /* not up yet */
  }
  await Bun.sleep(250);
}

const browser = await launch();
type Api = { world: any; ui: any };

async function open(page: Page, query: string) {
  await page.goto(`${base}/${query}`, { waitUntil: "load" });
  await page.waitForFunction(() => (window as any).__blaze, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
}

async function settle(page: Page, ms = 2500) {
  await page.waitForTimeout(ms);
}

/** One close-up per island (and the volcano), framed by the app's own focus glide. */
async function islandCloseups(mood: "day" | "dusk") {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 800 },
    deviceScaleFactor: 1,
  });
  await open(page, `?q=high&mood=${mood}`);
  await page.addStyleTag({ content: ".chart,.hint{display:none!important}" });
  const ids: string[] = await page.evaluate(() => [
    "volcano",
    ...[...(window as any).__blaze.world.islands.keys()],
  ]);
  await page.evaluate(() => (window as any).__blaze.world.volcano.setAuto(false));
  for (const id of ids) {
    await page.evaluate((i) => (window as any).__blaze.world.focus(i, { x: 0, y: 40 }), id);
    await settle(page, 3200);
    await page.screenshot({ path: `${outDir}/${id}-${mood}.png` });
  }
  await page.close();
}

const jobs: Record<string, () => Promise<void>> = {
  async "desktop-overview"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=day");
    await page.screenshot({ path: `${outDir}/desktop-overview.png` });
    await page.close();
  },
  async "desktop-dusk"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=dusk");
    await page.screenshot({ path: `${outDir}/desktop-dusk.png` });
    await page.close();
  },
  async "desktop-hover"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=day");
    const p = await page.evaluate(() => (window as any).__blaze.world.project("npball"));
    await page.mouse.move(p.x, p.y + 60);
    await settle(page, 1200);
    await page.screenshot({ path: `${outDir}/desktop-hover.png` });
    await page.close();
  },
  async "desktop-card"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=day");
    await page.evaluate(() => (window as any).__blaze.ui.open("crimeweb"));
    await settle(page, 4000);
    await page.screenshot({ path: `${outDir}/desktop-card.png` });
    await page.close();
  },
  async "desktop-card-bookworm"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=dusk");
    await page.evaluate(() => (window as any).__blaze.ui.open("bookworm"));
    await settle(page, 4000);
    await page.screenshot({ path: `${outDir}/desktop-card-bookworm.png` });
    await page.close();
  },
  async "desktop-closeup"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=day");
    await page.evaluate(() => {
      const b = (window as any).__blaze;
      b.world.volcano.setAuto(false);
      b.world.focus("npball", { x: 0, y: 0 });
    });
    await settle(page, 4000);
    await page.screenshot({ path: `${outDir}/desktop-closeup.png` });
    await page.close();
  },
  async "desktop-volcano"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=day");
    await page.evaluate(() => {
      const b = (window as any).__blaze;
      b.world.volcano.setAuto(false);
      b.world.focus("volcano", { x: 0, y: 0 });
    });
    await settle(page, 4000);
    await page.screenshot({ path: `${outDir}/desktop-volcano.png` });
    await page.close();
  },
  async "desktop-erupt"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=dusk");
    await page.evaluate(() => {
      const b = (window as any).__blaze as Api;
      b.world.volcano.setAuto(false);
      b.world.focus("volcano", { x: 0, y: 0 });
    });
    await settle(page, 3500);
    await page.evaluate(() => (window as any).__blaze.world.erupt());
    for (const [i, wait] of [
      [1, 1900],
      [2, 500],
      [3, 700],
    ] as const) {
      await page.waitForTimeout(wait);
      await page.screenshot({ path: `${outDir}/desktop-erupt-${i}.png` });
    }
    await page.close();
  },
  async "mobile-overview"() {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await open(page, "?q=medium&mood=day");
    await page.screenshot({ path: `${outDir}/mobile-overview.png` });
    await page.evaluate(() => (window as any).__blaze.ui.open("npball"));
    await settle(page, 4000);
    await page.screenshot({ path: `${outDir}/mobile-card.png` });
    await ctx.close();
  },
  async "low-tier"() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=low&mood=day");
    await page.screenshot({ path: `${outDir}/low-tier.png` });
    await page.close();
  },
  async about() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=day");
    await page.evaluate(() => (window as any).__blaze.ui.open("volcano"));
    await settle(page, 4200);
    await page.screenshot({ path: `${outDir}/desktop-about.png` });
    await page.close();
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const m = await ctx.newPage();
    await open(m, "?q=medium&mood=day");
    await m.evaluate(() => (window as any).__blaze.ui.open("volcano"));
    await settle(m, 4200);
    await m.screenshot({ path: `${outDir}/mobile-about.png` });
    await ctx.close();
  },
  async "islands-day"() {
    await islandCloseups("day");
  },
  async "islands-dusk"() {
    await islandCloseups("dusk");
  },
  async "fallback-list"() {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
    });
    await page.goto(`${base}/?view=list`, { waitUntil: "networkidle" });
    await page.screenshot({ path: `${outDir}/fallback-list.png`, fullPage: true });
    await page.close();
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      javaScriptEnabled: false,
    });
    const m = await ctx.newPage();
    await m.goto(`${base}/`, { waitUntil: "networkidle" });
    await m.screenshot({ path: `${outDir}/fallback-nojs-mobile.png` });
    await ctx.close();
  },
  async og() {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      deviceScaleFactor: 1,
    });
    await open(page, "?q=high&mood=day");
    await page.addStyleTag({ content: ".chart,.controls,.hint{display:none!important}" });
    await page.evaluate(() => (window as any).__blaze.world.rig.zoomBy(1.12));
    await settle(page, 2500);
    await page.screenshot({ path: `${outDir}/og.jpg`, type: "jpeg", quality: 85 });
    await page.close();
  },
};

try {
  for (const [name, job] of Object.entries(jobs)) {
    if (only && !only.includes(name)) continue;
    const t0 = performance.now();
    await job();
    console.log(`✓ ${name} (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
  }
} finally {
  await browser.close();
  server.kill();
}
