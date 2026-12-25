import { describe, expect, test } from "vitest";
import { COLUMN_TYPES, columnTypes, parseSettings } from "../src/columns/types.ts";
import { validateValues } from "../src/columns/validate.ts";
import { createTestAccount } from "./helpers.ts";

const status = { id: "c1", type: "status", title: "Status", settings: parseSettings("status", undefined) };
const labels = (status.settings as { labels: { id: string; name: string }[] }).labels;
const people = { id: "c2", type: "people", title: "Owner", settings: {} };
const timeline = { id: "c3", type: "timeline", title: "Timeline", settings: {} };
const progress = { id: "c4", type: "progress", title: "Progress", settings: {} };
const rating = { id: "c5", type: "rating", title: "Rating", settings: {} };
const email = { id: "c6", type: "email", title: "Email", settings: {} };
const cols = [status, people, timeline, progress, rating, email];

describe("column types", () => {
  test("there are 25 types and each has settings", () => {
    expect(COLUMN_TYPES).toHaveLength(25);
    for (const t of COLUMN_TYPES) expect(columnTypes[t].defaultSettings()).toBeTypeOf("object");
  });

  test("a Files column can't be written through values", () => {
    const filesCol = { id: "c7", type: "files", title: "Files", settings: {} };
    expect(() => validateValues([filesCol], { c7: ["00000000-0000-4000-8000-000000000000"] }, new Set())).toThrow(/files\.upload/);
    expect(() => validateValues([filesCol], { c7: null }, new Set())).toThrow(/files\.delete/);
  });

  test("read-only imported columns refuse writes unless the importer allows them", () => {
    const formula = { id: "c8", type: "text", title: "Total", settings: { readOnly: true, importedType: "formula" } };
    expect(() => validateValues([formula], { c8: "12" }, new Set())).toThrow(/Total is read-only/);
    expect(validateValues([formula], { c8: "12" }, new Set(), { allowReadOnly: true })).toEqual({ c8: "12" });
  });

  test("status defaults to To Do, In Progress, Stuck, Backlog and Done, with Done as the done label", () => {
    expect(labels.map((l) => l.name)).toEqual(["To Do", "In Progress", "Stuck", "Backlog", "Done"]);
    const settings = columnTypes.status.defaultSettings() as { labels: { id: string; name: string; color: string }[]; doneLabelId: string };
    expect(settings.labels.map((l) => l.color)).toEqual(["blue", "orange", "red", "gray", "green"]);
    expect(settings.labels.find((l) => l.id === settings.doneLabelId)?.name).toBe("Done");
  });

  test("accepts a valid status label id and clears with null", () => {
    expect(validateValues(cols, { c1: labels[1]!.id }, new Set())).toEqual({ c1: labels[1]!.id });
    expect(validateValues(cols, { c1: null }, new Set())).toEqual({ c1: null });
  });

  test("rejects an unknown status label with the allowed names", () => {
    expect(() => validateValues(cols, { c1: "nope" }, new Set())).toThrow(/To Do, In Progress, Stuck, Backlog, Done/);
  });

  test("people must be members of the account", () => {
    expect(validateValues(cols, { c2: ["u1"] }, new Set(["u1"]))).toEqual({ c2: ["u1"] });
    expect(() => validateValues(cols, { c2: ["u9"] }, new Set(["u1"]))).toThrow(/not a member/);
  });

  test("timeline needs from <= to", () => {
    expect(() => validateValues(cols, { c3: { from: "2026-12-10", to: "2026-12-01" } }, new Set())).toThrow(/from/);
    expect(validateValues(cols, { c3: { from: "2026-12-01", to: "2026-12-10" } }, new Set())).toBeTruthy();
  });

  test("computed columns cannot be written", () => {
    expect(() => validateValues(cols, { c4: 50 }, new Set())).toThrow(/computed/);
  });

  test("rating is 0 to 5 and email must be valid", () => {
    expect(() => validateValues(cols, { c5: 7 }, new Set())).toThrow();
    expect(() => validateValues(cols, { c6: "not-an-email" }, new Set())).toThrow();
  });

  test("phone numbers may carry an extension", () => {
    const phone = { id: "ph", type: "phone", title: "Phone", settings: {} };
    for (const ok of ["+1 (555) 123-4567", "555.123.4567", "555-123-4567 ext 2", "555-123-4567 ext. 12", "+1 555 123 4567 x3", "020 7946 0018 #204", "555 1234 EXT 9"]) {
      expect(validateValues([phone], { ph: ok }, new Set())).toEqual({ ph: ok });
    }
    for (const bad of ["call me", "12", "555-1234 ext", "555-1234 ext 1234567"]) {
      expect(() => validateValues([phone], { ph: bad }, new Set())).toThrow();
    }
  });

  test("unknown column ids are rejected", () => {
    expect(() => validateValues(cols, { zzz: 1 }, new Set())).toThrow(/Unknown column/);
  });
});

