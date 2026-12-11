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
  | "home";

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
  // One staggered ring around the volcano: 40° apart, alternating radius 37 / 41 for an organic, gap-free orbit.
  // Rotated so no island sits directly behind the volcano (screen-up is 225°) or directly in front of it (45°).
  {
    id: "sportsline",
    name: "Sportsline",
    url: "https://sportsline.dev",
    description: "Live play-by-play across MLB, NBA, NFL, NHL and college — with predictions and fantasy in one feed.",
    theme: "stadium",
    position: polar(-70, 37),
    size: 1.15,
    tags: ["sports", "live", "predictions", "mac app"],
    domainType: "custom",
  },
  {
    id: "crimeweb",
    name: "CrimeWeb",
    description: "What the true crime programs just aired — and whether each case has been covered before.",
    theme: "crime",
    position: polar(-30, 41),
    tags: ["true crime", "TV", "invite-only"],
    private: true,
    url: "https://crimeweb.blaze.red",
    domainType: "blaze-subdomain",
  },
  {
    id: "dreamteam",
    name: "Dream Team",
    url: "https://dreamteam.blaze.red",
    description: "Fantasy analytics for ESPN basketball, baseball and football leagues: matchups, standings, scouting, drafts.",
    theme: "trophy",
    position: polar(10, 37),
    tags: ["fantasy", "analytics", "ESPN"],
    domainType: "blaze-subdomain",
  },
  {
    id: "npball",
    name: "npball",
    url: "https://npball.com",
    description: "Nippon Professional Baseball in English — scores, standings, translated news and daily pick 'em.",
    theme: "ballpark-jp",
    position: polar(50, 41),
    tags: ["baseball", "NPB", "Japan", "pick 'em"],
    domainType: "custom",
  },
  {
    id: "budgy",
    name: "Budgy",
    url: "https://budgy.bid",
    description: "A shared household budget: see your spending, plan for bills and track balances together.",
    theme: "coin-jars",
    position: polar(90, 37),
    tags: ["finance", "household", "budget"],
    domainType: "custom",
  },
  {
    id: "homefolio",
    name: "Homefolio",
    description: "Keep records on the house you live in.",
    theme: "home",
    position: polar(130, 41),
    tags: ["home", "records"],
    private: true,
    ...sub("homefolio"),
  },
  {
    id: "dinnertable",
    name: "dinnertable",
    url: "https://dinnertable.cc",
    description: "The family recipe shelf: save the dishes that taste like home, share them at the table, and cook in stove mode.",
    theme: "feast",
    position: polar(170, 37),
    tags: ["recipes", "family"],
    domainType: "custom",
    private: true,
  },
  {
    id: "tome",
    name: "Tome",
    description: "Read. Collect. Share. Your reading life as a trading-card collection — log books, rip packs, build your own.",
    theme: "library",
    position: polar(210, 41),
    tags: ["books", "collecting", "social"],
    ...sub("tome"),
  },
  {
    id: "bookworm",
    name: "Bookworm",
    description: "Fly through a neon wormhole of books: the ones I've read, and suggestions from the genres I love.",
    theme: "wormhole",
    position: polar(250, 37),
    tags: ["books", "3D", "personal"],
    ...sub("bookworm"),
  },
];

/** The volcano's "about" card (and the list header / meta description). Blaze's own words. */
export const about = {
  title: "Hi, I'm Blaze",
  paragraphs: [
    "For the past 18 months, I've been chasing every idea I've had and building them with AI. I've been writing software for 15 years, and I've never had more fun building than I have these last couple of years. The only limit now is my imagination.",
    "I've explored everything from sports to food to books and TV, and built things I genuinely love to use. This archipelago is a showcase of all of it.",
    "Even building this site has been a blast, and an expression of who I am.",
  ],
  /** Short form for meta/OG descriptions. */
  summary: "An archipelago of things I've built: sports, food, books and TV, made with AI and a lot of fun.",
  links: [] as { label: string; url: string }[],
};
