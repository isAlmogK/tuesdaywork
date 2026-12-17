import { expect, test } from "vitest";
import type { Column } from "@/lib/types";
import { assignMeFrom, FIELDS_SHOWN, fieldValues, notAssignedNote, peopleDefault, settableColumns, visibleFields } from "./new-task-fields";

const col = (id: string, type: string, position: number, extra: Partial<Column> = {}): Column =>
  ({ id, boardId: "b1", scope: "item", type, title: id, settings: {}, position, ...extra });

test("fields are the board's settable item columns, in column order", () => {
  const columns = [
    col("due", "date", 3), col("owner", "people", 1), col("status", "status", 2),
    col("files", "files", 4), col("progress", "progress", 5), col("id", "item_id", 6),
    col("imported", "text", 7, { settings: { readOnly: true } }), col("sub", "text", 8, { scope: "subitem" }),
    col("odd", "formula", 9), col("notes", "long_text", 10), col("done", "checkbox", 11),
  ];
  expect(settableColumns(columns).map((c) => c.id)).toEqual(["owner", "status", "due", "notes", "done"]);
});

test("every editable type becomes a field", () => {
  const types = ["people", "status", "priority", "date", "timeline", "dropdown", "tags", "text", "long_text", "numbers", "rating", "checkbox", "link", "email", "phone"];
  expect(settableColumns(types.map((t, i) => col(t, t, i))).map((c) => c.type)).toEqual(types);
});

test("five fields show before More fields", () => {
  const fields = Array.from({ length: 8 }, (_, i) => col(`c${i}`, "text", i));
  expect(FIELDS_SHOWN).toBe(5);
  expect(visibleFields(fields, false)).toMatchObject({ more: 3 });
  expect(visibleFields(fields, false).shown.map((c) => c.id)).toEqual(["c0", "c1", "c2", "c3", "c4"]);
  expect(visibleFields(fields, true)).toMatchObject({ shown: fields, more: 3 });
  expect(visibleFields(fields.slice(0, 5), false)).toMatchObject({ more: 0 });
});

test("the first People column starts with me, and clearing me there means assignMe: false", () => {
  const people = { id: "pp", type: "people", scope: "item", position: 1, title: "Owner", settings: {} } as unknown as Column;
  expect(peopleDefault([people], "me")).toEqual({ pp: ["me"] });
  expect(assignMeFrom([people], { pp: ["me", "dana"] }, "me")).toBe(true);
  expect(assignMeFrom([people], { pp: ["dana"] }, "me")).toBe(false);
  expect(assignMeFrom([], {}, "me")).toBe(true);
  // The first by position, item columns only.
  const later = col("later", "people", 5);
  const sub = col("sub", "people", 0, { scope: "subitem" });
  expect(peopleDefault([later, sub, people, col("t", "text", 0)], "me")).toEqual({ pp: ["me"] });
  expect(peopleDefault([col("t", "text", 0)], "me")).toEqual({});
});

test("only fields with a value are sent, and only the board's fields", () => {
  const fields = [col("owner", "people", 1), col("due", "date", 2), col("notes", "text", 3), col("done", "checkbox", 4), col("score", "numbers", 5)];
  const draft = {
    owner: [], due: { date: "2026-12-03" }, notes: "", done: false, score: 0, gone: "from another board", stale: null,
  };
  expect(fieldValues(fields, draft)).toEqual({ due: { date: "2026-12-03" }, score: 0 });
  expect(fieldValues(fields, { owner: ["u1"], done: true, notes: "Hi" })).toEqual({ owner: ["u1"], done: true, notes: "Hi" });
});

test("the not-assigned note says why", () => {
  const owner = col("owner", "people", 1, { title: "Owner" });
  expect(notAssignedNote({ assignMe: true, assigned: true, columns: [owner] })).toBe("");
  expect(notAssignedNote({ assignMe: false, assigned: false, columns: [owner] })).toBe("");
  expect(notAssignedNote({ assignMe: true, assigned: false, columns: [] })).toBe(" (not assigned to you: the board has no People column)");
  // The board didn't load: its columns are unknown, so the note doesn't guess why.
  expect(notAssignedNote({ assignMe: true, assigned: false, columns: null })).toBe(" (not assigned to you)");
  expect(notAssignedNote({ assignMe: true, assigned: false, columns: [col("helper", "people", 2), owner, col("sub", "people", 0, { scope: "subitem" })] }))
    .toBe(" (not assigned to you: Owner takes one person)");
});
