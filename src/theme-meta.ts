import type { ThemeId } from "./sites";

/** UI-side theme info (cards, list, labels). 3D look lives in src/scene/themes.ts. */
export interface ThemeMeta {
  /** Accent used for card ribbons / label pips. */
  accent: string;
  /** Soft background tint for the card header. */
  paper: string;
  glyph: string;
}

export const themeMeta: Record<ThemeId, ThemeMeta> = {
  stadium: { accent: "#e2552c", paper: "#fbe9dc", glyph: "🏟️" },
  trophy: { accent: "#d9a21b", paper: "#fbf1d2", glyph: "🏆" },
  "ballpark-jp": { accent: "#e0457b", paper: "#fde6ee", glyph: "⚾" },
  "coin-jars": { accent: "#2fae84", paper: "#dcf5ea", glyph: "🪙" },
  feast: { accent: "#c8642f", paper: "#fbe8d8", glyph: "🍲" },
  library: { accent: "#3d7a4f", paper: "#e3f0e2", glyph: "📚" },
  wormhole: { accent: "#a14df0", paper: "#efe2fd", glyph: "🌀" },
  crime: { accent: "#e8c021", paper: "#ecebe6", glyph: "📡" },
  home: { accent: "#2c5e42", paper: "#e2eee6", glyph: "🏡" },
};
