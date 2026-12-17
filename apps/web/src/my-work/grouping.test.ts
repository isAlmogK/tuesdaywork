import type { ActionOutput } from "@tuesday/core";
import { mergeMyWork } from "@tuesday/core/my-work-merge";
import { expect, test } from "vitest";
import type { MyWorkBoard } from "./board-picker";
import { boardSections, cursorAfterDone, groupItems, hiddenBoards, mineSections, rowOrder, sectionColor, upcomingGroups, withoutFocus } from "./grouping";
import type { MyWork, MyWorkItem } from "./types";

const item = (id: string, extra: Partial<MyWorkItem> = {}): MyWorkItem => ({
  id, name: id, boardId: "b1", boardName: "Launch", groupId: "g", parentId: null, parentName: null, values: {}, date: null,
  statusColumnId: null, priorityColumnId: null, dateStart: null, dateColumnId: null, priorityRank: null, done: false,
  snoozedUntil: null, score: 0, reasons: [], bucket: "no_date", teamId: "t1", teamName: "Harbor", ...extra,
});

const TEAMS = [{ id: "t1", name: "Harbor" }, { id: "t2", name: "Cedar Dev" }];

// One team's myWork.get result.
const raw = (items: MyWorkItem[], extra: Partial<ActionOutput<"myWork.get">> = {}): ActionOutput<"myWork.get"> => ({
  userId: "u", today: "2026-11-16", timeZone: "UTC", items, focus: [], brief: null, source: "rules", aiPending: false,
  plan: { itemIds: null, plannedAt: null, shutdownAt: null },
  buckets: [
    { key: "overdue", label: "Overdue", itemIds: items.filter((i) => i.bucket === "overdue").map((i) => i.id) },
    { key: "today", label: "Today", itemIds: items.filter((i) => i.bucket === "today").map((i) => i.id) },
    { key: "no_date", label: "Without a date", itemIds: items.filter((i) => i.bucket === "no_date").map((i) => i.id) },
  ],
  upcoming: [{ day: "2026-11-16", itemIds: ["t"] }, { day: "2026-11-17", itemIds: [] }, { day: "2026-11-18", itemIds: ["w"] }],
  later: ["l"], onHold: [],
  boards: [{ id: "b1", name: "Launch", columns: [] }, { id: "b2", name: "Ops", columns: [] }],
  ...extra,
});

const work = (items: MyWorkItem[]): MyWork => mergeMyWork([{ team: TEAMS[0]!, work: raw(items) }]);

