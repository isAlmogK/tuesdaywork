import { describe, expect, it } from "vitest";
import { checkRow, EMPTY_SELECTION, extendTo, itemsLabel, prune, selectRange, setItems, setMany, toggleOne } from "./selection";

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
    expect(itemsLabel(1, "subitem")).toBe("1 subitem");
    expect(itemsLabel(3, "subitem")).toBe("3 subitems");
  });
});

describe("items and subitems", () => {
  // a has s1 and s2 on screen, b has s3.
  const rows = { items: ["a", "b", "c"], subitems: ["s1", "s2", "s3"] };

  it("selects subitems of different parents, one by one or as a range", () => {
    const one = checkRow(EMPTY_SELECTION, rows, "s1", false);
    expect(ids(checkRow(one, rows, "s3", false))).toEqual(["s1", "s3"]);
    expect(ids(checkRow(one, rows, "s3", true))).toEqual(["s1", "s2", "s3"]);
  });

  it("starts a new selection when the ticked row is of the other kind", () => {
    const items = setMany(EMPTY_SELECTION, ["a", "b"], true);
    const subs = checkRow(items, rows, "s2", false);
    expect(ids(subs)).toEqual(["s2"]);
    expect(ids(checkRow(subs, rows, "c", false))).toEqual(["c"]);
    // A Shift-click across kinds is a plain tick: there is no range between an item and a subitem.
    expect(ids(checkRow(toggleOne(EMPTY_SELECTION, "a"), rows, "s2", true))).toEqual(["s2"]);
  });

  it("a group's checkbox replaces selected subitems with the group's items", () => {
    const subs = checkRow(EMPTY_SELECTION, rows, "s1", false);
    expect(ids(setItems(subs, rows, ["a", "b"], true))).toEqual(["a", "b"]);
    expect(ids(setItems(toggleOne(EMPTY_SELECTION, "c"), rows, ["a", "b"], true))).toEqual(["a", "b", "c"]);
  });

  it("Shift and an arrow keeps to the selection's kind, or the first row's when nothing is selected", () => {
    expect(ids(extendTo(EMPTY_SELECTION, rows, ["s1", "s2"]))).toEqual(["s1", "s2"]);
    expect(ids(extendTo(EMPTY_SELECTION, rows, ["a", "s1"]))).toEqual(["a"]);
    const items = toggleOne(EMPTY_SELECTION, "a");
    expect(extendTo(items, rows, ["s1", "s2"])).toBe(items);
    expect(ids(extendTo(items, rows, ["s2", "b"]))).toEqual(["a", "b"]);
    expect(extendTo(EMPTY_SELECTION, rows, ["s1", "s2"]).anchor).toBe("s1");
  });
});
