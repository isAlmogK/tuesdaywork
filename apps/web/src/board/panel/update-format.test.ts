import { expect, test } from "vitest";
import { relativeTime, updateAuthor } from "./update-format";

// Local times, so the calendar-day checks hold in any time zone.
const now = new Date(2026, 10, 27, 12, 0).getTime();
const at = (day: number, hour: number, minute = 0, month = 10, year = 2026) => new Date(year, month, day, hour, minute).toISOString();

test("relativeTime: just now, minutes, hours today, Yesterday, then the date", () => {
  expect(relativeTime(new Date(now - 30_000).toISOString(), now)).toBe("just now");
  expect(relativeTime(at(27, 11, 55), now)).toBe("5m");
  expect(relativeTime(at(27, 9), now)).toBe("3h");
  expect(relativeTime(at(26, 18), now)).toBe("Yesterday");
  expect(relativeTime(at(25, 12), now)).toBe("Nov 25");
  expect(relativeTime(at(26, 12, 0, 10, 2025), now)).toBe("Nov 26, 2025");
});

test("relativeTime: a few minutes across midnight stay minutes; a time ahead of the clock is just now", () => {
  const justAfterMidnight = new Date(2026, 10, 27, 0, 10).getTime();
  expect(relativeTime(at(26, 23, 50), justAfterMidnight)).toBe("20m");
  expect(relativeTime(at(27, 12, 5), now)).toBe("just now");
});

const members = [
  { userId: "u1", name: "Ada Lovelace", email: "ada@example.com" },
  { userId: "u2", name: "  ", email: "grace@example.com" },
];

test("updateAuthor: the member's name and initials", () => {
  expect(updateAuthor(members, "u1")).toEqual({ name: "Ada Lovelace", initials: "AL" });
});

test("updateAuthor: without a name, the email's first part and first letter, never the email", () => {
  expect(updateAuthor(members, "u2")).toEqual({ name: "grace", initials: "G" });
});

test("updateAuthor: someone no longer on the team is a former member", () => {
  expect(updateAuthor(members, "gone")).toEqual({ name: "Former member", initials: "?" });
});

test("updateAuthor: an update whose author deleted their account is from a deleted user", () => {
  expect(updateAuthor(members, null)).toEqual({ name: "Deleted user", initials: "?" });
});
