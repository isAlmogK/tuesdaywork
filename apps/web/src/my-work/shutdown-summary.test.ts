import { describe, expect, it } from "vitest";
import { shutdownSummary } from "./shutdown-summary";

describe("shutdownSummary", () => {
  it("names both counts", () => expect(shutdownSummary(5, 2)).toBe("5 done today · 2 moved to tomorrow"));
  it("leaves out a zero", () => {
    expect(shutdownSummary(3, 0)).toBe("3 done today");
    expect(shutdownSummary(0, 4)).toBe("4 moved to tomorrow");
  });
  it("has a line for an empty day", () => expect(shutdownSummary(0, 0)).toBe("Nothing left for today."));
});
