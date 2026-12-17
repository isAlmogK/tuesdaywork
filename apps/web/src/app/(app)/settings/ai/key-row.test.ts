import { expect, test } from "vitest";
import { keyRow } from "./key-row";

const key = (over: Partial<Parameters<typeof keyRow>[0]> = {}) => ({
  last4: "x7Qa", addedBy: { userId: "u1", name: "Maya Okafor" }, addedAt: "2026-12-15T09:30:00.000Z", ...over,
});

test("a saved key shows Anthropic, its last 4 characters, and who added it on which day", () => {
  expect(keyRow(key())).toEqual({ ending: "x7Qa", added: "Added by Maya Okafor, 2026-12-15" });
});

test("a key saved before who and when were kept leaves the second line out", () => {
  expect(keyRow(key({ addedBy: null, addedAt: null }))).toEqual({ ending: "x7Qa", added: null });
  expect(keyRow(key({ addedBy: null }))).toEqual({ ending: "x7Qa", added: "Added 2026-12-15" });
  expect(keyRow(key({ addedAt: null })).added).toBe("Added by Maya Okafor");
});

test("a key the server can't decrypt has no ending", () => {
  expect(keyRow(key({ last4: null })).ending).toBeNull();
});
