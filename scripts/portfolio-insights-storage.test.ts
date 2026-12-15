// Owns last-known-good source state, private file permissions, atomic
// replacement, and the 180-day raw-event deletion boundary. Retire these
// checks when local insight snapshots are removed.
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ensurePrivateDirectory,
  pruneRawSnapshots,
  rawEventsFileName,
  readHistory,
  readLatestRawEvents,
  readSourceSnapshot,
  resolveSourceResult,
  writePrivateFile,
  writeRawEvents,
  writeSourceConfigurationError,
  writeSourceSnapshot,
} from "./portfolio-insights-storage.mjs";

const mode = async (path: string) => (await stat(path)).mode & 0o777;

let root: string;
let directory: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portfolio-insights-storage-"));
  directory = join(root, "insights");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

// Owns: the last-known-good event-level read is the newest raw file still
// inside retention, so an expired journey never reappears as stale data.
describe("latest raw events", () => {
  it("returns the newest readable raw file inside retention", async () => {
    await writeRawEvents(directory, [{ step: 1 }], "2026-09-09T07:10:00.000Z");
    await writeRawEvents(directory, [{ step: 2 }], "2026-09-10T07:10:00.000Z");
    await writeFile(join(directory, rawEventsFileName("2026-09-11T07:10:00.000Z")), "{torn");

    expect(await readLatestRawEvents(directory, "2026-09-11T08:00:00.000Z")).toEqual({
      capturedAt: "2026-09-10T07:10:00.000Z",
      events: [{ step: 2 }],
    });
  });

  it("answers null when every raw file has expired or none exists", async () => {
    await writeRawEvents(directory, [{ step: 1 }], "2026-01-01T00:00:00.000Z");
    expect(await readLatestRawEvents(directory, "2026-09-11T00:00:00.000Z")).toBeNull();
    expect(await readLatestRawEvents(join(root, "missing"), "2026-09-11T00:00:00.000Z")).toBeNull();
  });

  it("keeps the row-cap flag with the rows", async () => {
    await writeRawEvents(directory, [{ step: 1 }], "2026-09-10T07:10:00.000Z", { truncated: true });
    expect(await readLatestRawEvents(directory, "2026-09-11T00:00:00.000Z")).toEqual({
      capturedAt: "2026-09-10T07:10:00.000Z",
      events: [{ step: 1 }],
      truncated: true,
    });
  });
});

// Owns: the 180-day promise covers every event, not just the capture time. A
// raw file ages from the start of the window it covers (capture time for
// legacy files), and no event older than 180 days is ever read back.
describe("window-based raw retention", () => {
  const DAY = 86_400_000;
  const now = "2026-09-11T00:00:00.000Z";
  const daysAgo = (days: number) => new Date(Date.parse(now) - days * DAY).toISOString();

  it("prunes and never reads a file whose window began more than 180 days ago", async () => {
    const windowStart = daysAgo(181);
    await writeRawEvents(directory, [{ timestamp: windowStart, action: "entry" }], daysAgo(175), { windowStart });

    expect(await readLatestRawEvents(directory, now)).toBeNull();
    expect(await pruneRawSnapshots(directory, now)).toEqual([join(directory, rawEventsFileName(daysAgo(175)))]);
  });

  it("keeps a file whose window began inside retention", async () => {
    await writeRawEvents(directory, [{ timestamp: daysAgo(179), action: "entry" }], daysAgo(173), { windowStart: daysAgo(179) });

    expect(await pruneRawSnapshots(directory, now)).toEqual([]);
    expect((await readLatestRawEvents(directory, now))?.events).toHaveLength(1);
  });

  it("still prunes a legacy file without windowStart by its capture time", async () => {
    await writeRawEvents(directory, [], daysAgo(181));
    await writeRawEvents(directory, [], daysAgo(179));

    expect(await pruneRawSnapshots(directory, now)).toEqual([join(directory, rawEventsFileName(daysAgo(181)))]);
  });

  it("drops individual events older than 180 days when reading", async () => {
    const recent = { timestamp: daysAgo(20), action: "entry" };
    await writeRawEvents(directory, [{ timestamp: daysAgo(200), action: "entry" }, recent], daysAgo(10), {
      windowStart: daysAgo(30),
    });

    expect((await readLatestRawEvents(directory, now))?.events).toEqual([recent]);
  });
});