test("date grouping puts Overdue (above Focus) then Today first, always shows Today and hides other empty ones", () => {
  const w = work([item("o", { bucket: "overdue" }), item("n")]);
  expect(groupItems(w, "date").map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([["Overdue", ["o"]], ["Today", []], ["Without a date", ["n"]]]);
  expect(groupItems(w, "date")[0]).toMatchObject({ key: "overdue", aboveFocus: true });
  expect(groupItems(w, "date")[1]).toMatchObject({ key: "today", always: true, empty: "Nothing else due today." });
  expect(groupItems(w, "date").filter((g) => g.aboveFocus).map((g) => g.key)).toEqual(["overdue"]);
  const t = work([item("t", { bucket: "today" }), item("o", { bucket: "overdue" })]);
  expect(groupItems(t, "date").map((g) => g.key)).toEqual(["overdue", "today"]);
  // No overdue items: no Overdue section.
  expect(groupItems(work([item("n")]), "date").map((g) => g.key)).toEqual(["today", "no_date"]);
});

// One team's result with these items on hold: the server leaves them out of the buckets.
const held = (items: MyWorkItem[], onHold: string[]) => {
  const r = raw(items.filter((i) => !onHold.includes(i.id)));
  return mergeMyWork([{ team: TEAMS[0]!, work: { ...r, items, onHold } }]);
};

test("On hold comes above Without a date by date and last in the other groupings, and its items stay out of the other groups", () => {
  const w = held([item("o", { bucket: "overdue" }), item("h1", { statusColumnId: "s", values: { s: "hold" } }), item("h2", { boardId: "b2", boardName: "Ops" }), item("n")], ["h2", "h1"]);
  expect(groupItems(w, "date").map((g) => [g.key, g.items.map((i) => i.id)]))
    .toEqual([["overdue", ["o"]], ["today", []], ["hold", ["h1", "h2"]], ["no_date", ["n"]]]);
  expect(groupItems(held([item("o", { bucket: "overdue" }), item("h")], ["h"]), "date").map((g) => g.key)).toEqual(["overdue", "today", "hold"]);
  expect(groupItems(w, "status").map((g) => g.label)).toEqual(["No status", "On hold"]);
  expect(groupItems(w, "priority").map((g) => g.label)).toEqual(["No priority", "On hold"]);
  expect(groupItems(w, "team").map((g) => g.label)).toEqual(["Harbor", "On hold"]);
  expect(groupItems(work([item("n")]), "team").map((g) => g.label)).toEqual(["Harbor"]);
});

test("mineSections keys sections by grouping, keeps Today and one On hold key, and leaves Focus items out", () => {
  const w = held([item("o", { bucket: "overdue" }), item("t", { bucket: "today" }), item("h")], ["h"]);
  expect(mineSections(w, "date", new Set(["t"])).map((g) => [g.key, g.items.map((i) => i.id)]))
    .toEqual([["date:overdue", ["o"]], ["date:today", []], ["hold", ["h"]]]);
  expect(mineSections(w, "date", new Set()).map((g) => Boolean(g.aboveFocus))).toEqual([true, false, false]);
  // A planned overdue item sits in Focus, so it isn't repeated in Overdue, which goes when left empty.
  expect(mineSections(w, "date", new Set(["o"])).map((g) => g.key)).toEqual(["date:today", "hold"]);
  expect(mineSections(w, "team", new Set()).some((g) => g.aboveFocus)).toBe(false);
  expect(mineSections(w, "team", new Set(["o", "t"])).map((g) => g.key)).toEqual(["hold"]);
  expect(sectionColor("hold")).toBeUndefined();
});

test("priority grouping puts unset last", () => {
  const w = work([item("a", { boardId: "b2", boardName: "Ops" }), item("b"), item("c", { priorityRank: 1 })]);
  expect(groupItems(w, "priority").map((g) => g.label)).toEqual(["Priority 1", "No priority"]);
});

const mb = (id: string, extra: Partial<MyWorkBoard> = {}): MyWorkBoard => ({
  id, name: id, workspaceName: "Marketing", teamId: "t1", teamName: "Harbor", hidden: false, color: "purple", icon: "", ...extra,
});

test("boardSections follows the boards' order and lists only boards with items, items in work order", () => {
  const w = work([item("a", { boardId: "b2" }), item("b", { boardId: "b1" }), item("c", { boardId: "b2" })]);
  const s = boardSections(w, [mb("b1"), mb("b3"), mb("b2")]);
  expect(s.map((x) => x.key)).toEqual(["board:b1", "board:b2"]);
  expect(s[1]!.items.map((i) => i.id)).toEqual(["a", "c"]);
  expect(s[0]!.board.id).toBe("b1");
});

test("boardSections leaves On hold items out", () => {
  const w = { ...work([item("a"), item("h")]), onHold: ["h"] };
  expect(boardSections(w, [mb("b1")])[0]!.items.map((i) => i.id)).toEqual(["a"]);
});

test("a board missing from the list still gets a section, last, named from its items", () => {
  const s = boardSections(work([item("a", { boardId: "bx", boardName: "Elsewhere" })]), [mb("b1")]);
  expect(s.map((x) => [x.key, x.label, x.board.color])).toEqual([["board:bx", "Elsewhere", "gray"]]);
});

test("hiddenBoards keeps hidden boards of the filtered team", () => {
  const boards = [mb("b1", { hidden: true }), mb("b2"), mb("b3", { hidden: true, teamId: "t2" })];
  expect(hiddenBoards(boards, "all").map((b) => b.id)).toEqual(["b1", "b3"]);
  expect(hiddenBoards(boards, "t2").map((b) => b.id)).toEqual(["b3"]);
});

test("upcoming labels Today and Tomorrow, keeps empty days, ends with Later", () => {
  const w = work([item("t"), item("w"), item("l")]);
  expect(upcomingGroups(w).map((g) => [g.label, g.items.length])).toEqual([["Today", 1], ["Tomorrow", 0], ["Wed 18", 1], ["Later", 1]]);
});

test("row order runs through the sections in order and skips collapsed ones; an item can show twice", () => {
  const sections = [
    { key: "focus", label: "Focus", items: [item("a")] },
    { key: "date:overdue", label: "Overdue", items: [item("a"), item("b")] },
    { key: "date:no_date", label: "Without a date", items: [item("c")] },
  ];
  expect(rowOrder(sections, new Set()).map((r) => r.key)).toEqual(["focus/a", "date:overdue/a", "date:overdue/b", "date:no_date/c"]);
  expect(rowOrder(sections, new Set(["date:overdue"])).map((r) => [r.key, r.itemId])).toEqual([["focus/a", "a"], ["date:no_date/c", "c"]]);
});

test("after done the cursor moves to the next row of another item, else the previous one", () => {
  const rows = [{ key: "focus/a", itemId: "a" }, { key: "s/a", itemId: "a" }, { key: "s/b", itemId: "b" }];
  expect(cursorAfterDone(rows, "focus/a")).toBe("s/b");
  expect(cursorAfterDone(rows, "s/b")).toBe("s/a");
  expect(cursorAfterDone(rows.slice(0, 2), "s/a")).toBeNull();
});

test("date sections have monday's colours; other groupings get a neutral bar", () => {
  expect(["overdue", "today", "this_week", "next_week", "later", "no_date"].map((b) => sectionColor(`date:${b}`)))
    .toEqual(["red", "green", "blue", "purple", "orange", "gray"]);
  expect(sectionColor("date:someday")).toBe("gray");
  expect(sectionColor("board:b1")).toBeUndefined();
  expect(sectionColor("focus")).toBeUndefined();
});

test("withoutFocus leaves Focus items out of the sections and drops sections left empty", () => {
  const w = work([item("o", { bucket: "overdue" }), item("t", { bucket: "today" }), item("n")]);
  const sections = withoutFocus(groupItems(w, "date"), new Set(["o", "n"]));
  expect(sections.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([["today", ["t"]]]);
  expect(withoutFocus(groupItems(w, "date"), new Set()).map((g) => g.key)).toEqual(["overdue", "today", "no_date"]);
  // Today stays, empty, when its items are all in Focus.
  expect(withoutFocus(groupItems(w, "date"), new Set(["t"])).map((g) => [g.key, g.items.length])).toEqual([["overdue", 1], ["today", 0], ["no_date", 1]]);
});

test("team grouping follows the order of the teams, not of the items", () => {
  const merged = mergeMyWork([
    { team: TEAMS[0]!, work: raw([item("a")], { upcoming: [], later: [], boards: [{ id: "b1", name: "Launch", columns: [] }] }) },
    { team: TEAMS[1]!, work: raw([item("b", { boardId: "b2", boardName: "Ops" })], { upcoming: [], later: [], boards: [{ id: "b2", name: "Ops", columns: [] }] }) },
  ]);
  const w: MyWork = { ...merged, items: [...merged.items].reverse() };
  expect(w.items.map((i) => i.teamId)).toEqual(["t2", "t1"]);
  expect(groupItems(w, "team").map((g) => [g.key, g.label, g.items.map((i) => i.id)])).toEqual([["t1", "Harbor", ["a"]], ["t2", "Cedar Dev", ["b"]]]);
});

// Two teams' buckets merge by score, so a section mixing teams came out of date order (Dec 3, Dec 3, Dec 6, Dec 5).
test("date sections, Upcoming and On hold list rows by date, then priority, then name, across teams", () => {
  const a = [
    item("a6", { date: "2026-11-21", bucket: "overdue", score: 50 }),
    item("a3", { date: "2026-11-18", bucket: "overdue", score: 10, priorityRank: 2 }),
  ];
  const b = [
    item("b5", { date: "2026-11-20", bucket: "overdue", score: 40, teamId: "t2", boardId: "b2" }),
    item("b3", { date: "2026-11-18", bucket: "overdue", score: 30, teamId: "t2", boardId: "b2", priorityRank: 1 }),
  ];
  const merged = mergeMyWork([
    { team: TEAMS[0]!, work: raw(a, { upcoming: [{ day: "2026-11-18", itemIds: ["a3"] }], later: ["a6"], onHold: [] }) },
    { team: TEAMS[1]!, work: raw(b, { upcoming: [{ day: "2026-11-18", itemIds: ["b3"] }], later: ["b5"], onHold: [] }) },
  ]);
  expect(groupItems(merged, "date")[0]!.items.map((i) => i.id)).toEqual(["b3", "a3", "b5", "a6"]);
  expect(upcomingGroups(merged).map((g) => g.items.map((i) => i.id))).toEqual([["b3", "a3"], ["b5", "a6"]]);
  expect(groupItems({ ...merged, onHold: ["a6", "b5"] }, "priority").at(-1)!.items.map((i) => i.id)).toEqual(["b5", "a6"]);
});

test("by date, empty sections named in keep (they have calendar events) still show, in bucket order", () => {
  const buckets = ["overdue", "today", "this_week", "next_week", "later", "no_date"].map((key) => ({ key, label: key, itemIds: [] as string[] }));
  const w = mergeMyWork([{ team: TEAMS[0]!, work: raw([item("n")], { buckets: buckets.map((b) => (b.key === "no_date" ? { ...b, itemIds: ["n"] } : b)) as never }) }]);
  expect(mineSections(w, "date", new Set()).map((g) => g.key)).toEqual(["date:today", "date:no_date"]);
  expect(mineSections(w, "date", new Set(), new Set(["next_week", "this_week"])).map((g) => g.key))
    .toEqual(["date:today", "date:this_week", "date:next_week", "date:no_date"]);
  // Other groupings have no date sections to keep.
  expect(mineSections(w, "team", new Set(), new Set(["this_week"])).map((g) => g.key)).toEqual(["team:t1"]);
});
