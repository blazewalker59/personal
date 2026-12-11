import type { ThemeId } from "./sites";

/** UI-side theme info (cards, list, labels). 3D look lives in src/scene/themes.ts. */
export interface ThemeMeta {
  /** Accent used for card ribbons / label pips. */
  accent: string;
  /** Soft background tint for the card header. */
  paper: string;
  glyph: string;
  /** Short flavour line shown on the card ("the island of …"). */
  motto: string;
}

export const themeMeta: Record<ThemeId, ThemeMeta> = {
  stadium: { accent: "#e2552c", paper: "#fbe9dc", glyph: "🏟️", motto: "Floodlit stadium isle" },
  trophy: { accent: "#d9a21b", paper: "#fbf1d2", glyph: "🏆", motto: "Hall of champions" },
  "ballpark-jp": { accent: "#e0457b", paper: "#fde6ee", glyph: "⚾", motto: "Ballpark beneath the blossoms" },
  "coin-jars": { accent: "#2fae84", paper: "#dcf5ea", glyph: "🪙", motto: "The counting-house cove" },
  feast: { accent: "#c8642f", paper: "#fbe8d8", glyph: "🍲", motto: "Long-table kitchen garden" },
  library: { accent: "#3d7a4f", paper: "#e3f0e2", glyph: "📚", motto: "Scriptorium of trading cards" },
  wormhole: { accent: "#a14df0", paper: "#efe2fd", glyph: "🌀", motto: "Neon portal of books" },
  crime: { accent: "#e8c021", paper: "#ecebe6", glyph: "📡", motto: "Broadcast rock, after dark" },
  construction: { accent: "#f08a1c", paper: "#fdebd6", glyph: "🏗️", motto: "Savings-goal building site" },
  campfire: { accent: "#f0562b", paper: "#fde4da", glyph: "🔥", motto: "Campfire chatter" },
  home: { accent: "#2c5e42", paper: "#e2eee6", glyph: "🏡", motto: "The well-kept homestead" },
  mystery: { accent: "#6f7ea8", paper: "#e7eaf3", glyph: "📦", motto: "Fog-wrapped and under wraps" },
};