// Owns: an Airtable configuration error replaces the saved identity, so no
// later rebuild or outage can bring cached names back. Retire with Airtable.
describe("stored configuration errors", () => {
  it("replaces the saved copy with the errors, privately, and reads them back", async () => {
    await writeSourceSnapshot(directory, "airtable", [{ name: "Alex" }], "2026-09-10T07:10:00.000Z");
    await writeSourceConfigurationError(directory, "airtable", ["duplicate campaign code: abc123"], "2026-09-11T07:10:00.000Z");

    expect(await readSourceSnapshot(directory, "airtable")).toEqual({
      capturedAt: "2026-09-11T07:10:00.000Z",
      value: null,
      configurationErrors: ["duplicate campaign code: abc123"],
    });
    const path = join(directory, "source-assignments.json");
    expect(await readFile(path, "utf8")).not.toContain("Alex");
    expect(await mode(path)).toBe(0o600);
  });

  it("refuses an empty or non-text problem list", async () => {
    await expect(writeSourceConfigurationError(directory, "airtable", [], "2026-09-11T07:10:00.000Z")).rejects.toThrow();
    await expect(
      writeSourceConfigurationError(directory, "airtable", [new Error("x")] as unknown as string[], "2026-09-11T07:10:00.000Z"),
    ).rejects.toThrow();
  });
});

describe("source snapshots", () => {
  it("replaces only the fetched source's file", async () => {
    await writeSourceSnapshot(directory, "clarity", { sessions: 1 }, "2026-09-10T07:10:00.000Z");
    await writeSourceSnapshot(directory, "cloudflare", { visits: 2 }, "2026-09-10T07:10:00.000Z");

    await writeSourceSnapshot(directory, "clarity", { sessions: 9 }, "2026-09-11T07:10:00.000Z");

    expect(await readSourceSnapshot(directory, "clarity")).toEqual({
      capturedAt: "2026-09-11T07:10:00.000Z",
      value: { sessions: 9 },
    });
    expect(await readSourceSnapshot(directory, "cloudflare")).toEqual({
      capturedAt: "2026-09-10T07:10:00.000Z",
      value: { visits: 2 },
    });
    expect((await readdir(directory)).sort()).toEqual(["source-clarity.json", "source-cloudflare.json"]);
  });

  it("returns null for a source that has never been written", async () => {
    expect(await readSourceSnapshot(directory, "insights")).toBeNull();
  });

  it("treats a corrupt snapshot as absent instead of crashing the run", async () => {
    await ensurePrivateDirectory(directory);
    await writeFile(join(directory, "source-clarity.json"), "{not json");
    expect(await readSourceSnapshot(directory, "clarity")).toBeNull();
  });

  it("rejects source names outside the four known sources", async () => {
    await expect(readSourceSnapshot(directory, "../history")).rejects.toThrow(/unknown insight source/u);
    await expect(writeSourceSnapshot(directory, "history", {}, "2026-09-11T07:10:00.000Z")).rejects.toThrow(
      /unknown insight source/u,
    );
  });

  it("never replaces a good snapshot with an error or a missing value", async () => {
    await writeSourceSnapshot(directory, "airtable", [{ code: "abc123" }], "2026-09-10T07:10:00.000Z");

    await expect(
      writeSourceSnapshot(directory, "airtable", new Error("503"), "2026-09-11T07:10:00.000Z"),
    ).rejects.toThrow(/error/u);
    await expect(writeSourceSnapshot(directory, "airtable", undefined, "2026-09-11T07:10:00.000Z")).rejects.toThrow();
    await expect(writeSourceSnapshot(directory, "airtable", [], "not a date")).rejects.toThrow(/capturedAt/u);

    expect(await readSourceSnapshot(directory, "airtable")).toEqual({
      capturedAt: "2026-09-10T07:10:00.000Z",
      value: [{ code: "abc123" }],
    });
  });

  it("accepts the CLI's file URL directory", async () => {
    const url = pathToFileURL(`${directory}/`);
    await writeSourceSnapshot(url, "insights", { rows: 3 }, "2026-09-11T07:10:00.000Z");
    expect(await readSourceSnapshot(url, "insights")).toEqual({
      capturedAt: "2026-09-11T07:10:00.000Z",
      value: { rows: 3 },
    });
  });
});

