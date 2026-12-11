# blaze.red

An interactive, isometric **archipelago** of Blaze's sites. A brewing volcano sits at the centre and each island is one site, themed after what that app does. Built with Vite, TypeScript and vanilla three.js, and served as static assets on Cloudflare Workers.

![overview](public/og.jpg)

## Quick start

```sh
bun install
bun run dev        # http://localhost:5173
bun run check      # typecheck + lint + tests + build
```

Useful URL flags: `?view=list` (plain list), `?mood=dusk|day`, `?q=high|medium|low` (pin the quality tier), `?ao=0` (no SSAO), `?calm` (reduced motion), `?stats` (fps / draw calls overlay).

## Add an island

1. Add an entry to **`src/sites.ts`**:
   ```ts
   {
     id: "myapp",                       // also the screenshot filename
     name: "My App",
     url: "https://myapp.blaze.red",
     description: "One line, ≤140 chars.",
     theme: "library",                  // any ThemeId (see below)
     position: polar(240, 52),          // angle°, radius; volcano is at 0,0
     domainType: "blaze-subdomain",     // or "custom"
     // captureUrl: "https://myapp.<you>.workers.dev",  // optional, for screenshots before DNS exists
   }
   ```
   For `*.blaze.red` apps, the `sub("name")` helper fills in `url`, `captureUrl` and `domainType`.
2. Pick a theme. You can reuse an existing one, or add one:
   - In `src/sites.ts`, add the id to `ThemeId`.
   - In `src/scene/themes.ts`, add the 3D build. It gets a `Kit` (merged toon geometry with baked AO), a `tick()` hook for animation, and `fx()` for particles.
   - In `src/theme-meta.ts`, add the accent colour, card tint and glyph used by labels and cards.
3. Run `bun run thumbs` to capture `public/shots/<id>.jpg`. To skip the screenshot, set `thumbnail: false` and a themed tile is shown instead.
4. Run `bun test`. It checks for unique ids, https URLs, implemented themes, no overlapping islands and that screenshots exist.

Layout: the islands sit on a single ring around the volcano, 40° apart, alternating radius 37 and 41. When you add a site, re-space the ring evenly (360° ÷ count), or start a second ring further out. The camera fit (`MAP_R` in `src/scene/rig.ts`) may need to grow with it. The ocean shader supports up to 15 islands (`MAX_ISLANDS` in `src/scene/ocean.ts`).

## Editing the "about" copy

`about` in `src/sites.ts` drives the volcano card, the list header and the page's meta/OG description (`about.summary`, injected into `index.html` at build time).

## How it's built

- **Rendering:** three.js with an `OrthographicCamera` at true isometric angle (35.26°). You can pan, zoom, pinch, rotate in 90° steps (Q/E) and click an island to glide to it. There is no free orbit.
- **Look (shading, shadows, contrast):**
  - Toon materials use a 4-band ramp with short smoothstep transitions. The shadow band is zero, so dark sides are lit only by a weak, cool blue-violet hemisphere fill. Shadows shift hue instead of just going grey.
  - Silhouettes get a warm rim highlight on grazing, sun-facing faces.
  - Baked vertex AO darkens and cools crevices and the bases of props.
  - A low warm key light (27° by day, 17° at dusk) casts long PCF shadows. The shadow frustum follows the view, so it's tighter and crisper when zoomed in, and it snaps to whole texels so edges don't shimmer.
  - A `ShadowMaterial` catcher lets the islands, clouds and volcano throw shadows across the sea. The water also darkens on each island's shadow side and has a contact band at the shore.
  - Point lights warm the volcano's slopes from the lava.
  - Post-processing: half-res GTAO (high tier only), bloom on emissives, tilt-shift, then saturation and contrast. ACES tone mapping, plus a CSS vignette that applies on every tier.
- **Performance:**
  - Each island merges into 1–2 draw calls.
  - Particles are animated entirely on the GPU; smoke and lava bombs are instanced.
  - DPR is capped.
  - Quality tiers: **high** has GTAO, tilt-shift, 2× MSAA, bloom and 2k shadows. **Medium** has bloom and 2k shadows. **Low** has no post-processing and 1k shadows.
  - Every tier keeps the toon bands, baked AO and shadows.
  - A governor watches the median frame time. If it goes over 20 ms, it drops SSAO first, then steps down a tier.
  - three.js is code-split, so the HTML list paints before WebGL loads.
- **Accessibility:**
  - The "Sea chart" is a real list of buttons. Tab focus highlights each island, and Enter opens its card. Arrow keys pan, +/- zoom, Q/E rotate, H resets the view, M toggles dusk, Esc closes the card.
  - A polite live region announces what opened.
  - `prefers-reduced-motion` turns off particles, wind, camera glides and auto-eruptions.
  - With no WebGL or no JS, visitors get a static list that is baked into `index.html` at build time (good for SEO too).

## Deploy (Cloudflare Workers static assets)

```sh
bunx wrangler login
bun run deploy            # vite build && wrangler deploy  →  blaze-red.<subdomain>.workers.dev
```

Then, in `wrangler.toml`, uncomment `routes` for `blaze.red` and `www.blaze.red` (both `custom_domain = true`) and deploy again. Wrangler attaches the custom domains on the `blaze.red` zone.

### Mapping the app subdomains

Island links point to `https://<app>.blaze.red` for dreamteam, tome, bookworm, crimeweb and homefolio. In each app's own `wrangler.toml`/dashboard, add:

```toml
routes = [{ pattern = "<app>.blaze.red", custom_domain = true }]
```

Also check each app's OAuth redirect URIs and allowed origins (Google sign-in, cookies) for the new hostname. Until then, the links will 404.

## Scripts

| script                 | what                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------- |
| `bun run thumbs`       | screenshot each live site → `public/shots/`                                         |
| `bun run shots [dir]`  | render QA/marketing screenshots of the built site (headless Chromium + SwiftShader) |
| `bun scripts/perf.ts`  | rough fps probe on the local GPU                                                    |
| `bun scripts/icons.ts` | rasterise `public/favicon.svg` into PNG icons                                       |

The Playwright scripts use `PLAYWRIGHT_CHROMIUM` if it's set, then a cached Chrome for Testing if one exists, and otherwise run `bunx playwright install chromium`.

## Credits

- Everything in the scene is procedural geometry written for this project. No third-party models, textures or art.
- Fonts: [Fredoka](https://github.com/hafontia-zz/Fredoka) and [Nunito](https://github.com/googlefonts/nunito) (SIL Open Font License 1.1), via Fontsource.
- [three.js](https://threejs.org) (MIT).
- Site thumbnails are screenshots of the respective public landing pages.

## License

No license has been chosen yet, so all rights are reserved by default. If you add one, MIT would suit the code; the site copy and screenshots may deserve different terms.
