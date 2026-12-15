// @vitest-environment jsdom
// BIV-2274: the authoring page's apply() tells each caller whether the studio
// accepted the working draft. Only the studio's validation rejects a draft; a
// rejected draft leaves the last good spec in place and says why. The studio
// (WebGL) and play mode are stood in for; the page module itself runs.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resolveSpec } from "./public/spec.mjs";

const studio = vi.hoisted(() => ({ renderFrame: () => {} }));

vi.mock("./public/studio.mjs", () => ({
  createClipStudio: async ({ spec }: { spec: unknown }) => {
    let current = resolveSpec(spec);
    return {
      get spec() {
        return current;
      },
      update(next: unknown) {
        current = resolveSpec(next);
      },
      prepare: async () => {},
      renderFrame: () => studio.renderFrame(),
      setLive: () => {},
      filmPace: () => {},
    };
  },
}));
vi.mock("./public/live.mjs", () => ({
  createLiveMode: () => ({ start: async () => {}, stop: async () => {} }),
}));

const saved = {
  name: "intro",
  duration: 6,
  shots: [
    { clip: "Idle", duration: 3 },
    { clip: "Jazz_Dance", duration: 3 },
  ],
};

beforeEach(async () => {
  const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "public/index.html"), "utf8");
  // The page's own script tags are dropped as elements, not by pattern: the
  // test imports app.mjs itself below.
  const parsed = new DOMParser().parseFromString(page, "text/html");
  for (const script of parsed.querySelectorAll("script")) script.remove();
  document.body.replaceChildren(...parsed.body.childNodes);
  window.history.replaceState(null, "", "/?mode=edit");
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/specs") return Response.json(["intro"]);
      if (url === "/api/specs/intro") return Response.json(saved);
      if (url === "/api/records") return Response.json([]);
      return new Response("not found", { status: 404 });
    }),
  );
  vi.resetModules();
  await import("./public/app.mjs");
  await vi.waitFor(() => expect(document.getElementById("status")!.textContent).toMatch(/shots/u));
});

afterEach(() => {
  vi.unstubAllGlobals();
  studio.renderFrame = () => {};
});

function applyJson(spec: unknown) {
  (document.getElementById("json") as HTMLTextAreaElement).value = JSON.stringify(spec);
  document.getElementById("apply-json")!.click();
}

it("shows why a draft the studio rejects was rejected and keeps the last good spec", () => {
  applyJson({ ...saved, duration: 3.1 });
  const status = document.getElementById("status")!;
  expect(status.dataset.tone).toBe("bad");
  expect(status.textContent).toMatch(/cannot be trimmed/u);
  expect(status.textContent).not.toMatch(/unsaved/u);
  expect((window as unknown as { clipStudio: { spec: { duration: number } } }).clipStudio.spec.duration).toBe(6);
  expect(localStorage.getItem("clip-studio-draft-intro")).toBeNull();
  expect((document.getElementById("fit-duration") as HTMLElement).hidden).toBe(false);
});

it("rolls back pasted JSON that is no spec at all, and the page keeps working", () => {
  for (const pasted of [{}, [], "text", 7, null]) {
    applyJson(pasted);
    const status = document.getElementById("status")!;
    expect(status.dataset.tone, JSON.stringify(pasted)).toBe("bad");
    expect(localStorage.getItem("clip-studio-draft-intro")).toBeNull();
  }
  // The last good draft is still the working copy: adding a third 3s shot to
  // its two is judged against its 6s, which the studio says in its own words.
  (document.querySelector('[data-shot-action="add"]') as HTMLElement).click();
  expect(document.getElementById("status")!.textContent).toMatch(/shots run 9\.00s/u);
  expect((window as unknown as { clipStudio: { spec: { shots: unknown[] } } }).clipStudio.spec.shots).toHaveLength(2);
});

it("applies a draft the studio accepts and keeps it as the working copy", () => {
  applyJson({ ...saved, duration: 6, shots: [{ clip: "Idle", duration: 6 }] });
  expect(document.getElementById("status")!.textContent).toMatch(/1 shots .* unsaved/u);
  expect(JSON.parse(localStorage.getItem("clip-studio-draft-intro")!).shots).toHaveLength(1);
});

it("shows a fault after an accepted draft as a fault, and the controls follow the new draft", () => {
  const faults: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    faults.push(event.error);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  try {
    let calls = 0;
    studio.renderFrame = () => {
      calls += 1;
      if (calls === 1) throw new Error("canvas lost");
    };
    applyJson({ ...saved, duration: 6, shots: [{ clip: "Jazz_Dance", duration: 6 }] });
  } finally {
    window.removeEventListener("error", onError);
  }
  expect(faults).toHaveLength(1);
  // The status names the fault instead of reading as a clean apply or a rejected draft.
  const status = document.getElementById("status")!;
  expect(status.dataset.tone).toBe("bad");
  expect(status.textContent).toMatch(/applied, but the studio could not redraw it: canvas lost/u);
  expect(status.textContent).not.toMatch(/unsaved/u);
  // The shot controls show the new draft's first shot, not the previous draft's.
  const shown = [...document.querySelectorAll<HTMLInputElement>("#shot-fields select, #shot-fields input")].map(
    (control) => control.value,
  );
  expect(shown).toContain("Jazz_Dance");
  expect(shown).not.toContain("Idle");
  // The accepted draft stays the working copy rather than being rolled back.
  expect(JSON.parse(localStorage.getItem("clip-studio-draft-intro")!).shots).toHaveLength(1);
});