describe("resolveSourceResult", () => {
  const previous = { capturedAt: "2026-09-10T07:10:00.000Z", value: { sessions: 4 } };

  it("uses a successful fetch as fresh", () => {
    expect(resolveSourceResult({ fresh: { sessions: 9 }, previous, capturedAt: "2026-09-11T07:10:00.000Z" })).toEqual({
      status: "fresh",
      capturedAt: "2026-09-11T07:10:00.000Z",
      value: { sessions: 9 },
    });
  });

  it("falls back to the prior value as stale with its original timestamp", () => {
    expect(
      resolveSourceResult({ previous, error: new Error("Clarity 429"), capturedAt: "2026-09-11T07:10:00.000Z" }),
    ).toEqual({
      status: "stale",
      capturedAt: "2026-09-10T07:10:00.000Z",
      value: { sessions: 4 },
      error: "Clarity 429",
    });
  });

  it("prefers the prior value over a fresh value that arrived with an error", () => {
    const state = resolveSourceResult({
      fresh: { partial: true },
      previous,
      error: new Error("timeout"),
      capturedAt: "2026-09-11T07:10:00.000Z",
    });
    expect(state.status).toBe("stale");
    expect(state.value).toEqual({ sessions: 4 });
  });

  it("is unavailable, not zero, when there is no prior value", () => {
    expect(
      resolveSourceResult({ previous: null, error: new Error("Airtable 503"), capturedAt: "2026-09-11T07:10:00.000Z" }),
    ).toEqual({ status: "unavailable", capturedAt: null, value: null, error: "Airtable 503" });
  });

  it("keeps only a bounded error message, never the error's other properties", () => {
    const error = Object.assign(new Error(`x${"y".repeat(400)}`), {
      headers: { authorization: "Bearer secret-token" },
    });
    const state = resolveSourceResult({ previous: null, error, capturedAt: "2026-09-11T07:10:00.000Z" });
    expect(state.error).toHaveLength(300);
    expect(JSON.stringify(state)).not.toContain("secret-token");
  });
});

describe("private files", () => {
  it("keeps the directory 0700 and the dashboard and Airtable snapshot 0600", async () => {
    await mkdir(directory, { mode: 0o755 });
    await chmod(directory, 0o755);
    const dashboard = join(directory, "dashboard.html");
    await writeFile(dashboard, "<p>old</p>", { mode: 0o644 });
    await chmod(dashboard, 0o644);

    await ensurePrivateDirectory(directory);
    await writePrivateFile(dashboard, "<p>new</p>");
    await writeSourceSnapshot(directory, "airtable", [{ person: "Alex" }], "2026-09-11T07:10:00.000Z");

    expect(await mode(directory)).toBe(0o700);
    expect(await mode(dashboard)).toBe(0o600);
    expect(await mode(join(directory, "source-assignments.json"))).toBe(0o600);
    expect(await readFile(dashboard, "utf8")).toBe("<p>new</p>");
  });

  it("creates a missing directory as 0700 when writing a snapshot", async () => {
    await writeSourceSnapshot(directory, "clarity", {}, "2026-09-11T07:10:00.000Z");
    expect(await mode(directory)).toBe(0o700);
  });

  it("leaves no temporary file behind when the replacement fails", async () => {
    await ensurePrivateDirectory(directory);
    const blocked = join(directory, "dashboard.html");
    await mkdir(join(blocked, "occupied"), { recursive: true });

    await expect(writePrivateFile(blocked, "<p>new</p>")).rejects.toThrow();
    expect(await readdir(directory)).toEqual(["dashboard.html"]);
  });
});

