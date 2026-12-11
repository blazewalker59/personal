import { about, sites, type Site } from "./sites.ts";
import { themeMeta } from "./theme-meta.ts";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const hostOf = (url: string) => new URL(url).host;

/** Thumbnail markup: screenshot if we have one, otherwise a themed illustration tile. */
export function thumbHtml(site: Site, lazy = true): string {
  const meta = themeMeta[site.theme];
  if (site.thumbnail === false) {
    return `<div class="thumb thumb--art" style="--a:${meta.accent};--b:${meta.paper}" aria-hidden="true"><span>${meta.glyph}</span></div>`;
  }
  return `<img class="thumb" src="/shots/${esc(site.id)}.jpg" alt="Screenshot of ${esc(site.name)}" width="640" height="400"${lazy ? ' loading="lazy" decoding="async"' : ""}>`;
}

export function siteCardHtml(site: Site): string {
  const meta = themeMeta[site.theme];
  const tags = site.tags.map((t) => `<li>${esc(t)}</li>`).join("");
  return `<li class="site" style="--accent:${meta.accent}">
  <a class="site__link" href="${esc(site.url)}" rel="noopener">
    ${thumbHtml(site)}
    <span class="site__body">
      <span class="site__name"><span class="site__glyph" aria-hidden="true">${meta.glyph}</span>${esc(site.name)}</span>
      <span class="site__desc">${esc(site.description)}</span>
      <span class="site__host">${esc(hostOf(site.url))}${site.private ? ' <span class="badge">sign-in</span>' : ""}</span>
    </span>
  </a>
  <ul class="tags" aria-label="Tags">${tags}</ul>
</li>`;
}

/** The full no-WebGL / no-JS / list-view page section. */
export function listHtml(): string {
  return `<section class="list" id="list" aria-labelledby="list-title">
  <header class="list__head">
    <h1 id="list-title"><span class="wordmark">blaze<span>.red</span></span></h1>
    <p class="list__lede">${esc(about.title)}</p>
${about.paragraphs.map((p) => `    <p class="list__sub">${esc(p)}</p>`).join("\n")}
  </header>
  <ul class="sites">
${sites.map(siteCardHtml).join("\n")}
  </ul>
</section>`;
}
