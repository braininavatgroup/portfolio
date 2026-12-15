/**
 * What the studio needs from the machine, and what to say when it is missing.
 *
 * The studio itself — the page, the preview, the painted backgrounds — needs
 * nothing but this repository. Rendering a video needs ffmpeg and a browser,
 * and the falling-map background needs a film that lives in another repository.
 * Each of those is checked before any work starts, so a fresh machine is told
 * what to install rather than shown a spawn error twenty seconds in.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Runs a command and resolves true when it exits cleanly. */
function answers(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "ignore" });
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
}

export async function hasFfmpeg() {
  return answers("ffmpeg", ["-version"]);
}

export const ffmpegAdvice =
  "ffmpeg is not on this machine, and the studio needs it to write a video. " +
  "Install it with `brew install ffmpeg`, then run this again.";

/** The Playwright version CI installs and bootstrap-worktree.sh installs; one file both read. */
export function pinnedPlaywrightVersion(
  file = new URL("../../.playwright-version", import.meta.url),
) {
  try {
    return readFileSync(file, "utf8").trim() || null;
  } catch {
    // allow-default: without a readable .playwright-version there is no pinned copy to prefer; loadPlaywright still tries every other copy (test: scripts/clip-studio/spec.test.mjs)
    return null;
  }
}

function moduleVersion(module) {
  try {
    return JSON.parse(readFileSync(path.join(module, "package.json"), "utf8")).version;
  } catch {
    // allow-default: a copy whose package.json cannot be read is not taken as the pinned version; it is still tried later as an ordinary npx copy (test: scripts/clip-studio/spec.test.mjs)
    return null;
  }
}

/** Copies npx has already unpacked, newest first. Often the only ones with browsers. */
export function npxPlaywrightModules(home = process.env.HOME ?? "") {
  const root = path.join(home, ".npm/_npx");
  try {
    return readdirSync(root)
      .map((entry) => path.join(root, entry, "node_modules/playwright"))
      .filter((module) => existsSync(module))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  } catch {
    // allow-default: no npx cache directory means no npx copies; the other candidates are still tried and loadPlaywright throws setup advice if none loads (test: scripts/clip-studio/spec.test.mjs)
    return [];
  }
}

/**
 * Playwright, from wherever this machine has one: an explicit module, a
 * project-local install, the copy npx unpacked at the pinned version (the one
 * whose browser the setup installs, which a stale global copy must not shadow),
 * the global one, or any other copy npx unpacked.
 */
export function loadPlaywright(
  require = createRequire(import.meta.url),
  pinned = pinnedPlaywrightVersion(),
) {
  const home = process.env.HOME ?? "",
    npx = npxPlaywrightModules(home),
    candidates = [
      process.env.PLAYWRIGHT_MODULE,
      "playwright",
      ...npx.filter((module) => pinned && moduleVersion(module) === pinned),
      path.join(home, ".npm-global/lib/node_modules/playwright"),
      ...npx,
    ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      // Try the next resolution path.
    }
  }
  throw new Error(playwrightAdvice);
}

export const playwrightAdvice =
  "Playwright is not on this machine, and the studio renders frames through it. " +
  "Run `npm run clip:setup` to install it and its browser, or set " +
  "PLAYWRIGHT_MODULE to a copy you already have.";

/**
 * A Playwright package pins one browser build, and the shared cache may hold a
 * different one, installed by another tool. Rather than fail, the runner points
 * the launch at the newest cached headless shell.
 */
export function cachedBrowser(home = process.env.HOME ?? "") {
  const root = path.join(home, "Library/Caches/ms-playwright"),
    shells = [
      ["chromium_headless_shell-", "chrome-headless-shell-mac-arm64/chrome-headless-shell"],
      [
        "chromium-",
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      ],
    ];
  try {
    const builds = readdirSync(root);
    for (const [prefix, suffix] of shells) {
      const match = builds
        .filter((entry) => entry.startsWith(prefix))
        .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)))[0];
      if (!match) continue;
      const executable = path.join(root, match, suffix);
      if (existsSync(executable)) return executable;
    }
  } catch {
    // Fall through to Playwright's own resolution.
  }
  return null;
}

/**
 * Checks everything a render needs before it starts. Throws one message naming
 * what to do, rather than failing part-way through. The checks are injectable
 * so both outcomes can be exercised on a machine that has the tools, or has
 * neither.
 */
export async function assertRenderTools({
  ffmpeg = hasFfmpeg,
  playwright = loadPlaywright,
} = {}) {
  if (!(await ffmpeg())) throw new Error(ffmpegAdvice);
  playwright();
}
