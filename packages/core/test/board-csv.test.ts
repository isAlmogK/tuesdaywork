// packages/core/test/board-csv.test.ts
import { expect, test } from "vitest";
import { csvCell, csvText, plainText, safeText } from "../src/export/csv.ts";
import { guessColumn } from "../src/import/guess.ts";
import { parseSpreadsheet } from "../src/import/parse.ts";
import { addMember, createTestAccount, type TestAccount } from "./helpers.ts";

const bytes = (s: string) => new TextEncoder().encode(s);

async function newBoard(acct: TestAccount, name = "Launch, phase 1; final") {
  const ws = await acct.call("workspaces.create", { name: "Studio" });
  return acct.call("boards.create", { workspaceId: ws.id, name });
}
const column = (acct: TestAccount, boardId: string, type: string, title: string, over: Record<string, unknown> = {}) =>
  acct.call("columns.create", { boardId, scope: "item", type, title, ...over } as never) as Promise<{ id: string; settings: Record<string, unknown> }>;

test("cells are quoted only when they need it, and rows end in CRLF after a byte-order mark", () => {
  expect(csvCell("plain")).toBe("plain");
  expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  expect(csvCell("a,b")).toBe('"a,b"');
  expect(csvCell("two\nlines")).toBe('"two\nlines"');
  expect(csvText([["a"], ["b", "c", "d"]])).toBe("\ufeffa,,\r\nb,c,d\r\n");
});

test("text a spreadsheet would run as a formula gets an apostrophe; numbers and phone numbers don't", () => {
  for (const s of ["=1+1", "+cmd", "-2+3", "@SUM(A1)", "\tx", "'=1"]) expect(safeText(s), s).toBe(`'${s}`);
  for (const s of ["-12.5", "+1 (555) 010-0000", "a=b", "it's", "'quoted'", ""]) expect(safeText(s), s).toBe(s);
});

test("a board exports as groups, items and subitems, with names instead of ids", async () => {
  const acct = await createTestAccount();
  const mate = await addMember(acct.accountId);
  const board = await newBoard(acct);
  const col = (title: string, scope = "item") => board.columns.find((c) => c.title === title && c.scope === scope)!;
  const label = (title: string, name: string, scope = "item") => (col(title, scope).settings.labels as { id: string; name: string }[]).find((l) => l.name === name)!.id;
  const budget = await column(acct, board.id, "numbers", "Budget");
  const span = await column(acct, board.id, "timeline", "Timeline");
  const ok = await column(acct, board.id, "checkbox", "Approved");
  const twice = await column(acct, board.id, "formula", "Twice", { settings: { expression: "{Budget} * 2" } });
  await column(acct, board.id, "progress", "Progress");
  const note = await column(acct, board.id, "text", "Note");
  expect(twice.id).toBeTruthy();
  const item = await acct.call("items.create", {
    boardId: board.id, name: "Write the post", values: {
      [col("Owner").id]: [acct.userId, mate.userId], [col("Status").id]: label("Status", "Done"), [col("Due date").id]: { date: "2026-12-30", time: "09:30" },
      [budget.id]: -1200.5, [span.id]: { from: "2026-12-01", to: "2026-12-05" }, [ok.id]: true, [note.id]: "=HYPERLINK(1)",
    },
  });
  await acct.call("items.create", { boardId: board.id, name: "Outline", parentId: item.id, values: { [col("Status", "subitem").id]: label("Status", "Done", "subitem") } });
  await acct.call("items.create", { boardId: board.id, name: "Draft", parentId: item.id });
  const gone = await acct.call("items.create", { boardId: board.id, name: "Deleted" });
  await acct.call("items.delete", { itemId: gone.id });

  const out = await acct.call("boards.export", { boardId: board.id });
  expect(out.fileName).toBe("Launch, phase 1; final.csv");
  expect(out.items).toBe(3);
  const members = (await acct.call("members.list", {})).members;
  const email = (id: string) => members.find((m) => m.userId === id)!.email;
  const lines = out.csv.replace("\ufeff", "").split("\r\n");
  expect(lines[0]).toBe('"Launch, phase 1; final",,,,,,,,,,');
  expect(lines[1]).toBe("Tasks,,,,,,,,,,");
  expect(lines[2]).toBe("Name,Owner,Status,Due date,Priority,Budget,Timeline,Approved,Twice,Progress,Note");
  expect(lines[3]).toBe(`Write the post,"${email(acct.userId)}, ${email(mate.userId)}",Done,2026-12-30 09:30,,-1200.5,2026-12-01 to 2026-12-05,Yes,-2401,50%,'=HYPERLINK(1)`);
  expect(lines[4]).toBe("Subitems,Name,Owner,Status,Due date,,,,,,");
  expect(lines[5]).toBe(",Outline,,Done,,,,,,,");
  expect(lines[6]).toBe(",Draft,,,,,,,,,");
});

