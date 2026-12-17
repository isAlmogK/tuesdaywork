import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { checkDescription, type ImportTarget } from "../src/import/check.ts";
import { type BoardDescription, BoardDescriptionSchema, type BoardDescriptionInput, labelColor } from "../src/import/description.ts";

type Draft = Omit<BoardDescriptionInput, "workspaceId">;
const workspaceId = randomUUID();
const check = (d: Draft, emails: string[] = []) => checkDescription(BoardDescriptionSchema.parse({ workspaceId, ...d }), emails);

const base = (): Draft => ({
  name: "Launch",
  columns: [
    { title: "Status", type: "status", labels: [{ name: "Working on it", color: "orange" }, { name: "Done", color: "green" }, { name: "Stuck", color: "red" }] },
    { title: "Owner", type: "people" },
    { title: "Due", type: "date" },
    { title: "Budget", type: "numbers" },
    { title: "Span", type: "timeline" },
    { title: "Tags", type: "tags" },
    { title: "Done?", type: "checkbox" },
  ],
  groups: [{ name: "Todo" }],
  items: [{
    group: "todo", name: " Write brief ",
    values: { status: "done", Owner: "Dana@Example.com, sam@example.com", Due: "2026-11-20T09:00:00Z", Budget: "1,200", Span: "2026-11-01 - 2026-11-05", Tags: "a, b", "Done?": "yes" },
  }],
});

test("plain values become checked values", () => {
  const r = check(base(), ["dana@example.com"]);
  expect(r.problems).toEqual([]);
  expect(r.board.items[0]).toEqual({
    group: "Todo", name: "Write brief", subitems: [],
    values: {
      Status: "Done", Owner: ["dana@example.com", "sam@example.com"], Due: "2026-11-20", Budget: 1200,
      Span: { from: "2026-11-01", to: "2026-11-05" }, Tags: ["a", "b"], "Done?": true,
    },
  });
  expect(r.unmatchedPeople).toEqual(["sam@example.com"]);
  expect(r.board.groups).toEqual([{ name: "Todo", color: "blue" }]);
  expect(r.board.columns[0]).toEqual({
    title: "Status", type: "status", readOnly: false, importedType: null,
    labels: [{ name: "Working on it", color: "orange" }, { name: "Done", color: "green" }, { name: "Stuck", color: "red" }],
  });
});

test("every problem comes back at once, each with its path", () => {
  const d = base();
  d.items = [
    { group: "Todo", name: "", values: {} },
    { group: "Todo", name: "Book venue", values: { Status: "Blocked", Nope: 1, Due: "next week", Owner: "not-an-email", Budget: "lots" } },
    { group: "Someday", name: "Send invites", values: {} },
  ];
  expect(check(d).problems).toEqual([
    { path: "items[0].name", message: "An item needs a name" },
    { path: "items[1].values.Status", message: '"Blocked" is not one of Working on it, Done, Stuck' },
    { path: "items[1].values.Nope", message: 'There is no column "Nope"' },
    { path: "items[1].values.Due", message: '"next week" is not a date (YYYY-MM-DD)' },
    { path: "items[1].values.Owner", message: '"not-an-email" is not an email address (people are matched by email)' },
    { path: "items[1].values.Budget", message: '"lots" is not a number' },
    { path: "items[2].group", message: '"Someday" is not one of the groups: Todo' },
  ]);
});

test("labels come from the values when a column has none; unknown types become read-only text; file columns become links", () => {
  const r = check({
    name: "Board",
    columns: [{ title: "Stage", type: "status" }, { title: "Total", type: "formula" }, { title: "Files", type: "file" }, { title: "Attachments", type: "files" }],
    groups: [{ name: "G" }],
    items: [
      { group: "G", name: "A", values: { Stage: "Draft", Total: 12, Files: "https://x.test/a.pdf", Attachments: ["https://x.test/1", "https://x.test/2"] } },
      { group: "G", name: "B", values: { Stage: "draft", Total: "=SUM()" } },
      { group: "G", name: "C", values: { Stage: "Live" } },
    ],
  });
  expect(r.problems).toEqual([]);
  expect(r.board.columns).toEqual([
    { title: "Stage", type: "status", labels: [{ name: "Draft", color: "blue" }, { name: "Live", color: "green" }], readOnly: false, importedType: null },
    { title: "Total", type: "text", labels: [], readOnly: true, importedType: "formula" },
    { title: "Files", type: "link", labels: [], readOnly: false, importedType: "file" },
    { title: "Attachments", type: "long_text", labels: [], readOnly: false, importedType: "files" },
  ]);
  expect(r.board.items.map((i) => i.values)).toEqual([
    { Stage: "Draft", Total: "12", Files: { url: "https://x.test/a.pdf" }, Attachments: "https://x.test/1\nhttps://x.test/2" },
    { Stage: "Draft", Total: "=SUM()" },
    { Stage: "Live" },
  ]);
  expect(r.notes).toEqual([
    'The labels of "Stage" were taken from its values.',
    '"Total" (formula) isn\'t a Tuesday column type, so it comes in as read-only text.',
    '"Files" is a file column: its files come in as links.',
    '"Attachments" is a file column: its files come in as links.',
  ]);
});

