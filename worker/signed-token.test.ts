import { describe, expect, it } from "vitest";
import { base64UrlToBytes, signToken, verifyToken } from "./signed-token";

// BIV-2274: the reviewer cookie's signature arrives from the visitor's browser,
// so any text can reach the decoder. Text that is not canonical base64url is
// no signature: verification answers false, never throws and never passes.
describe("signed token", () => {
  it("verifies its own signature and refuses another payload", async () => {
    const signature = await signToken("reviewer-secret", "payload");
    expect(await verifyToken("reviewer-secret", "payload", signature)).toBe(true);
    expect(await verifyToken("reviewer-secret", "other", signature)).toBe(false);
  });

  it.each([
    ["a length atob cannot decode", "a"],
    ["characters outside base64url", "abc+/="],
    ["a non-canonical encoding of the same bytes", "AB"],
    ["nothing at all", ""],
  ])("treats %s as no signature", async (_name, value) => {
    expect(base64UrlToBytes(value)).toBeNull();
    expect(await verifyToken("reviewer-secret", "payload", value)).toBe(false);
  });
});
