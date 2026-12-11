// Captures a screenshot thumbnail of each live site into public/shots/<id>.jpg
// Usage: bun scripts/capture-thumbs.ts [id ...]   (no ids = all sites)
import { launch } from "./browser";
import { sites } from "../src/sites";

const browser = await launch();
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  colorScheme: "dark",
});
const only = process.argv.slice(2);
for (const s of sites.filter((x) => !only.length || only.includes(x.id))) {
  const url = s.captureUrl ?? s.url;
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `public/shots/${s.id}.jpg`, type: "jpeg", quality: 70 });
    console.log("ok", s.id, url);
  } catch (e) {
    console.log("fail", s.id, url, String(e).slice(0, 120));
  }
  await page.close();
}
await browser.close();
