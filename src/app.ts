import { defaultMood, type Mood } from "./scene/environment";
import type { Tier } from "./scene/post";
import { World } from "./scene/world";
import { UI } from "./ui/ui";

function pickTier(params: URLSearchParams): { tier: Tier; locked: boolean } {
  const q = params.get("q");
  if (q === "high" || q === "medium" || q === "low") return { tier: q, locked: true };
  const coarse = matchMedia("(pointer: coarse)").matches;
  const small = Math.min(screen.width, screen.height) < 820;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (coarse && small) return { tier: cores >= 6 ? "medium" : "low", locked: false };
  return { tier: cores >= 4 ? "high" : "medium", locked: false };
}

export function start(params: URLSearchParams) {
  const stage = document.getElementById("stage")!;
  const uiRoot = document.getElementById("ui")!;
  const rmQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = params.has("calm") || rmQuery.matches;
  const moodParam = params.get("mood");
  const mood: Mood = moodParam === "dusk" || moodParam === "day" ? moodParam : defaultMood();
  const { tier, locked } = pickTier(params);

  let ui: UI | null = null;
  const world = new World({
    container: stage,
    tier,
    lockTier: locked,
    reducedMotion: reduced,
    mood,
    ao: params.get("ao") !== "0",
    onPick: (id) => ui?.pick(id),
    onHover: (id) => ui?.hover(id),
    onInteract: () => ui?.interacted(),
  });
  ui = new UI(world, uiRoot);
  rmQuery.addEventListener("change", (e) =>
    world.setReducedMotion(e.matches || params.has("calm")),
  );
  document.documentElement.classList.add("ready");

  // Small hook for automated screenshots / debugging.
  (window as unknown as { __blaze: unknown }).__blaze = { world, ui };
}