describe("column settings (Plan 2c)", () => {
  test("every type accepts a width from 80 to 600", () => {
    for (const t of COLUMN_TYPES) {
      expect(parseSettings(t, { width: 240 }).width, t).toBe(240);
      expect(() => parseSettings(t, { width: 79 }), t).toThrow();
      expect(() => parseSettings(t, { width: 601 }), t).toThrow();
    }
  });

  test("formula and rollup keep a group summary, and leave it unset by default", () => {
    expect(parseSettings("formula", { expression: "1 + 1", summary: "avg" }).summary).toBe("avg");
    expect(parseSettings("rollup", { function: "max", summary: "none" }).summary).toBe("none");
    expect("summary" in parseSettings("formula", undefined)).toBe(false);
    expect("summary" in parseSettings("rollup", undefined)).toBe(false);
    expect(() => parseSettings("formula", { summary: "median" })).toThrow();
    // null removes it, back to the default.
    expect("summary" in parseSettings("rollup", { summary: null }, { function: "sum", summary: "avg" })).toBe(false);
  });

  test("status and priority keep a doneLabelId that must be one of their labels", () => {
    const s = parseSettings("status", undefined);
    expect(parseSettings("status", { width: 200 }, s)).toEqual({ ...s, width: 200 });
    const done = (s.labels as { id: string; name: string }[]).find((l) => l.name === "Done")!;
    expect(parseSettings("status", { ...s, doneLabelId: done.id }).doneLabelId).toBe(done.id);
    expect(() => parseSettings("priority", { doneLabelId: "nope" })).toThrow(/doneLabelId/);
  });

  test("status and priority keep doneLabelIds that must each be one of their labels; [] means none", () => {
    const s = parseSettings("status", undefined);
    const ids = (s.labels as { id: string }[]).map((l) => l.id);
    const two = parseSettings("status", { doneLabelIds: [ids[1], ids[2]] }, s);
    expect(two.doneLabelIds).toEqual([ids[1], ids[2]]);
    // Setting the list removes the older single doneLabelId (Done, the last default label).
    expect(s.doneLabelId).toBe(ids[4]);
    expect(two).not.toHaveProperty("doneLabelId");
    expect(parseSettings("status", { width: 200 }, two)).toEqual({ ...two, width: 200 });
    expect(parseSettings("status", { doneLabelIds: [] }, s).doneLabelIds).toEqual([]);
    expect(() => parseSettings("status", { doneLabelIds: [ids[0], "nope"] }, s)).toThrow(/doneLabelIds/);
    const p = parseSettings("priority", undefined);
    const first = (p.labels as { id: string }[])[0]!.id;
    expect(parseSettings("priority", { doneLabelIds: [first] }, p).doneLabelIds).toEqual([first]);
    expect(() => parseSettings("priority", { doneLabelIds: ["nope"] }, p)).toThrow(/doneLabelIds/);
  });

  test("status keeps holdLabelIds that must each be one of its labels; [] means none; null removes it", () => {
    const s = parseSettings("status", undefined);
    const stuck = (s.labels as { id: string; name: string }[]).find((l) => l.name === "Stuck")!;
    expect(parseSettings("status", { holdLabelIds: [stuck.id] }, s).holdLabelIds).toEqual([stuck.id]);
    expect(parseSettings("status", { holdLabelIds: [] }, s).holdLabelIds).toEqual([]);
    expect(() => parseSettings("status", { holdLabelIds: [stuck.id, "nope"] }, s)).toThrow(/holdLabelIds/);
    const held = parseSettings("status", { holdLabelIds: [stuck.id] }, s);
    expect(parseSettings("status", { holdLabelIds: null }, held)).not.toHaveProperty("holdLabelIds");
    expect(parseSettings("status", undefined)).not.toHaveProperty("holdLabelIds");
  });

  test("numbers: unit, unitPosition, decimals and summary", () => {
    expect(parseSettings("numbers", undefined)).toEqual({ unit: "", unitPosition: "right", summary: "sum" });
    const stored = parseSettings("numbers", { unit: "$", decimals: 2 });
    expect(parseSettings("numbers", { width: 200 }, stored)).toEqual({ ...stored, width: 200 });
    expect(parseSettings("numbers", { decimals: null }, stored)).toEqual({ unit: "$", unitPosition: "right", summary: "sum" });
    // A numbers column saved before Plan 2c has only { unit }: the new keys come from the defaults, the unit stays.
    expect(parseSettings("numbers", { width: 200 }, { unit: "$" })).toEqual({ unit: "$", unitPosition: "right", summary: "sum", width: 200 });
    expect(() => parseSettings("numbers", { unitPosition: null }, stored)).toThrow();
    expect(parseSettings("numbers", { unit: "$", unitPosition: "left", decimals: 2, summary: "avg" }))
      .toEqual({ unit: "$", unitPosition: "left", decimals: 2, summary: "avg" });
    expect(() => parseSettings("numbers", { decimals: 5 })).toThrow();
    expect(() => parseSettings("numbers", { unitPosition: "middle" })).toThrow();
    expect(() => parseSettings("numbers", { summary: "median" })).toThrow();
  });

  test("date, people, dropdown, rating and timeline defaults", () => {
    expect(parseSettings("date", undefined)).toEqual({ includeTime: false, highlightOverdue: true });
    expect(parseSettings("people", undefined)).toEqual({ multiple: true });
    expect(parseSettings("dropdown", undefined)).toEqual({ options: [], multiple: true });
    expect(parseSettings("rating", undefined)).toEqual({ max: 5 });
    expect(parseSettings("timeline", undefined)).toEqual({ showDuration: false });
    expect(() => parseSettings("rating", { max: 4 })).toThrow();
    expect(() => parseSettings("rating", { max: 11 })).toThrow();
    expect(() => parseSettings("people", { multiple: "yes" })).toThrow();
  });

  test("rating values follow the column's max", () => {
    const ten = { id: "r10", type: "rating", title: "Score", settings: { max: 10 } };
    expect(validateValues([ten], { r10: 9 }, new Set())).toEqual({ r10: 9 });
    expect(() => validateValues([ten], { r10: 11 }, new Set())).toThrow();
    expect(() => validateValues(cols, { c5: 6 }, new Set())).toThrow(/0 to 5/);
  });

  test("people and dropdown with multiple: false take one value", () => {
    const owner = { id: "p1", type: "people", title: "Owner", settings: { multiple: false } };
    expect(() => validateValues([owner], { p1: ["u1", "u2"] }, new Set(["u1", "u2"]))).toThrow(/only one person/);
    expect(validateValues([owner], { p1: ["u1"] }, new Set(["u1"]))).toEqual({ p1: ["u1"] });
    const options = [{ id: "o1", name: "Web", color: "blue" }, { id: "o2", name: "Ads", color: "red" }];
    const channel = { id: "d1", type: "dropdown", title: "Channel", settings: { options, multiple: false } };
    expect(() => validateValues([channel], { d1: ["o1", "o2"] }, new Set())).toThrow(/only one option/);
    expect(validateValues([{ ...channel, settings: { options } }], { d1: ["o1", "o2"] }, new Set())).toEqual({ d1: ["o1", "o2"] });
  });
});

