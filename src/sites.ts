/**
 * The archipelago is fully data-driven: every island is one entry here.
 * To add a site: append an entry, pick (or add) a `theme` in src/scene/themes.ts,
 * choose a free spot on the map (`position`, in world units; the volcano sits at 0,0),
 * then run `bun run thumbs` to capture its screenshot.
 */

export type DomainType = "custom" | "blaze-subdomain";

export type ThemeId =
  | "stadium"
  | "trophy"
  | "ballpark-jp"
  | "coin-jars"
  | "feast"
  | "library"
  | "wormhole"
  | "crime"
  | "construction"
  | "campfire"
  | "home"
  | "mystery";

export interface Site {
  /** Stable slug; also the screenshot filename (public/shots/<id>.jpg). */
  id: string;
  name: string;
  url: string;
  /** One line, shown on the card. */
  description: string;
  theme: ThemeId;
  /** Island centre on the ocean plane: [x, z]. Volcano is at [0, 0]. */
  position: [number, number];
  /** Island radius-ish scale (1 = default). */
  size?: number;
  tags: string[];
  domainType: DomainType;
  /** Optional URL used for screenshot capture if different from `url` (e.g. before DNS mapping). */
  captureUrl?: string;
  /** True if the site is sign-in / invite-only. */
  private?: boolean;
  /** Set false when there's no meaningful public page to screenshot (a themed tile is shown instead). */
  thumbnail?: boolean;
}

const WORKERS = "blazewalker59.workers.dev";
const sub = (name: string) => ({
  url: `https://${name}.blaze.red`,
  captureUrl: `https://${name}.${WORKERS}`,
  domainType: "blaze-subdomain" as const,
});

/** Polar helper so the layout stays balanced: angle in degrees, radius in world units. */
export const polar = (deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [Math.round(Math.cos(a) * r * 10) / 10, Math.round(Math.sin(a) * r * 10) / 10];
};

export const sites: Site[] = [
  // ── Inner ring: custom domains ──────────────────────────────────────────
  {
    id: "sportsline",
    name: "Sportsline",
    url: "https://sportsline.dev",
    description: "Live play-by-play across MLB, NBA, NFL, NHL and college — with predictions and fantasy in one feed.",
    theme: "stadium",
    position: polar(-90, 30),
    size: 1.15,
    tags: ["sports", "live", "predictions", "mac app"],
    domainType: "custom",
  },
  {
    id: "dreamteam",
    name: "Dream Team",
    url: "https://dreamteamfs.com",
    description: "Fantasy analytics for ESPN basketball, baseball and football leagues: matchups, standings, scouting, drafts.",
    theme: "trophy",
    position: polar(-30, 30),
    tags: ["fantasy", "analytics", "ESPN"],
    domainType: "custom",
  },
  {
    id: "npball",
    name: "npball",
    url: "https://npball.com",
    description: "Nippon Professional Baseball in English — scores, standings, translated news and daily pick 'em.",
    theme: "ballpark-jp",
    position: polar(30, 30),
    tags: ["baseball", "NPB", "Japan", "pick 'em"],
    domainType: "custom",
  },
  {
    id: "budgy",
    name: "Budgy",
    url: "https://budgy.bid",
    description: "A shared household budget: see your spending, plan for bills and track balances together.",
    theme: "coin-jars",
    position: polar(90, 30),
    tags: ["finance", "household", "budget"],
    domainType: "custom",
  },
  {
    id: "dinnertable",
    name: "dinnertable",
    url: "https://dinnertable.cc",
    description: "The family recipe shelf — recipes worth keeping, from our kitchen to yours.",
    theme: "feast",
    position: polar(150, 30),
    tags: ["recipes", "family"],
    domainType: "custom",
    private: true,
  },
  {
    id: "tome",
    name: "Tome",
    description: "Read. Collect. Share. Your reading life as a trading-card collection — log books, rip packs, build your own.",
    theme: "library",
    position: polar(210, 30),
    tags: ["books", "collecting", "social"],
    ...sub("tome"),
  },
  // ── Outer ring: blaze.red subdomains ────────────────────────────────────
  {
    id: "bookworm",
    name: "Bookworm",
    description: "Fly through a neon wormhole of books: the ones I've read, and suggestions from the genres I love.",
    theme: "wormhole",
    position: polar(-120, 52),
    tags: ["books", "3D", "personal"],
    ...sub("bookworm"),
  },
  {
    id: "crimeweb",
    name: "CrimeWeb",
    description: "What the true crime programs just aired — and whether each case has been covered before.",
    theme: "crime",
    position: polar(-60, 52),
    tags: ["true crime", "TV", "invite-only"],
    private: true,
    ...sub("crimeweb"),
  },
  {
    id: "pplanner",
    name: "pplanner",
    description: "Forecast planning for large purchases. When can we actually afford it?",
    theme: "construction",
    position: polar(0, 52),
    tags: ["finance", "forecasting", "household"],
    private: true,
    ...sub("pplanner"),
  },
  {
    id: "ember",
    name: "Ember",
    description: "A real-time group chat that runs entirely on Cloudflare — rooms, DMs and @mentions.",
    theme: "campfire",
    position: polar(60, 52),
    tags: ["chat", "real-time", "PWA"],
    ...sub("ember"),
  },
  {
    id: "homefolio",
    name: "Homefolio",
    description: "Keep records on the house you live in.",
    theme: "home",
    position: polar(120, 52),
    tags: ["home", "records"],
    private: true,
    ...sub("homefolio"),
  },
  {
    id: "doco",
    name: "doco",
    // TODO(blaze): doco is fully behind auth (401), so its purpose couldn't be verified. Edit this copy.
    description: "A private project, still under wraps.",
    theme: "mystery",
    position: polar(180, 52),
    tags: ["private"],
    private: true,
    thumbnail: false,
    ...sub("doco"),
  },
];

/** The volcano's "about" copy. TODO(blaze): replace with your own words. */
export const about = {
  title: "Blaze Walker",
  tagline: "I build things on the web.",
  body: "Each island in this archipelago is something I've made and run on Cloudflare. Click one to visit. (TODO: replace with your own short bio.)",
  links: [] as { label: string; url: string }[],
};