test("subitems are checked against the subitem columns", () => {
  const r = check({
    name: "B", subitemColumns: [{ title: "Rating", type: "rating" }], groups: [{ name: "G" }],
    items: [{ group: "G", name: "Parent", subitems: [{ name: "Child", values: { Rating: 8 } }, { name: "Bad", values: { Rating: 11, Status: "x" } }] }],
  });
  expect(r.board.subitemColumns).toEqual([{ title: "Rating", type: "rating", labels: [], readOnly: false, importedType: null, max: 10 }]);
  expect(r.problems).toEqual([
    { path: "items[0].subitems[1].values.Rating", message: '"11" is not a rating from 0 to 10' },
    { path: "items[0].subitems[1].values.Status", message: 'There is no column "Status"' },
  ]);
});

test("limits: 20,000 rows and 100 columns", () => {
  const items = Array.from({ length: 20_001 }, (_, i) => ({ group: "G", name: `Row ${i}` }));
  expect(check({ name: "Big", groups: [{ name: "G" }], items }).problems).toEqual([
    { path: "items", message: "An import can have at most 20,000 rows, items and subitems together (this one has 20,001)" },
  ]);
  const columns = Array.from({ length: 101 }, (_, i) => ({ title: `C${i}`, type: "text" }));
  expect(check({ name: "Wide", columns, groups: [{ name: "G" }], items: [{ group: "G", name: "A" }] }).problems).toEqual([
    { path: "columns", message: "An import can have at most 100 columns, item and subitem columns together (this one has 101)" },
  ]);
});

test("board, group and column problems", () => {
  expect(check({ name: " ", groups: [], items: [] }).problems).toEqual([
    { path: "name", message: "The board needs a name" },
    { path: "items", message: "There are no items to import" },
    { path: "groups", message: "Add at least one group" },
  ]);
  expect(check({
    name: "B", columns: [{ title: "A", type: "text" }, { title: "a", type: "text" }], groups: [{ name: "G" }, { name: "g" }],
    items: [{ group: "G", name: "x" }],
  }).problems).toEqual([
    { path: "columns[1].title", message: 'There is already a column "a"' },
    { path: "groups[1].name", message: 'There is already a group "g"' },
  ]);
});

// Hostile and malformed input: the checker reports problems and never throws or stalls.

test("names like __proto__ and constructor are refused as titles and safe as labels", () => {
  expect([labelColor("constructor", 0), labelColor("toString", 1), labelColor("__proto__", 2)]).toEqual(["blue", "green", "orange"]);
  const r = check({
    name: "B",
    columns: [{ title: "__proto__", type: "text" }, { title: "constructor", type: "text" }, { title: "prototype", type: "text" }, { title: "Stage", type: "status" }],
    groups: [{ name: "G" }],
    items: [{ group: "G", name: "A", values: { Stage: "constructor", constructor: "x" } as Record<string, unknown> }, { group: "G", name: "B", values: { Stage: "toString" } }],
  });
  expect(r.problems).toEqual([
    { path: "columns[0].title", message: '"__proto__" can\'t be a column title' },
    { path: "columns[1].title", message: '"constructor" can\'t be a column title' },
    { path: "columns[2].title", message: '"prototype" can\'t be a column title' },
  ]);
  expect(r.board.columns[3]!.labels).toEqual([{ name: "constructor", color: "blue" }, { name: "toString", color: "green" }]);
  expect(r.board.items.map((i) => i.values)).toEqual<Record<string, unknown>[]>([{ Stage: "constructor", constructor: "x" }, { Stage: "toString" }]);
  // zod drops a __proto__ key, so hand the checker one directly: it stays an own value, not a prototype.
  const desc: BoardDescription = {
    workspaceId, name: "B", columns: [{ title: "__proto__", type: "text" }], subitemColumns: [], groups: [{ name: "G" }],
    items: [{ group: "G", name: "A", values: JSON.parse('{"__proto__": "kept"}') as Record<string, unknown>, subitems: [] }],
  };
  const values = checkDescription(desc, []).board.items[0]!.values;
  expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
  expect(Object.entries(values)).toEqual([["__proto__", "kept"]]);
});

