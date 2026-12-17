import { expect, test } from "vitest";
import { timeAgo } from "./time";

const now = Date.parse("2026-11-14T12:00:00Z");

test("recent times are relative, older ones are a date", () => {
  expect(timeAgo("2026-11-14T11:59:30Z", now)).toBe("just now");
  expect(timeAgo("2026-11-14T11:15:00Z", now)).toBe("45m ago");
  expect(timeAgo("2026-11-14T09:00:00Z", now)).toBe("3h ago");
  expect(timeAgo("2026-11-12T12:00:00Z", now)).toBe("2d ago");
  expect(timeAgo("2026-10-01T12:00:00Z", now)).toBe("Oct 1");
});
