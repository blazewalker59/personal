// Rasterises public/favicon.svg into PNG icons. Usage: bun scripts/icons.ts
import { launch } from "./browser";
const svg = await Bun.file("public/favicon.svg").text();
const browser = await launch();
for (const [name, size] of [["favicon-32.png", 32], ["apple-touch-icon.png", 180], ["icon-512.png", 512]] as const) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`);
  await page.screenshot({ path: `public/${name}`, omitBackground: true });
  await page.close();
}
await browser.close();
