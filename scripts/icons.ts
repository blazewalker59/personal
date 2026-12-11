// Rasterises public/favicon.svg (hand-drawn volcano) into every app icon. Usage: bun run icons
//
//   favicon.ico            16/32/48 (detail-free variant, art enlarged)
//   favicon-32.png         32 (same variant)
//   apple-touch-icon.png   180, full-bleed (iOS applies its own mask)
//   icon-192.png, icon-512.png   rounded tile, manifest "any"
//   icon-maskable-512.png  full-bleed, art scaled into the 80% safe zone
//
// Hooks in the SVG: <rect id="tile" rx> (background), <g id="art"> (everything on it),
// class="detail" (fine detail dropped at favicon sizes).
import { launch } from "./browser";

const source = await Bun.file("public/favicon.svg").text();

const fullBleed = (svg: string) => svg.replace(/(<rect id="tile"[^>]*?)\s+rx="[\d.]+"/, "$1");
const scaleArt = (svg: string, k: number) =>
  svg.replace(
    '<g id="art">',
    `<g id="art" transform="translate(256 256) scale(${k}) translate(-256 -256)">`,
  );
const small = (svg: string) =>
  scaleArt(
    svg
      .replace(/<g class="detail">[\s\S]*?<\/g>/g, "")
      .replace(/<(\w+) class="detail"[^>]*\/>/g, ""),
    1.1,
  );

const browser = await launch();
async function png(svg: string, size: number): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`,
  );
  const buf = await page.screenshot({ omitBackground: true });
  await page.close();
  return buf;
}

/** ICO container with PNG payloads. */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size, e);
    head.writeUInt8(size, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((im) => im.data)]);
}

const write = async (name: string, data: Buffer) => {
  await Bun.write(`public/${name}`, data);
  console.log(`wrote public/${name}`);
};

const [i16, i32, i48] = await Promise.all([16, 32, 48].map((size) => png(small(source), size)));
await write(
  "favicon.ico",
  ico([
    { size: 16, data: i16! },
    { size: 32, data: i32! },
    { size: 48, data: i48! },
  ]),
);
await write("favicon-32.png", i32!);
await write("apple-touch-icon.png", await png(fullBleed(source), 180));
await write("icon-192.png", await png(source, 192));
await write("icon-512.png", await png(source, 512));
await write("icon-maskable-512.png", await png(scaleArt(fullBleed(source), 0.8), 512));
await browser.close();