test("deeply nested cells are a problem, not a crash", () => {
  let list: unknown = "x";
  let obj: unknown = "x";
  for (let i = 0; i < 20_000; i++) [list, obj] = [[list], { a: obj }];
  const r = check({
    name: "B",
    columns: [{ title: "Notes", type: "text" }, { title: "Total", type: "formula" }, { title: "Stage", type: "status" }, { title: "Files", type: "file" }],
    groups: [{ name: "G" }],
    items: [
      { group: "G", name: "A", values: { Notes: list, Total: obj, Stage: list, Files: obj } },
      { group: "G", name: "B", values: { Notes: [[["three levels"]]], Stage: "Live" } },
    ],
  });
  expect(r.problems).toEqual(["Notes", "Total", "Stage", "Files"].map((t) => ({ path: `items[0].values.${t}`, message: "is too deeply nested" })));
  expect(r.board.items[1]!.values).toEqual({ Notes: "three levels", Stage: "Live" });
  expect(r.board.columns[2]!.labels).toEqual([{ name: "Live", color: "blue" }]);
});

test("a huge whitespace timeline is refused quickly", () => {
  const span = `2026-11-01${" ".repeat(100_000)}x`;
  const started = performance.now();
  const r = check({ ...base(), items: [{ group: "Todo", name: "A", values: { Span: span } }] });
  expect(performance.now() - started).toBeLessThan(2000); // the quadratic regex took 13.8 s, so this still catches it
  expect(r.problems).toEqual([{ path: "items[0].values.Span", message: `"${span.slice(0, 80)}…" is not a timeline ({ from, to } as YYYY-MM-DD)` }]);
});

test("dates, numbers and ratings are strict", () => {
  const r = check({
    ...base(),
    subitemColumns: [{ title: "Score", type: "rating" }],
    items: [
      { group: "Todo", name: "A", values: { Due: "2026-11-20T09:00", Budget: "1,234.5" }, subitems: [{ name: "s", values: { Score: "4" } }] },
      { group: "Todo", name: "B", values: { Due: "2026-11-20 09:00:00+02:00", Budget: "-3.5e2" }, subitems: [{ name: "s", values: { Score: "0x5" } }] },
      { group: "Todo", name: "C", values: { Due: "2026-11-20Tgarbage", Budget: "12,5" }, subitems: [{ name: "s", values: { Score: "4,0" } }] },
      { group: "Todo", name: "D", values: { Due: "2026-11-20T25:00", Budget: "1,2,3" } },
      { group: "Todo", name: "E", values: { Budget: "0x1F" } },
    ],
  });
  expect(r.problems).toEqual([
    { path: "items[1].subitems[0].values.Score", message: '"0x5" is not a rating from 0 to 5' },
    { path: "items[2].values.Due", message: '"2026-11-20Tgarbage" is not a date (YYYY-MM-DD)' },
    { path: "items[2].values.Budget", message: '"12,5" is not a number' },
    { path: "items[2].subitems[0].values.Score", message: '"4,0" is not a rating from 0 to 5' },
    { path: "items[3].values.Due", message: '"2026-11-20T25:00" is not a date (YYYY-MM-DD)' },
    { path: "items[3].values.Budget", message: '"1,2,3" is not a number' },
    { path: "items[4].values.Budget", message: '"0x1F" is not a number' },
  ]);
  expect(r.board.items.slice(0, 2).map((i) => i.values)).toEqual([{ Due: "2026-11-20", Budget: 1234.5 }, { Due: "2026-11-20", Budget: -350 }]);
  expect(r.board.items[0]!.subitems[0]!.values).toEqual({ Score: 4 });
});

