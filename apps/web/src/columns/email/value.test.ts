import { expect, test } from "vitest";
import { parseEmail } from "./value";

test("emails are trimmed and checked", () => {
  expect(parseEmail(" ada@example.com ")).toEqual({ ok: true, value: "ada@example.com" });
  expect(parseEmail("")).toEqual({ ok: true, value: null });
  expect(parseEmail("ada@").ok).toBe(false);
});
