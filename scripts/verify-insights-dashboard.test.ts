// Owns: the pure decisions inside the managed dashboard browser check —
// argument parsing, the run-scoped output path, the Clarity anchor
// allowlist, section order, the own-file-only request rule, and the phone
// overflow and minimum text-size thresholds. The browser run itself is proven
// by running the script, not here. Retire with the HTML dashboard.
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  ALLOWED_LINK_PREFIXES,
  SCENARIOS,
  SECTION_HEADINGS,
  acquireSlot,
  anchorFailures,
  defaultOutputDir,
  gitHead,
  headingOrderFailure,
  isAllowedHref,
  SCHEDULED_DASHBOARD_URL,
  layoutFailures,
  main,
  parseArguments,
  runIdFor,
  unexpectedRequests,
} from "./verify-insights-dashboard.mjs";

describe("parseArguments", () => {
  it("reads --file and --output in either form", () => {
    expect(parseArguments(["--file", "a.html", "--output=out"])).toEqual({
      file: "a.html",
      output: "out",
      help: false,
    });
    expect(parseArguments(["--file=a.html"])).toMatchObject({ file: "a.html", output: null });
  });

  it("requires a file and rejects unknown or valueless flags", () => {
    expect(() => parseArguments([])).toThrow(/--file is required/);
    expect(() => parseArguments(["--file"])).toThrow(/--file needs a value/);
    expect(() => parseArguments(["--file", "--output", "x"])).toThrow(/--file needs a value/);
    expect(() => parseArguments(["--file", "a.html", "--url", "x"])).toThrow(/Unknown argument/);
  });

  it("allows --help without a file", () => {
    expect(parseArguments(["--help"]).help).toBe(true);
  });
});

describe("output location", () => {
  it("scopes each run under the workspace's biv-421 verification directory", () => {
    const runId = runIdFor(new Date("2026-09-11T16:40:05.123Z"));
    expect(runId).toBe("2026-09-11T16-40-05-123Z");
    expect(defaultOutputDir("/repo", runId)).toBe(
      path.join("/repo", ".context", "verification", "biv-421", runId),
    );
  });
});

describe("anchor allowlist", () => {
  const good = {
    href: `${ALLOWED_LINK_PREFIXES[0]}impressions`,
    target: "_blank",
    rel: "noreferrer",
  };

  it("accepts Clarity links that open a new tab without a referrer", () => {
    expect(anchorFailures(good)).toEqual([]);
    expect(anchorFailures({ ...good, rel: "noopener NoReferrer" })).toEqual([]);
  });

  it("rejects look-alike hosts, other Clarity projects, relative, and script links", () => {
    for (const href of [
      "https://clarity.microsoft.com/projects/view/otherproj/",
      "https://clarity.microsoft.com.evil.test/projects/view/yatoiqtrjm/",
      "https://airtable.com/appOTHER/",
      "http://airtable.com/app0LM9NfGL4ZHi3j/",
      "#top",
      "javascript:alert(1)",
      `${SCHEDULED_DASHBOARD_URL}runs/history.jsonl`,
      "http://insights.braininavat.dance/",
      null,
    ]) {
      expect(isAllowedHref(href)).toBe(false);
    }
  });

  it("allows the scheduled dashboard's root and nothing else on that host", () => {
    expect(SCHEDULED_DASHBOARD_URL).toBe("https://insights.braininavat.dance/");
    expect(isAllowedHref(SCHEDULED_DASHBOARD_URL)).toBe(true);
  });

  it("reports a missing target or noreferrer", () => {
    expect(anchorFailures({ ...good, target: null })).toEqual([expect.stringMatching(/not _blank/)]);
    expect(anchorFailures({ ...good, rel: "noopener" })).toEqual([expect.stringMatching(/lacks noreferrer/)]);
  });
});

describe("section order", () => {
  it("passes when the seven sections appear in order among other headings", () => {
    expect(headingOrderFailure(["Summary", ...SECTION_HEADINGS])).toBeNull();
  });

  it("names the first section that is missing or out of order", () => {
    const swapped = [...SECTION_HEADINGS];
    [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
    expect(headingOrderFailure(swapped)).toMatch(/first missing "Content resonance"/);
    expect(headingOrderFailure(SECTION_HEADINGS.slice(0, 7))).toMatch(/first missing "Diagnostics"/);
  });
});

describe("requests", () => {
  it("allows only the dashboard file itself", () => {
    const file = "file:///tmp/dashboard.html";
    expect(unexpectedRequests([file, file], file)).toEqual([]);
    expect(unexpectedRequests([file, "https://fonts.example/a.css"], file)).toEqual(["https://fonts.example/a.css"]);
  });
});

describe("layout thresholds", () => {
  const fits = { viewportWidth: 390, scrollWidth: 391, clientWidth: 390, smallText: [] };

  it("tolerates one pixel of rounding at phone width", () => {
    expect(layoutFailures(fits, "open")).toEqual([]);
  });

  it("flags phone overflow but not desktop scroll width", () => {
    expect(layoutFailures({ ...fits, scrollWidth: 520 }, "open")).toEqual([
      expect.stringMatching(/overflows horizontally/),
    ]);
    expect(layoutFailures({ ...fits, viewportWidth: 1440, clientWidth: 1440, scrollWidth: 1600 }, "open")).toEqual(
      [],
    );
  });

  it("reports each element whose text renders below the minimum", () => {
    expect(
      layoutFailures({ ...fits, smallText: [{ selector: "span.note", px: 10, text: "tiny" }] }, "closed"),
    ).toEqual([expect.stringMatching(/span\.note renders text at 10px/)]);
  });
});

describe("scenarios", () => {
  it("covers desktop and phone in light and dark, light before dark at each width", () => {
    expect(SCENARIOS.map((scenario) => [scenario.viewport.width, scenario.colorScheme])).toEqual([
      [1440, "light"],
      [1440, "dark"],
      [390, "light"],
      [390, "dark"],
    ]);
  });
});

describe("browser slot", () => {
  it("leaves a slot alone while its owner is alive under another user", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "verify-slot-"));
    // Signalling a live process owned by another user fails with EPERM.
    const kill = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
    });
    try {
      await mkdir(path.join(root, "slot-0"));
      await writeFile(path.join(root, "slot-0", "owner"), "4242");
      await expect(acquireSlot({ root, slots: 1, waitMs: 300 })).rejects.toThrow(/No browser slot free/);
      expect((await stat(path.join(root, "slot-0", "owner"))).isFile()).toBe(true);
    } finally {
      kill.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });
});

// BIV-2274: the evidence records the commit it checked, or null outside a git
// checkout, never a guess; and a target that cannot be read is refused with
// its cause before any browser starts.
describe("evidence inputs that cannot be read", () => {
  it("records the commit in a checkout and null outside one", async () => {
    expect(gitHead()).toMatch(/^[0-9a-f]{40}$/u);
    const outside = await mkdtemp(path.join(os.tmpdir(), "verify-insights-no-git-"));
    try {
      expect(gitHead(outside)).toBeNull();
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("refuses a target that cannot be read, with its cause, or that is not a file", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "verify-insights-target-"));
    try {
      const missing = path.join(root, "dashboard.html");
      await expect(main(["--file", missing])).rejects.toMatchObject({
        message: `Not a file: ${missing}`,
        cause: { code: "ENOENT" },
      });
      await expect(main(["--file", root])).rejects.toThrow(`Not a file: ${root}`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