test("file links can hold commas and spaces", () => {
  const r = check({
    name: "B", columns: [{ title: "Files", type: "file" }, { title: "Attachments", type: "files" }], groups: [{ name: "G" }],
    items: [
      { group: "G", name: "A", values: { Files: "https://x.test/a,b.pdf", Attachments: "https://x.test/1,2.pdf\nhttps://x.test/3.pdf" } },
      { group: "G", name: "B", values: { Files: "https://x.test/my file.pdf", Attachments: ["https://x.test/4,5.pdf"] } },
    ],
  });
  expect(r.problems).toEqual([]);
  expect(r.board.columns.map((c) => c.type)).toEqual(["link", "long_text"]);
  expect(r.board.items.map((i) => i.values)).toEqual([
    { Files: { url: "https://x.test/a,b.pdf" }, Attachments: "https://x.test/1,2.pdf\nhttps://x.test/3.pdf" },
    { Files: { url: "https://x.test/my file.pdf" }, Attachments: "https://x.test/4,5.pdf" },
  ]);
});

test("echoed values are cut to 80 characters", () => {
  const long = "x".repeat(500);
  const r = check({ ...base(), items: [{ group: "Todo", name: "A", values: { Status: long, [long]: 1 } }] });
  expect(r.problems).toEqual([
    { path: "items[0].values.Status", message: `"${"x".repeat(80)}…" is not one of Working on it, Done, Stuck` },
    { path: `items[0].values.${long}`, message: `There is no column "${"x".repeat(80)}…"` },
  ]);
});

test("the problems list stops at 500 with a count of the rest", () => {
  const items = Array.from({ length: 600 }, (_, i) => ({ group: "Todo", name: `Row ${i}`, values: { Budget: "lots" } }));
  const problems = check({ ...base(), items }).problems;
  expect(problems).toHaveLength(501);
  expect(problems[499]).toEqual({ path: "items[499].values.Budget", message: '"lots" is not a number' });
  expect(problems[500]).toEqual({ path: "", message: "…and 100 more problems" });
  expect(check({ ...base(), items }).problemCount).toBe(600);
});

test("a 20,000 × 100 description checks in under 8 seconds", () => {
  const kinds = [
    { type: "text", value: (i: number) => `Note ${i}` },
    { type: "numbers", value: (i: number) => `${i % 1000},000.5` },
    { type: "status", value: (i: number) => ["Done", "Stuck"][i % 2], labels: [{ name: "Done" }, { name: "Stuck" }] },
    { type: "date", value: () => "2026-11-20T09:00:00Z" },
    { type: "people", value: (i: number) => `user${i % 50}@example.com` },
    { type: "checkbox", value: (i: number) => i % 2 === 0 },
    { type: "tags", value: () => "a, b, c" },
    { type: "timeline", value: () => "2026-11-01 - 2026-11-05" },
    { type: "link", value: (i: number) => `https://x.test/${i}` },
    { type: "rating", value: (i: number) => i % 6 },
  ];
  const columns = Array.from({ length: 100 }, (_, c) => ({ title: `C${c}`, type: kinds[c % 10]!.type, labels: kinds[c % 10]!.labels }));
  const items = Array.from({ length: 20_000 }, (_, i) => {
    const values: Record<string, unknown> = {};
    for (let c = 0; c < 100; c++) values[`C${c}`] = kinds[c % 10]!.value(i);
    return { group: "G", name: `Row ${i}`, values, subitems: [] };
  });
  const desc: BoardDescription = { workspaceId, name: "Big", columns, subitemColumns: [], groups: [{ name: "G" }], items };
  const started = performance.now();
  const r = checkDescription(desc, []);
  expect(performance.now() - started).toBeLessThan(8000); // generous: CI machines vary
  expect(r.problems).toEqual([]);
}, 30_000);