describe("column settings for My Work (Plan 3a)", () => {
  test("a new status column marks its Done label as done", () => {
    const s = parseSettings("status", {}) as { labels: { id: string; name: string }[]; doneLabelId: string };
    expect(s.doneLabelId).toBe(s.labels.find((l) => l.name === "Done")!.id);
  });

  test("people columns can opt out of My Work", () => {
    expect(parseSettings("people", { countsForMyWork: false })).toMatchObject({ countsForMyWork: false });
    expect(() => parseSettings("people", { countsForMyWork: "no" })).toThrow();
  });

  test("people columns can assign new items to their creator, off unless turned on", () => {
    expect(parseSettings("people", {})).not.toHaveProperty("defaultToCreator");
    expect(parseSettings("people", { defaultToCreator: true })).toMatchObject({ defaultToCreator: true });
    expect(() => parseSettings("people", { defaultToCreator: "yes" })).toThrow();
  });

  test("updating an old status column without doneLabelId keeps it valid", () => {
    const stored = { labels: [{ id: "a", name: "Done", color: "green" }] };
    expect(parseSettings("status", { width: 200 }, stored)).not.toHaveProperty("doneLabelId");
  });
});

test("myWorkDateRank saves on Date and Timeline columns, null removes it, and out-of-range ranks are refused", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const due = board.columns.find((c) => c.type === "date" && c.scope === "item")!;
  const tl = await a.call("columns.create", { boardId: board.id, type: "timeline", title: "Timeline" });

  const ranked = await a.call("columns.update", { columnId: due.id, settings: { myWorkDateRank: 1 } });
  expect(ranked.settings.myWorkDateRank).toBe(1);
  expect(ranked.settings.highlightOverdue).toBe(true); // other settings are kept
  expect((await a.call("columns.update", { columnId: tl.id, settings: { myWorkDateRank: 2 } })).settings.myWorkDateRank).toBe(2);
  expect((await a.call("columns.update", { columnId: due.id, settings: { myWorkDateRank: null } })).settings).not.toHaveProperty("myWorkDateRank");
  await expect(a.call("columns.update", { columnId: due.id, settings: { myWorkDateRank: 0 } })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("columns.update", { columnId: due.id, settings: { myWorkDateRank: 1.5 } })).rejects.toMatchObject({ code: "invalid" });
});
