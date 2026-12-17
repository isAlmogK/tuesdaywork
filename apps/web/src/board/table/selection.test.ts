import { describe, expect, it } from "vitest";
import { EMPTY_SELECTION, itemsLabel, prune, selectRange, setMany, toggleOne } from "./selection";

const order = ["a", "b", "c", "d", "e"];
const ids = (s: { ids: ReadonlySet<string> }) => [...s.ids].sort();

describe("selection", () => {
  it("toggles one row on and off and remembers it as the anchor", () => {
    const on = toggleOne(EMPTY_SELECTION, "b");
    expect(ids(on)).toEqual(["b"]);
    expect(on.anchor).toBe("b");
    expect(ids(toggleOne(on, "b"))).toEqual([]);
  });

  it("selects the range from the anchor to the clicked row, in either direction, keeping what was selected", () => {
    const start = toggleOne(toggleOne(EMPTY_SELECTION, "e"), "b");
    expect(ids(selectRange(start, order, "d"))).toEqual(["b", "c", "d", "e"]);
    expect(ids(selectRange(toggleOne(EMPTY_SELECTION, "d"), order, "b"))).toEqual(["b", "c", "d"]);
  });

  it("treats a range with no anchor, or an anchor no longer shown, as a plain toggle", () => {
    expect(ids(selectRange(EMPTY_SELECTION, order, "c"))).toEqual(["c"]);
    expect(ids(selectRange({ ids: new Set(["z"]), anchor: "z" }, order, "c"))).toEqual(["c", "z"]);
  });

  it("selects or clears many at once (a group's checkbox)", () => {
    const some = setMany(toggleOne(EMPTY_SELECTION, "a"), ["b", "c"], true);
    expect(ids(some)).toEqual(["a", "b", "c"]);
    expect(ids(setMany(some, ["a", "b"], false))).toEqual(["c"]);
  });

  it("drops ids that no longer exist", () => {
    const sel = setMany(EMPTY_SELECTION, ["a", "b", "c"], true);
    expect(ids(prune(sel, new Set(["a", "c"])))).toEqual(["a", "c"]);
    expect(prune(sel, new Set(["a", "b", "c"]))).toBe(sel);
  });

  it("counts items with the right plural", () => {
    expect(itemsLabel(1)).toBe("1 item");
    expect(itemsLabel(3)).toBe("3 items");
  });
});
