import { describe, expect, it } from "vitest";
import { placeBelow } from "./caret";

const size = { width: 100, height: 50 };
const bounds = { width: 400, height: 300 };

describe("placeBelow", () => {
  it("puts the picker just under the anchor", () => {
    expect(placeBelow({ top: 20, left: 30, height: 16 }, size, bounds)).toEqual({ top: 40, left: 30 });
  });

  it("keeps it inside the pane's right edge", () => {
    expect(placeBelow({ top: 20, left: 380, height: 16 }, size, bounds).left).toBe(296);
  });

  it("goes above the anchor when there's no room below", () => {
    expect(placeBelow({ top: 270, left: 30, height: 16 }, size, bounds).top).toBe(216);
  });

  it("stays below when there's no room above either", () => {
    expect(placeBelow({ top: 20, left: 30, height: 16 }, size, { width: 400, height: 60 }).top).toBe(40);
  });
});
