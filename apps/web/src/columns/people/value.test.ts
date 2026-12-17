import { describe, expect, it, test } from "vitest";
import { PERSON_COLORS, displayName, initials, personColor } from "./value";

test("display names fall back to the email", () => {
  expect(displayName({ name: "Ada Lovelace", email: "ada@example.com" })).toBe("Ada Lovelace");
  expect(displayName({ name: "  ", email: "ada@example.com" })).toBe("ada@example.com");
});

test("initials use the first two words", () => {
  expect(initials("Ada Lovelace")).toBe("AL");
  expect(initials("ada@example.com")).toBe("A");
  expect(initials("Grace Brewster Hopper")).toBe("GB");
  expect(initials("")).toBe("?");
});

describe("personColor", () => {
  it("is stable for one person", () => expect(personColor("user-1")).toBe(personColor("user-1")));
  it("never uses a status hue or gray", () => {
    for (const c of PERSON_COLORS) expect(["green", "orange", "red", "gray"]).not.toContain(c);
  });
  it("spreads people over several colours", () => {
    const seen = new Set(Array.from({ length: 40 }, (_, i) => personColor(`user-${i}`)));
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });
});