test("a location column takes an address or { address, lat, lng }", () => {
  const r = check({
    name: "Venues",
    columns: [{ title: "Venue", type: "location" }],
    groups: [{ name: "All" }],
    items: [
      { group: "All", name: "Typed", values: { Venue: " Lisbon " } },
      { group: "All", name: "Found", values: { Venue: { address: "Porto", lat: 41.15, lng: -8.61 } } },
      { group: "All", name: "Bad", values: { Venue: { address: "Bad", lat: 200, lng: 0 } } },
    ],
  });
  expect(r.board.items.slice(0, 2).map((i) => i.values.Venue)).toEqual([{ address: "Lisbon" }, { address: "Porto", lat: 41.15, lng: -8.61 }]);
  expect(r.problems).toEqual([{ path: "items[2].values.Venue", message: "Coordinates are out of range (lat -90 to 90, lng -180 to 180)" }]);
});

test("a location with null or empty coordinates keeps only the address; one coordinate alone is a problem", () => {
  const r = check({
    name: "Venues",
    columns: [{ title: "Venue", type: "location" }],
    groups: [{ name: "All" }],
    items: [
      { group: "All", name: "Null", values: { Venue: { address: "Faro", lat: null, lng: null } } },
      { group: "All", name: "Empty", values: { Venue: { address: "Faro", lat: "", lng: " " } } },
      { group: "All", name: "Half", values: { Venue: { address: "Faro", lat: 37.02, lng: null } } },
    ],
  });
  expect(r.board.items.slice(0, 2).map((i) => i.values.Venue)).toEqual([{ address: "Faro" }, { address: "Faro" }]);
  expect(r.problems).toEqual([{ path: "items[2].values.Venue", message: "Coordinates are out of range (lat -90 to 90, lng -180 to 180)" }]);
});

// Append mode: the description adds items to an existing board.
const boardId = randomUUID();
const target = (): ImportTarget => ({
  id: boardId, workspaceId, name: "Investors",
  groups: [{ name: "Warm" }, { name: "Cold" }],
  columns: [
    { title: "Stage", scope: "item", type: "status", settings: { labels: [{ id: "l1", name: "Intro", color: "blue" }, { id: "l2", name: "Done", color: "green" }], doneLabelIds: ["l2"] } },
    { title: "Amount", scope: "item", type: "numbers", settings: {} },
    { title: "Score", scope: "item", type: "text", settings: { readOnly: true, importedType: "formula" } },
    { title: "Deck", scope: "item", type: "files", settings: {} },
    { title: "Tags", scope: "item", type: "dropdown", settings: { options: [{ id: "o1", name: "SaaS", color: "teal" }] } },
    { title: "Stage", scope: "subitem", type: "status", settings: { labels: [{ id: "s1", name: "Open", color: "gray" }] } },
  ],
});
const append = (d: Omit<BoardDescriptionInput, "workspaceId" | "name">, emails: string[] = []) =>
  checkDescription(BoardDescriptionSchema.parse({ boardId, ...d }), emails, target());

test("without boardId a description needs a workspaceId", () => {
  const r = checkDescription(BoardDescriptionSchema.parse({ name: "X", groups: [{ name: "A" }], items: [{ group: "A", name: "One" }] }), []);
  expect(r.problems).toEqual([{ path: "workspaceId", message: "Pass workspaceId to create a board, or boardId to add to one" }]);
});

test("append: values match the board's columns and groups without listing them", () => {
  const r = append({ items: [{ group: "cold", name: "Acme", values: { stage: "done", Amount: "1,000", Score: 7 }, subitems: [{ name: "Call", values: { Stage: "Open" } }] }] });
  expect(r.problems).toEqual([]);
  expect(r.board).toMatchObject({ workspaceId, name: "Investors", append: { boardId, groups: [], labels: [] } });
  expect(r.board.items[0]).toMatchObject({ group: "Cold", values: { Stage: "Done", Amount: 1000, Score: "7" }, subitems: [{ values: { Stage: "Open" } }] });
  expect(r.board.columns.map((c) => c.title)).toEqual(["Stage", "Amount", "Score", "Tags"]);
});

test("append: listed columns must be on the board with the same type", () => {
  const r = append({
    columns: [{ title: "stage", type: "status" }, { title: "Amount", type: "text" }, { title: "Score", type: "formula" }, { title: "Owner", type: "people" }],
    groups: [{ name: "Warm" }],
    items: [{ group: "Warm", name: "Acme", values: { Deck: "https://x.test/deck.pdf" } }],
  });
  expect(r.problems).toEqual([
    { path: "columns[1].type", message: '"Amount" is a numbers column on the board, not text' },
    { path: "columns[3].title", message: 'There is no column "Owner" on the board. Add it with columns_create, or leave it out' },
    { path: "items[0].values.Deck", message: 'Column "Deck" (files) can\'t be imported into' },
  ]);
});

