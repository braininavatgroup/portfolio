// BIV-2274: what the studio page does when the browser cannot give back what
// it stored, and when the server's answer to a take is not the JSON it expects.
// These run the page modules in Node with a stand-in localStorage and fetch.
import assert from "node:assert/strict";
import test from "node:test";
import { draftKey, readDraft } from "./public/drafts.mjs";
import { readSettings, uploadTake } from "./public/live.mjs";

/** A localStorage holding `entries`, or one whose every read throws `error`. */
function withStorage({ entries = {}, error } = {}, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem(key) {
        if (error) throw error;
        return Object.hasOwn(entries, key) ? entries[key] : null;
      },
    },
  });
  try {
    return run();
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
}

const blocked = Object.assign(new Error("The operation is insecure."), { name: "SecurityError" });

test("a working copy that is missing, torn or unreadable restores nothing; a good one restores", () => {
  withStorage({}, () => assert.equal(readDraft("intro"), null));
  withStorage({ entries: { [draftKey("intro")]: '{"name":"intro","dur' } }, () =>
    assert.equal(readDraft("intro"), null),
  );
  withStorage({ error: blocked }, () => assert.equal(readDraft("intro"), null));
  withStorage({ entries: { [draftKey("intro")]: '{"name":"intro","duration":6}' } }, () =>
    assert.deepEqual(readDraft("intro"), { name: "intro", duration: 6 }),
  );
});

test("saved play settings that are missing, torn or unreadable start the panel at its defaults", () => {
  withStorage({}, () => assert.deepEqual(readSettings(), {}));
  withStorage({ entries: { "clip-studio-play-v1": "{torn" } }, () => assert.deepEqual(readSettings(), {}));
  withStorage({ error: blocked }, () => assert.deepEqual(readSettings(), {}));
  withStorage({ entries: { "clip-studio-play-v1": '{"mode":"rain"}' } }, () =>
    assert.deepEqual(readSettings(), { mode: "rain" }),
  );
});

test("a take the server refuses is reported as not saved, whatever the reply's body", async () => {
  const take = new Blob(["webm"], { type: "video/webm" });
  const answer = (response) => async (url, init) => {
    assert.equal(url, "/api/record");
    assert.equal(init.method, "POST");
    return response;
  };
  assert.deepEqual(
    await uploadTake(take, answer(Response.json({ error: "Empty take" }, { status: 400 }))),
    ["Empty take", "bad"],
  );
  // The server's own crash handler answers in plain text.
  assert.deepEqual(
    await uploadTake(take, answer(new Response("ffmpeg exited 1", { status: 500 }))),
    ["The take could not be saved", "bad"],
  );
  assert.deepEqual(
    await uploadTake(take, answer(Response.json({ file: "take-1.mp4" }))),
    ["Saved take-1.mp4", "good"],
  );
});
