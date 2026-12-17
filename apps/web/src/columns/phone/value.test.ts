import { expect, test } from "vitest";
import { parsePhone, telHref } from "./value";

test("phones allow digits, spaces, +, -, ( and )", () => {
  expect(parsePhone("+1 (555) 010-2000")).toEqual({ ok: true, value: "+1 (555) 010-2000" });
  expect(parsePhone("call me").ok).toBe(false);
  expect(parsePhone("")).toEqual({ ok: true, value: null });
});

test("tel links keep only digits and +", () => {
  expect(telHref("+1 (555) 010-2000")).toBe("tel:+15550102000");
});
