import { describe, expect, it } from "vitest";
import { editLabel } from "./edit-label";

const item = { name: "Press kit" };

describe("editLabel", () => {
  it("names a rename by the old name", () => {
    expect(editLabel(item, { name: "Press kit v2" })).toBe("renamed Press kit");
  });
  it("names the one column changed", () => {
    expect(editLabel(item, { values: { c1: "done" } }, "Status")).toBe("changed Status on Press kit");
  });
  it("counts several values", () => {
    expect(editLabel(item, { values: { c1: "done", c2: "2026-12-02" } })).toBe("changed 2 values on Press kit");
  });
  it("says moved for a move", () => {
    expect(editLabel(item, { groupId: "g2" })).toBe("moved Press kit");
  });
  it("counts a rename made with value changes as one of them", () => {
    expect(editLabel(item, { name: "Press kit v2", values: { c1: "done" } }, "Status")).toBe("changed 2 values on Press kit");
  });
  it("still reads when the column has no title", () => {
    expect(editLabel(item, { values: { c1: "done" } })).toBe("changed a value on Press kit");
  });
});
