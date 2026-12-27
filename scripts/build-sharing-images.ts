import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import type Sharp from "../node_modules/sharp/lib/index.d.ts";
import { sharePages } from "../lib/portfolio-sharing";

// sharp 0.35 omits its declarations from the package export map.
const require = createRequire(import.meta.url);
const sharp: typeof Sharp = require("sharp");
const { renderCard } = require("./vendor/social-preview.mjs");

const root = new URL("../", import.meta.url);
// Shared brand palette used in Bradley's approved editorial option A.
const paper = "#fafafa";
const ink = "#0c0c0d";
const muted = "#65656a";
const accent = "#5533ff";
const fontfile = fileURLToPath(new URL("assets/sharing/NeueHaasDisplayRoman.ttf", root));
const boldFont = fileURLToPath(new URL("assets/sharing/NeueHaasDisplayBold.ttf", root));

const output = new URL("public/sharing/", root);
await mkdir(output, { recursive: true });

const icon = fileURLToPath(new URL("public/bradley-b.svg", root));
for (const size of [16, 32]) {
  await sharp(icon).resize(size, size).png().toFile(fileURLToPath(new URL(`b-${size}.png`, output)));
}
await sharp(icon).resize(132, 132).flatten({ background: "white" })
  .extend({ top: 24, bottom: 24, left: 24, right: 24, background: "white" })
  .png().toFile(fileURLToPath(new URL("apple-touch-icon.png", output)));

const previewTitles: Record<string, string> = {
  "touring": "Tour advancing and artist management",
  "kickoff": "Campaign setup and client onboarding",
  "systems-consulting": "Systems optimization, custom software, and AI deployment",
  "music-practice": "Music agency operations",
  "real-estate": "Real-estate deal tracking and reporting",
  "dubs": "Reading, listening, and note-taking",
  "reporting": "Campaign reporting",
  "demo-touring": "Tour advancing and artist management",
  "demo-quarterly-dashboard": "Real-estate deal tracking and reporting"
};
for (const page of sharePages) {
  if (page.id === "home") {
    const logo = fileURLToPath(new URL("assets/sharing/wordmarque.svg", root));
    await sharp(logo).resize(960, 304, { fit: "contain", background: "white" }).flatten({ background: "white" })
      .extend({ top: 163, bottom: 163, left: 120, right: 120, background: "white" })
      .png().toFile(fileURLToPath(new URL("home.png", output)));
    continue;
  }
  const title = (previewTitles[page.id] ?? page.title).replace(/\.$/, "");
  const image = await renderCard(sharp, {
    title, category: page.kind, domain: "bradleyberkman.com", identity: "Bradley Berkman",
    romanFont: fontfile, boldFont, paper, ink, muted, accent,
  });
  await writeFile(new URL(`public/sharing/${page.id}.png`, root), image);
}
console.log(`Generated ${sharePages.length} sharing images.`);
