import { chromium } from "playwright";
import { homedir } from "node:os";
import { existsSync } from "node:fs";

/** Launch headless Chromium with software WebGL. Honors PLAYWRIGHT_CHROMIUM, else uses Playwright's default. */
export async function launch() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM,
    `${homedir()}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`,
  ].filter(Boolean) as string[];
  const executablePath = candidates.find((p) => existsSync(p));
  return chromium.launch({
    executablePath,
    args: [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--enable-webgl",
    ],
  });
}
