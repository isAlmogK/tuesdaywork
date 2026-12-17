import { describe, expect, test } from "vitest";
import { makeItem } from "@/test/fixtures";
import { duplicateName, initItems, itemsReducer, positionAfter, sameValue, viewItems, type ItemsState, type Op } from "./items-store";

const parent = makeItem({ id: "a", name: "Write brief", values: { status: "l1" } });
const child = makeItem({ id: "s", parentId: "a", name: "Outline" });

function begin(state: ItemsState, opId: string, op: Op) {
  return itemsReducer(state, { type: "begin", opId, op });
}

describe("optimistic items store", () => {
  test("a pending update shows at once and leaves the confirmed state alone", () => {
    const s = begin(initItems([parent]), "o1", { kind: "update", itemId: "a", values: { status: "l2" } });
    expect(viewItems(s).a?.values.status).toBe("l2");
    expect(s.confirmed.a?.values.status).toBe("l1");
  });

  test("commit stores the server's item and clears the op", () => {
    let s = begin(initItems([parent]), "o1", { kind: "update", itemId: "a", values: { status: "l2" } });
    s = itemsReducer(s, { type: "commit", opId: "o1", item: { ...parent, values: { status: "l2" }, updatedAt: "2026-11-14T11:00:00.000Z" } });
    expect(s.pending).toHaveLength(0);
    expect(s.confirmed.a?.updatedAt).toBe("2026-11-14T11:00:00.000Z");
  });

  test("rollback restores the previous value", () => {
    let s = begin(initItems([parent]), "o1", { kind: "update", itemId: "a", name: "Renamed" });
    s = itemsReducer(s, { type: "rollback", opId: "o1" });
    expect(viewItems(s).a?.name).toBe("Write brief");
  });

  test("rolling back one op keeps a later op on the same item", () => {
    let s = begin(initItems([parent]), "o1", { kind: "update", itemId: "a", values: { status: "l2" } });
    s = begin(s, "o2", { kind: "update", itemId: "a", name: "Renamed" });
    s = itemsReducer(s, { type: "rollback", opId: "o1" });
    expect(viewItems(s).a).toMatchObject({ name: "Renamed", values: { status: "l1" } });
  });

  test("a refused change is counted, so the header doesn't say Saved after it", () => {
    let s = begin(initItems([parent]), "o1", { kind: "update", itemId: "a", name: "Renamed" });
    s = itemsReducer(s, { type: "rollback", opId: "o1" });
    expect(s.refused).toBe(1);
    s = itemsReducer(s, { type: "reset", items: [parent] });
    expect(s.refused).toBe(1);
    s = begin(s, "o2", { kind: "update", itemId: "a", name: "Renamed" });
    s = itemsReducer(s, { type: "commit", opId: "o2" });
    expect(s.refused).toBe(1);
  });

  test("null clears a value", () => {
    const s = begin(initItems([parent]), "o1", { kind: "update", itemId: "a", values: { status: null } });
    expect(viewItems(s).a?.values).toEqual({});
  });

  test("a created item swaps its temporary id for the server id on commit", () => {
    const temp = makeItem({ id: "tmp-1", name: "New" });
    let s = begin(initItems([]), "o1", { kind: "create", item: temp });
    expect(Object.keys(viewItems(s))).toEqual(["tmp-1"]);
    s = itemsReducer(s, { type: "commit", opId: "o1", item: { ...temp, id: "real-1" } });
    expect(Object.keys(viewItems(s))).toEqual(["real-1"]);
  });

  test("delete hides the item and its subitems until rolled back", () => {
    let s = begin(initItems([parent, child]), "o1", { kind: "delete", itemId: "a" });
    expect(viewItems(s)).toEqual({});
    s = itemsReducer(s, { type: "rollback", opId: "o1" });
    expect(Object.keys(viewItems(s)).sort()).toEqual(["a", "s"]);
  });

  test("a committed delete removes the item and its subitems", () => {
    let s = begin(initItems([parent, child]), "o1", { kind: "delete", itemId: "a" });
    s = itemsReducer(s, { type: "commit", opId: "o1" });
    expect(s.confirmed).toEqual({});
  });

  test("reset replaces confirmed items but keeps pending ops", () => {
    let s = begin(initItems([parent]), "o1", { kind: "update", itemId: "a", name: "Renamed" });
    s = itemsReducer(s, { type: "reset", items: [{ ...parent, values: { status: "l3" } }] });
    expect(viewItems(s).a).toMatchObject({ name: "Renamed", values: { status: "l3" } });
  });

  test("an edit on a 5,000-item board is applied in well under 50 ms", () => {
    const items = Array.from({ length: 5000 }, (_, i) => makeItem({ id: `x${i}`, position: i }));
    const start = performance.now();
    const s = begin(initItems(items), "o1", { kind: "update", itemId: "x4999", name: "Fast" });
    expect(viewItems(s).x4999?.name).toBe("Fast");
    expect(performance.now() - start).toBeLessThan(50);
  });

  test("sameValue compares JSON values and treats undefined as null", () => {
    expect(sameValue(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameValue(undefined, null)).toBe(true);
    expect(sameValue({ date: "2026-11-14" }, { date: "2026-11-15" })).toBe(false);
  });

  test("a move changes the group of the item and its subitems, and commit keeps the server's position", () => {
    let s = begin(initItems([parent, child]), "o1", { kind: "move", itemId: "a", groupId: "g2" });
    expect(viewItems(s).a?.groupId).toBe("g2");
    expect(viewItems(s).s?.groupId).toBe("g2");
    expect(s.confirmed.a?.groupId).toBe("g1");
    s = itemsReducer(s, { type: "commit", opId: "o1", item: { ...parent, groupId: "g2", position: 7 } });
    expect(s.confirmed.a).toMatchObject({ groupId: "g2", position: 7 });
    expect(s.confirmed.s?.groupId).toBe("g2");
  });

  test("a refused move puts the item back", () => {
    let s = begin(initItems([parent]), "o1", { kind: "move", itemId: "a", groupId: "g2" });
    s = itemsReducer(s, { type: "rollback", opId: "o1" });
    expect(viewItems(s).a?.groupId).toBe("g1");
  });
});

test("adopt replaces a confirmed item with the server's version and keeps pending ops", () => {
  const item = { id: "i1", boardId: "b", groupId: "g", parentId: null, name: "A", position: 1, values: {}, createdAt: "", updatedAt: "", createdBy: null, commentCount: 0 };
  let state = itemsReducer(initItems([item]), { type: "begin", opId: "op1", op: { kind: "update", itemId: "i1", name: "B" } });
  state = itemsReducer(state, { type: "adopt", item: { ...item, values: { files: ["f1"] } } });
  expect(state.confirmed.i1!.values).toEqual({ files: ["f1"] });
  expect(state.pending).toHaveLength(1);
});

describe("comment counts", () => {
  const item = makeItem({ id: "c", commentCount: 2 });

  test("a posted update adds 1 at once, and keeps it once the server saves it", () => {
    let s = begin(initItems([item]), "o1", { kind: "comment", itemId: "c" });
    expect(viewItems(s).c?.commentCount).toBe(3);
    expect(s.confirmed.c?.commentCount).toBe(2);
    s = itemsReducer(s, { type: "commit", opId: "o1" });
    expect(s.pending).toHaveLength(0);
    expect(viewItems(s).c?.commentCount).toBe(3);
  });

  test("a refused update takes the 1 back", () => {
    let s = begin(initItems([item]), "o1", { kind: "comment", itemId: "c" });
    s = itemsReducer(s, { type: "rollback", opId: "o1" });
    expect(viewItems(s).c?.commentCount).toBe(2);
  });

  // An edit's reply is computed after the comment was saved (or before it), so its count can't be trusted mid-post.
  test("an edit's reply keeps the shown count, so a pending update is never counted twice or lost", () => {
    let s = begin(initItems([item]), "o1", { kind: "comment", itemId: "c" });
    s = begin(s, "o2", { kind: "update", itemId: "c", name: "Renamed" });
    s = itemsReducer(s, { type: "commit", opId: "o2", item: { ...item, name: "Renamed", commentCount: 3 } });
    expect(viewItems(s).c?.commentCount).toBe(3);
    s = itemsReducer(s, { type: "commit", opId: "o1" });
    expect(viewItems(s).c?.commentCount).toBe(3);
    expect(viewItems(s).c?.name).toBe("Renamed");
    // A stale reply (the count from before the post) doesn't take it back either.
    s = begin(s, "o3", { kind: "update", itemId: "c", name: "Again" });
    s = itemsReducer(s, { type: "commit", opId: "o3", item: { ...item, name: "Again", commentCount: 2 } });
    expect(viewItems(s).c?.commentCount).toBe(3);
    s = itemsReducer(s, { type: "adopt", item: { ...item, commentCount: 2 } });
    expect(viewItems(s).c?.commentCount).toBe(3);
  });

  test("a new item takes the server's count, and a reload brings the true one", () => {
    let s = itemsReducer(initItems([]), { type: "adopt", item: { ...item, commentCount: 0 } });
    expect(viewItems(s).c?.commentCount).toBe(0);
    s = itemsReducer(s, { type: "reset", items: [{ ...item, commentCount: 5 }] });
    expect(viewItems(s).c?.commentCount).toBe(5);
  });
});

describe("bulk ops", () => {
  const a = makeItem({ id: "a", groupId: "g1", position: 1, values: { status: "l1" } });
  const b = makeItem({ id: "b", groupId: "g1", position: 2 });
  const sub = makeItem({ id: "s", parentId: "a", groupId: "g1", position: 1 });
  const there = makeItem({ id: "t", groupId: "g2", position: 5 });

  test("a bulk update sets the values on every item at once, and commit keeps the server's items", () => {
    let s = begin(initItems([a, b]), "o1", { kind: "bulkUpdate", itemIds: ["a", "b"], values: { status: "l2" } });
    expect(viewItems(s).a?.values.status).toBe("l2");
    expect(viewItems(s).b?.values.status).toBe("l2");
    s = itemsReducer(s, { type: "commit", opId: "o1", items: [{ ...a, values: { status: "l2" }, updatedAt: "x" }, { ...b, values: { status: "l2" } }] });
    expect(s.pending).toHaveLength(0);
    expect(s.confirmed.a).toMatchObject({ values: { status: "l2" }, updatedAt: "x" });
  });

  test("a bulk move puts the items after the group's last item, in the order given, with their subitems", () => {
    const s = begin(initItems([a, b, sub, there]), "o1", { kind: "bulkMove", itemIds: ["b", "a"], groupId: "g2" });
    const view = viewItems(s);
    expect(view.b).toMatchObject({ groupId: "g2", position: 6 });
    expect(view.a).toMatchObject({ groupId: "g2", position: 7 });
    expect(view.s?.groupId).toBe("g2");
    const back = itemsReducer(s, { type: "rollback", opId: "o1" });
    expect(viewItems(back).a).toMatchObject({ groupId: "g1", position: 1 });
  });

  test("a committed bulk move keeps the server's positions and moves the subitems", () => {
    let s = begin(initItems([a, sub, there]), "o1", { kind: "bulkMove", itemIds: ["a"], groupId: "g2" });
    s = itemsReducer(s, { type: "commit", opId: "o1", items: [{ ...a, groupId: "g2", position: 9 }] });
    expect(s.confirmed.a).toMatchObject({ groupId: "g2", position: 9 });
    expect(s.confirmed.s?.groupId).toBe("g2");
  });

  test("a bulk delete hides the items and their subitems, and commit removes them", () => {
    let s = begin(initItems([a, b, sub, there]), "o1", { kind: "bulkDelete", itemIds: ["a", "b"] });
    expect(Object.keys(viewItems(s))).toEqual(["t"]);
    s = itemsReducer(s, { type: "commit", opId: "o1" });
    expect(Object.keys(s.confirmed)).toEqual(["t"]);
  });

  test("an item leaving for another board hides with its subitems, comes back on rollback, and commit removes it", () => {
    let s = begin(initItems([a, b, sub, there]), "o1", { kind: "leave", itemId: "a" });
    s = begin(s, "o2", { kind: "leave", itemId: "b" });
    expect(Object.keys(viewItems(s))).toEqual(["t"]);
    // The server's item now belongs to the other board: it must not come back into this one.
    s = itemsReducer(s, { type: "commit", opId: "o1", item: { ...a, boardId: "other" } });
    s = itemsReducer(s, { type: "rollback", opId: "o2" });
    expect(Object.keys(viewItems(s)).sort()).toEqual(["b", "t"]);
  });

  test("a move with a position sets it at once", () => {
    const s = begin(initItems([a]), "o1", { kind: "move", itemId: "a", groupId: "g1", position: 1.5 });
    expect(viewItems(s).a?.position).toBe(1.5);
  });
});

describe("duplicates", () => {
  test("the copy's name ends in “copy”, cut so it stays within 500 characters", () => {
    expect(duplicateName("Write brief")).toBe("Write brief copy");
    const long = duplicateName("x".repeat(500));
    expect(long).toHaveLength(500);
    expect(long.endsWith(" copy")).toBe(true);
  });

  test("the copy goes between the original and the next row, or stays at the end", () => {
    const original = makeItem({ id: "o", position: 2 });
    const rows = [makeItem({ position: 1 }), original, makeItem({ position: 3 }), makeItem({ position: 8 })];
    expect(positionAfter(original, rows)).toBe(2.5);
    expect(positionAfter(makeItem({ position: 8 }), rows)).toBeNull();
    expect(positionAfter(makeItem({ position: 1 }), [makeItem({ position: 1 + Number.EPSILON })])).toBeNull();
  });
});
