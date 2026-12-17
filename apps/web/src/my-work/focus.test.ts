import { describe, expect, it } from "vitest";
import { keepFocus } from "./focus";

const f = (itemId: string, reason = "r") => ({ itemId, reason, teamId: "t" });

describe("keepFocus", () => {
  it("keeps the previous Focus and pulls in nothing new", () => {
    expect(keepFocus([f("a"), f("b")], [f("a"), f("c")], new Set(["a", "b", "c"])).map((x) => x.itemId)).toEqual(["a", "b"]);
  });
  it("drops items that are gone (done, snoozed, on hold, hidden)", () => {
    expect(keepFocus([f("a"), f("b")], [], new Set(["b"])).map((x) => x.itemId)).toEqual(["b"]);
  });
  it("takes the fresh reason when the server still has the item in Focus", () => {
    expect(keepFocus([f("a", "old")], [f("a", "new")], new Set(["a"]))[0]!.reason).toBe("new");
  });
});
