import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import type Sharp from "../node_modules/sharp/lib/index.d.ts";
import { isProject, sharePages } from "../lib/portfolio-sharing";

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

type ProjectCard = {
  title: [string] | [string, string];
  subtitleSize?: number;
  size: number;
  subtitle: [string, string];
  visual: { file: string; left: number; top: number; width: number; shadow?: boolean };
};

const tour = { file: "touring/advance-demo", left: 710, top: 88, width: 1020, shadow: true };
const dashboard = { file: "real-estate/quarterly-dashboard", left: 670, top: 64, width: 757, shadow: true };
const laptop = { left: 611, top: 30, width: 828 };
const projects: Record<string, ProjectCard> = {
  dubs: {
    title: ["Dubs"], size: 130, subtitleSize: 52, subtitle: ["Reading, listening,", "and note-taking"],
    visual: { file: "dubs/read-and-listen", left: 754, top: 58, width: 382 },
  },
  writ: {
    title: ["Writ"], size: 130, subtitle: ["Audio device priorities", "for macOS"],
    visual: { file: "writ/output-priority", left: 612, top: 79, width: 548, shadow: true },
  },
  touring: {
    title: ["Tour Advancing", "System"], size: 81, subtitle: ["One show record,", "from forms to day sheet"],
    visual: tour,
  },
  "real-estate": {
    title: ["Real-Estate", "Deal Tracker"], size: 88, subtitle: ["Brokerage deals and", "quarterly performance"],
    visual: dashboard,
  },
  kickoff: {
    title: ["Campaign", "Kickoff"], size: 92, subtitle: ["Music promo setup", "in one shortcut"],
    visual: { ...laptop, file: "campaign/campaign-kickoff-poster" },
  },
  pitching: {
    title: ["Campaign", "Pitching"], size: 92, subtitle: ["Matching releases", "to playlist curators"],
    visual: { ...laptop, file: "campaign/pitch-pipeline-poster" },
  },
  reporting: {
    title: ["Campaign", "Reporting"], size: 92, subtitle: ["Playlist activity and", "curator feedback"],
    visual: { file: "campaign/reporting-dashboard", left: 624, top: 99, width: 1140, shadow: true },
  },
  "demo-touring": {
    title: ["Tour Advancing", "Demo"], size: 81, subtitle: ["Build a day sheet", "for a sample show"],
    visual: tour,
  },
  "demo-quarterly-dashboard": {
    title: ["Quarterly Pitch", "Conversion"], size: 76, subtitle: ["Explore a brokerage", "dashboard demo"],
    visual: dashboard,
  },
};

const logo = fileURLToPath(new URL("assets/sharing/wordmarque.svg", root));

async function renderProject({ title, size, subtitle, subtitleSize = 46, visual }: ProjectCard) {
  const { file, left, top, width, shadow } = visual;
  const source = fileURLToPath(new URL(`public/visuals/${file}.png`, root));
  const resized = await sharp(source).resize(width).png().toBuffer({ resolveWithObject: true });
  const cropWidth = Math.min(width, 1200 - left);
  const cropHeight = Math.min(resized.info.height, 630 - top);
  const crop = await sharp(resized.data).extract({
    left: 0, top: 0, width: cropWidth, height: cropHeight,
  }).png().toBuffer();
  const layers: Sharp.OverlayOptions[] = [];
  if (shadow) {
    const silhouette = await sharp(crop).ensureAlpha().linear([0, 0, 0, 0.13], [0, 0, 0, 0])
      .extend({ left, top, right: 1200 - left - cropWidth, bottom: 630 - top - cropHeight, background: "transparent" })
      .png().toBuffer();
    layers.push({ input: await sharp(silhouette).blur(15).png().toBuffer(), left: 0, top: 10 });
  }
  layers.push({ input: crop, left, top });
  layers.push({ input: await sharp(logo).resize(210).png().toBuffer(), left: 66, top: 54 });

  async function line(value: string, px: number, y: number, bold = false, color = "#101010") {
    const escaped = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const { data, info } = await sharp({ text: {
      text: `<span foreground="${color}">${escaped}</span>`,
      font: `Neue Haas Grotesk Display Pro ${bold ? "Bold " : ""}${px}`,
      fontfile: bold ? boldFont : fontfile, rgba: true,
    } }).png().toBuffer({ resolveWithObject: true });
    if (info.width > left - 86 || info.height > px) throw new Error(`Project card text exceeds bounds: ${value}`);
    layers.push({ input: data, left: 66, top: y });
  }

  for (const [i, text] of title.entries()) {
    await line(text, size, Math.round(320 - size * (0.73 + (title.length - i - 1) * 0.94)), true);
  }
  await line(subtitle[0], subtitleSize, 360);
  await line(subtitle[1], subtitleSize, 412);
  await line("bradleyberkman.com", 30, 550, false, "#555555");
  return sharp({ create: { width: 1200, height: 630, channels: 3, background: "#f5f5f4" } })
    .composite(layers).png().toBuffer();
}

const previewTitles: Record<string, string> = {
  "systems-consulting": "Systems optimization, custom software, and AI deployment",
  "music-practice": "Music agency operations",
};
for (const page of sharePages) {
  if (page.id === "home") {
    await sharp(logo).resize(960, 304, { fit: "contain", background: "white" }).flatten({ background: "white" })
      .extend({ top: 163, bottom: 163, left: 120, right: 120, background: "white" })
      .png().toFile(fileURLToPath(new URL("home.png", output)));
    continue;
  }
  if (isProject(page)) {
    if (!projects[page.id]) throw new Error(`Missing project artwork: ${page.id}`);
    await writeFile(new URL(`${page.id}.png`, output), await renderProject(projects[page.id]));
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
