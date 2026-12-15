/**
 * Edits are kept in the browser as a working copy, so a reload never loses a
 * session's tuning. Save writes the file and clears it.
 */
export const draftKey = (name) => `clip-studio-draft-${name}`;

export function readDraft(name) {
  try {
    const held = localStorage.getItem(draftKey(name));
    return held ? JSON.parse(held) : null;
  } catch {
    // allow-default: a missing or unparseable working copy means there is none to restore; the saved spec file loads instead (test: scripts/clip-studio/browser-storage.test.mjs)
    return null;
  }
}

export function keepDraft(spec) {
  try {
    localStorage.setItem(draftKey(spec.name), JSON.stringify(spec));
  } catch {
    // Storage can be unavailable; Save still writes the file.
  }
}