test("append: missing labels and groups are added, with notes", () => {
  const r = append({
    columns: [{ title: "Tags", type: "dropdown", labels: [{ name: "Fintech", color: "purple" }] }],
    groups: [{ name: "Warm" }, { name: "Closed", color: "green" }],
    items: [
      { group: "Closed", name: "Acme", values: { Stage: "Term sheet", Tags: "SaaS, fintech" } },
      { group: "Warm", name: "Beta", values: { Stage: "intro" }, subitems: [{ name: "Call", values: { Stage: "Booked" } }] },
    ],
  });
  expect(r.problems).toEqual([]);
  expect(r.board.append).toEqual({
    boardId,
    groups: [{ name: "Closed", color: "green" }],
    labels: [
      { scope: "item", title: "Stage", labels: [{ name: "Term sheet", color: labelColor("Term sheet", 2) }] },
      { scope: "item", title: "Tags", labels: [{ name: "Fintech", color: "purple" }] },
      { scope: "subitem", title: "Stage", labels: [{ name: "Booked", color: labelColor("Booked", 1) }] },
    ],
  });
  expect(r.board.items.map((i) => i.values)).toEqual([{ Stage: "Term sheet", Tags: ["SaaS", "Fintech"] }, { Stage: "Intro" }]);
  expect(r.notes).toEqual([
    'Label "Term sheet" will be added to "Stage".',
    'Label "Fintech" will be added to "Tags".',
    'Label "Booked" will be added to subitem column "Stage".',
    'Group "Closed" will be added to the board.',
  ]);
});

test("append: an unknown group, another workspace and too many labels are problems", () => {
  const labels = Array.from({ length: 40 }, (_, i) => ({ name: `L${i}` }));
  const r = checkDescription(BoardDescriptionSchema.parse({
    boardId, workspaceId: randomUUID(), columns: [{ title: "Stage", type: "status", labels }], items: [{ group: "Someday", name: "Acme" }],
  }), [], target());
  expect(r.problems).toEqual([
    { path: "workspaceId", message: "The board is in another workspace" },
    { path: "columns[0].labels", message: "A column can have at most 40 labels (this one has 42)" },
    { path: "items[0].group", message: '"Someday" is not one of the groups: Warm, Cold' },
  ]);
});

test("append: several files can't go into a board link column", () => {
  const t = target();
  t.columns.push({ title: "Attachment", scope: "item", type: "link", settings: {} });
  const desc = (cell: unknown) => BoardDescriptionSchema.parse({ boardId, columns: [{ title: "Attachment", type: "file" }], items: [{ group: "Warm", name: "Acme", values: { Attachment: cell } }] });
  expect(checkDescription(desc("https://x.test/a.pdf"), [], t).problems).toEqual([]);
  expect(checkDescription(desc(["https://x.test/a.pdf", "https://x.test/b.pdf"]), [], t).problems).toEqual([{
    path: "columns[0].type",
    message: '"Attachment" is a link column on the board and holds one file, but some cells have several. Change it to long_text first, or send one file per cell',
  }]);
});

test("creation log and last updated columns parse monday's timestamps", () => {
  const r = check({
    name: "Ops",
    columns: [{ title: "Creation log", type: "creation_log" }, { title: "Last updated", type: "last_updated" }, { title: "Yearly", type: "formula" }],
    groups: [{ name: "Todo" }],
    items: [
      { group: "Todo", name: "a", values: { "Creation log": "2024-08-27 14:40:10 UTC", "Last updated": "2025-01-02", Yearly: "120" } },
      { group: "Todo", name: "b", values: { "Creation log": "last week" } },
    ],
  });
  expect(r.board.columns.map((c) => [c.type, c.readOnly])).toEqual([["created", false], ["last_updated", false], ["text", true]]);
  expect(r.board.items[0]!.values).toEqual({ "Creation log": "2024-08-27T14:40:10.000Z", "Last updated": "2025-01-02T00:00:00.000Z", Yearly: "120" });
  expect(r.problems).toEqual([{ path: "items[1].values.Creation log", message: expect.stringMatching(/"last week" is not a date-time/) }]);
});
