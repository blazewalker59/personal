// Rough frame-rate probe on this machine's GPU (headless Chromium, ANGLE/Metal).
// Usage: bun run build && bun scripts/perf.ts
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { homedir } from "node:os";
import { existsSync } from "node:fs";

const PORT = 4180;
const server = spawn("bunx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
  stdio: "pipe",
});
const base = `http://localhost:${PORT}`;
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(base)).ok) break;
  } catch {
    /* wait */
  }
  await Bun.sleep(250);
}

const exe = [
  process.env.PLAYWRIGHT_CHROMIUM,
  `${homedir()}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`,
].find((p) => p && existsSync(p));
const browser = await chromium.launch({
  executablePath: exe,
  args: [
    "--use-angle=metal",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--disable-gpu-vsync",
    "--disable-frame-rate-limit",
  ],
});

const cases = [
  {
    name: "desktop 1440×900 @2x, high",
    viewport: { width: 1440, height: 900 },
    dpr: 2,
    q: "?q=high",
    mobile: false,
  },
  {
    name: "desktop 1440×900 @2x, high, no SSAO",
    viewport: { width: 1440, height: 900 },
    dpr: 2,
    q: "?q=high&ao=0",
    mobile: false,
  },
  {
    name: "desktop 1440×900 @2x, medium",
    viewport: { width: 1440, height: 900 },
    dpr: 2,
    q: "?q=medium",
    mobile: false,
  },
  {
    name: "desktop 1440×900 @2x, adaptive",
    viewport: { width: 1440, height: 900 },
    dpr: 2,
    q: "",
    mobile: false,
  },
  {
    name: "phone 390×844 @3x, medium",
    viewport: { width: 390, height: 844 },
    dpr: 3,
    q: "?q=medium",
    mobile: true,
  },
];
try {
  for (const c of cases) {
    const ctx = await browser.newContext({
      viewport: c.viewport,
      deviceScaleFactor: c.dpr,
      isMobile: c.mobile,
      hasTouch: c.mobile,
    });
    const page = await ctx.newPage();
    await page.goto(`${base}/${c.q}`);
    await page.waitForFunction(() => (window as any).__blaze, null, { timeout: 60000 });
    await page.waitForTimeout(3000);
    const r = await page.evaluate(async () => {
      const w = (window as any).__blaze.world;
      const renderer = w.renderer.getContext();
      const dbg = renderer.getExtension("WEBGL_debug_renderer_info");
      const gpu = dbg ? renderer.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "?";
      const times: number[] = [];
      let last = performance.now();
      await new Promise<void>((res) => {
        const end = last + 5000;
        const f = (t: number) => {
          times.push(t - last);
          last = t;
          if (t < end) requestAnimationFrame(f);
          else res();
        };
        requestAnimationFrame(f);
      });
      times.sort((a, b) => a - b);
      const med = times[Math.floor(times.length / 2)]!;
      const p95 = times[Math.floor(times.length * 0.95)]!;
      return {
        gpu,
        frames: times.length,
        fpsAvg: Math.round(times.length / 5),
        medMs: +med.toFixed(1),
        p95Ms: +p95.toFixed(1),
        ...w.stats(),
      };
    });
    console.log(c.name, JSON.stringify(r));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