test("an exported board imports again with its groups, subitems, timelines and guarded text", async () => {
  const acct = await createTestAccount();
  const board = await newBoard(acct, "Round; trip");
  const span = await column(acct, board.id, "timeline", "Timeline");
  const note = await column(acct, board.id, "text", "Note");
  await acct.call("groups.create", { boardId: board.id, name: "Later" });
  const item = await acct.call("items.create", { boardId: board.id, name: "One", values: { [span.id]: { from: "2026-12-01", to: "2026-12-05" }, [note.id]: "=1+1" } });
  await acct.call("items.create", { boardId: board.id, name: "Child", parentId: item.id });
  const { csv, fileName } = await acct.call("boards.export", { boardId: board.id });
  const parsed = await parseSpreadsheet(bytes(csv), fileName);
  expect(parsed.format).toBe("monday");
  expect(parsed.skipped).toEqual([]);
  expect(parsed.description.name).toBe("Round; trip");
  expect(parsed.description.groups?.map((g) => (g as { name: string }).name).sort()).toEqual(["Later", "Tasks"]);
  expect(parsed.description.columns?.find((c) => c.title === "Timeline")?.type).toBe("timeline");
  const [one] = parsed.description.items as { name: string; values: Record<string, unknown>; subitems: { name: string }[] }[];
  expect(one!.values).toEqual({ Timeline: { from: "2026-12-01", to: "2026-12-05" }, Note: "=1+1" });
  expect(one!.subitems.map((s) => s.name)).toEqual(["Child"]);
});

test("a formula after a semicolon is guarded too, for spreadsheets that split on it, and comes back as it was", () => {
  expect(safeText("x;=1+1;ok;-5")).toBe("x;'=1+1;ok;-5");
  expect(safeText("one\n=1+1\n- two")).toBe("one\n'=1+1\n- two");
  for (const s of ["x;=1+1", ";@a;'=b", "'=1;+cmd", "a; b", "10;-5", "one\n=1+1", "- one\n- two"]) expect(plainText(safeText(s)), s).toBe(s);
});

test("an ordinary file keeps its own apostrophes", async () => {
  const parsed = await parseSpreadsheet(bytes("Task,Handle\nCall,'@maya\n"), "list.csv");
  expect(parsed.format).toBe("sheet");
  expect(JSON.stringify(parsed.description)).toContain("'@maya");
});

test("a column of 'day to day' is a timeline", () => {
  expect(guessColumn(["2026-12-01 to 2026-12-05", ""])).toEqual({ type: "timeline", labels: [] });
  expect(guessColumn(["2026-12-05 to 2026-12-01"]).type).toBe("text");
  expect(guessColumn(["2026-12-01 to later"]).type).toBe("text");
});

test("a goals board exports each goal's progress", async () => {
  const acct = await createTestAccount();
  const ws = await acct.call("workspaces.create", { name: "Studio" });
  const board = await acct.call("boards.create", { workspaceId: ws.id, name: "Goals", template: "goals" });
  const goal = board.columns.find((c) => c.type === "goal" && c.scope === "item")!;
  await acct.call("items.create", { boardId: board.id, name: "Readers", values: { [goal.id]: { measure: { kind: "manual", current: 640 }, target: 1000 } } });
  const { csv } = await acct.call("boards.export", { boardId: board.id });
  expect(csv).toContain("Readers,,640 of 1000,");
});

test("another team's board is not found", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const board = await newBoard(a);
  await expect(b.call("boards.export", { boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
});