describe("raw events and retention", () => {
  it("names raw-event files by capture time and writes them 0600", async () => {
    expect(rawEventsFileName("2026-09-11T07:10:05.042Z")).toBe("raw-events-2026-09-11T07-10-05-042Z.json");

    const path = await writeRawEvents(directory, [{ action: "open" }], "2026-09-11T07:10:05.042Z");

    expect(path).toBe(join(directory, "raw-events-2026-09-11T07-10-05-042Z.json"));
    expect(await mode(path)).toBe(0o600);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
      capturedAt: "2026-09-11T07:10:05.042Z",
      events: [{ action: "open" }],
    });
  });

  it("deletes only raw-event files older than 180 days, by filename timestamp", async () => {
    const now = new Date("2026-09-11T07:10:00.000Z");
    const day = 86_400_000;
    const at = (daysAgo: number, extraMs = 0) => new Date(now.getTime() - daysAgo * day - extraMs).toISOString();

    const expired = await writeRawEvents(directory, [], at(180, 1));
    const ancient = await writeRawEvents(directory, [], at(400));
    const boundary = await writeRawEvents(directory, [], at(180));
    const recent = await writeRawEvents(directory, [], at(1));
    for (const source of ["clarity", "cloudflare", "insights", "airtable"]) {
      await writeSourceSnapshot(directory, source, {}, at(900));
    }
    await writePrivateFile(join(directory, "history.jsonl"), "{}\n");
    await writePrivateFile(join(directory, "dashboard.html"), "<p></p>");
    await writePrivateFile(join(directory, "2025-01-01T00-00-00-000Z.json"), "{}");
    await writePrivateFile(join(directory, "raw-events-unparseable.json"), "{}");

    const deleted = await pruneRawSnapshots(directory, now);

    expect(deleted.sort()).toEqual([ancient, expired].sort());
    const remaining = await readdir(directory);
    expect(remaining).toContain(boundary.slice(directory.length + 1));
    expect(remaining).toContain(recent.slice(directory.length + 1));
    expect(remaining).toEqual(
      expect.arrayContaining([
        "source-clarity.json",
        "source-cloudflare.json",
        "source-insights.json",
        "source-assignments.json",
        "history.jsonl",
        "dashboard.html",
        "2025-01-01T00-00-00-000Z.json",
        "raw-events-unparseable.json",
      ]),
    );
    expect(remaining).toHaveLength(10);
  });

  it("uses the filename timestamp rather than modification time", async () => {
    const recentName = await writeRawEvents(directory, [], "2026-09-10T00:00:00.000Z");
    expect(await pruneRawSnapshots(directory, "2026-09-11T00:00:00.000Z", 180)).toEqual([]);
    expect(await pruneRawSnapshots(directory, "2027-09-11T00:00:00.000Z", 180)).toEqual([recentName]);
  });

  it("returns nothing for a missing directory and rejects an invalid clock", async () => {
    expect(await pruneRawSnapshots(join(root, "absent"), new Date())).toEqual([]);
    await expect(pruneRawSnapshots(directory, "not a date")).rejects.toThrow(/now/u);
    await expect(pruneRawSnapshots(directory, new Date(), 0)).rejects.toThrow(/retentionDays/u);
  });
});

// BIV-2274: what each record read does when the read fails. Only an absent
// file or directory reads as no record; any other I/O error propagates, except
// for a raw-events entry, which is one lost fallback: it is skipped when
// reading and kept by pruning, whose decision rests on the entry's name.
describe("record reads that fail", () => {
  it("propagates a source snapshot that exists but cannot be read", async () => {
    await mkdir(join(directory, "source-clarity.json"), { recursive: true });
    await expect(readSourceSnapshot(directory, "clarity")).rejects.toMatchObject({ code: "EISDIR" });
  });

  it("propagates a records location that exists but is not a directory", async () => {
    await writeFile(join(root, "not-a-directory"), "");
    await expect(pruneRawSnapshots(join(root, "not-a-directory"), new Date())).rejects.toMatchObject({ code: "ENOTDIR" });
    await expect(readLatestRawEvents(join(root, "not-a-directory"), new Date())).rejects.toMatchObject({ code: "ENOTDIR" });
  });

  it("skips a raw-events entry it cannot read, and pruning keeps it", async () => {
    const now = "2026-09-11T00:00:00.000Z";
    // 170 days old: inside retention, and old enough that pruning reads it.
    const unreadable = rawEventsFileName("2026-03-25T00:00:00.000Z");
    await writeRawEvents(directory, [{ step: "older" }], "2026-03-20T00:00:00.000Z");
    await mkdir(join(directory, unreadable));

    expect(await readLatestRawEvents(directory, now)).toEqual({
      capturedAt: "2026-03-20T00:00:00.000Z",
      events: [{ step: "older" }],
    });
    expect(await pruneRawSnapshots(directory, now)).toEqual([]);
    expect((await readdir(directory)).sort()).toContain(unreadable);
  });

  it("keeps an unparseable history line as a null row in its place", async () => {
    await ensurePrivateDirectory(directory);
    await writeFile(join(directory, "history.jsonl"), '{"run":1}\n{"run":2,"tor\n{"run":3}\n');
    expect(await readHistory(directory)).toEqual([{ run: 1 }, null, { run: 3 }]);
  });
});

// Owns: cutover cannot present legacy cached identity as the Supabase source.
it("ignores an old Airtable identity snapshot and leaves it recoverable", async () => {
  await ensurePrivateDirectory(directory);
  const legacy = JSON.stringify({ capturedAt: "2026-10-12T00:00:00Z", value: [{ campaignCode: "legacy123" }] });
  await writeFile(join(directory, "source-airtable.json"), legacy);
  expect(await readSourceSnapshot(directory, "airtable")).toBeNull();
  expect(await readFile(join(directory, "source-airtable.json"), "utf8")).toBe(legacy);
  await writeSourceSnapshot(directory, "airtable", [], "2026-10-13T00:00:00Z");
  expect((await readSourceSnapshot(directory, "airtable"))?.value).toEqual([]);
});
