// packages/core/test/import-parse.test.ts
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { Readable } from "node:stream";
import { expect, test, vi } from "vitest";
import { checkDescription } from "../src/import/check.ts";
import { BoardDescriptionSchema } from "../src/import/description.ts";
import { guessColumn } from "../src/import/guess.ts";
import { cellText, parseSpreadsheet } from "../src/import/parse.ts";

const fixture = async (name: string) => new Uint8Array(await readFile(new URL(`./fixtures/${name}`, import.meta.url)));
const text = (s: string) => new TextEncoder().encode(s);

/** A one-entry zip whose headers declare `declared` as the entry's uncompressed size (true or not). */
function zip(name: string, data: Uint8Array, declared: number): Uint8Array {
  const body = deflateRawSync(data);
  const fileName = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(declared, 22);
  local.writeUInt16LE(fileName.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(declared, 24);
  central.writeUInt16LE(fileName.length, 28);
  const files = Buffer.concat([local, fileName, body]);
  const directory = Buffer.concat([central, fileName]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(files.length, 16);
  return new Uint8Array(Buffer.concat([files, directory, end]));
}

test("types are guessed from the values", () => {
  expect(guessColumn(["2026-11-20", "", "2026-12-01"])).toEqual({ type: "date", labels: [] });
  expect(guessColumn(["1,200", "3", "-4.5"])).toEqual({ type: "numbers", labels: [] });
  expect(guessColumn(["a@b.co", "c@d.io"])).toEqual({ type: "email", labels: [] });
  expect(guessColumn(["https://a.test", "http://b.test/x"])).toEqual({ type: "link", labels: [] });
  expect(guessColumn(["Done", "Stuck", "done", "Working on it"])).toEqual({ type: "status", labels: ["Done", "Stuck", "Working on it"] });
  expect(guessColumn(["a", "b", "c"])).toEqual({ type: "text", labels: [] });
  const eleven = Array.from({ length: 11 }, (_, i) => `L${i}`);
  expect(guessColumn([...eleven, ...eleven]).type).toBe("text");
  expect(guessColumn(["x".repeat(201)]).type).toBe("long_text");
  expect(guessColumn(["line\nbreak", "y"]).type).toBe("long_text");
  expect(guessColumn(["", " "])).toEqual({ type: "text", labels: [] });
  expect(guessColumn(["2026-02-30"]).type).toBe("text");
});

test("a status-like column titled Priority is a Priority column, as monday's Priority is a status there", () => {
  const values = ["High", "Low", "high", "Critical"];
  expect(guessColumn(values, "Priority")).toEqual({ type: "priority", labels: ["High", "Low", "Critical"] });
  expect(guessColumn(values, " priority ")).toEqual({ type: "priority", labels: ["High", "Low", "Critical"] });
  expect(guessColumn(values, "Urgency").type).toBe("status");
  // A Priority column of free text stays text.
  expect(guessColumn(["a", "b", "c"], "Priority").type).toBe("text");
});

test("codes, phone numbers and long IDs stay text; a status needs 3 values", () => {
  expect(guessColumn(["00123", "5"]).type).toBe("text");
  expect(guessColumn(["0501234567", "0529876543"]).type).toBe("text");
  expect(guessColumn(["12345678901234567890", "1"]).type).toBe("text");
  expect(guessColumn(["0.5", "0", "-0.25", "123456789012345"]).type).toBe("numbers");
  expect(guessColumn(["Same", "Same"]).type).toBe("text");
});

test("emails under a person title become People, matched to members by email", () => {
  expect(guessColumn(["a@b.co", "c@d.io"], "Owner")).toEqual({ type: "people", labels: [] });
  expect(guessColumn(["a@b.co, c@d.io", "c@d.io"], "Assigned to")).toEqual({ type: "people", labels: [] });
  expect(guessColumn(["a@b.co"], "Reviewers")).toEqual({ type: "people", labels: [] });
  // A contact list's emails stay emails, and names under "Owner" stay text.
  expect(guessColumn(["a@b.co", "c@d.io"], "Customer email")).toEqual({ type: "email", labels: [] });
  expect(guessColumn(["a@b.co, c@d.io"], "Customer email").type).toBe("text");
  expect(guessColumn(["Dana", "Sam", "Lee"], "Owner").type).toBe("text");
});

test("a monday export is recognised: groups, subitems and status columns are rebuilt", async () => {
  const parsed = await parseSpreadsheet(await fixture("monday-export.xlsx"), "monday-export.xlsx");
  expect(parsed.format).toBe("monday");
  expect(parsed.skipped).toEqual([]);
  expect(parsed.description).toEqual({
    name: "Marketing Launch",
    columns: [
      { title: "Owner", type: "status", labels: [{ name: "Dana Tester", color: "blue" }, { name: "Sam Teammate", color: "green" }] },
      { title: "Status", type: "status", labels: [{ name: "Working on it", color: "orange" }, { name: "Stuck", color: "red" }, { name: "Done", color: "green" }] },
      { title: "Due date", type: "date" },
      { title: "Budget", type: "numbers" },
      { title: "Brief", type: "link" },
    ],
    subitemColumns: [
      // Two owners aren't enough values to read as a status (at least 3).
      { title: "Owner", type: "text" },
      { title: "Status", type: "status", labels: [{ name: "Done", color: "green" }, { name: "Working on it", color: "orange" }] },
    ],
    groups: [{ name: "This week", color: "blue" }, { name: "Next week", color: "green" }],
    items: [
      {
        group: "This week", name: "Write brief",
        values: { Owner: "Dana Tester", Status: "Working on it", "Due date": "2026-11-20", Budget: 1200, Brief: "https://example.com/brief" },
        subitems: [
          { name: "Draft outline", values: { Owner: "Dana Tester", Status: "Done" } },
          { name: "Review outline", values: { Status: "Working on it" } },
          { name: "Fix typos", values: { Owner: "Dana Tester", Status: "Done" } },
        ],
      },
      { group: "This week", name: "Book venue", values: { Owner: "Sam Teammate", Status: "Stuck", "Due date": "2026-11-25", Budget: 5000 }, subitems: [] },
      { group: "Next week", name: "Send invites", values: { Owner: "Dana Tester", Status: "Working on it", "Due date": "2026-12-01", Budget: 300 }, subitems: [] },
      { group: "Next week", name: "Order swag", values: { Status: "Done", "Due date": "2026-12-02", Budget: 800 }, subitems: [] },
    ],
  });
});

test("a plain CSV becomes one group with guessed types", async () => {
  const parsed = await parseSpreadsheet(await fixture("plain.csv"), "plain.csv");
  expect(parsed.format).toBe("sheet");
  expect(parsed.description).toEqual({
    name: "plain",
    columns: [
      { title: "Owner email", type: "people" },
      { title: "Status", type: "status", labels: [{ name: "Working on it", color: "orange" }, { name: "Done", color: "green" }] },
      { title: "Due", type: "date" },
      { title: "Estimate", type: "numbers" },
      { title: "Link", type: "link" },
      { title: "Notes", type: "text" },
    ],
    subitemColumns: [],
    groups: [{ name: "Items", color: "blue" }],
    items: [
      { group: "Items", name: "Write spec", subitems: [], values: { "Owner email": "dana@example.com", Status: "Working on it", Due: "2026-11-20", Estimate: 3, Link: "https://example.com/spec", Notes: "First draft" } },
      { group: "Items", name: "Review spec", subitems: [], values: { "Owner email": "sam@example.com", Status: "Done", Due: "2026-11-21", Estimate: 1 } },
      { group: "Items", name: "Ship it", subitems: [], values: { "Owner email": "dana@example.com", Status: "Working on it", Due: "2026-11-30", Estimate: 5, Link: "https://example.com/ship", Notes: "Needs sign-off, then ship" } },
    ],
  });
});

test("parsed files pass the checker", async () => {
  for (const name of ["monday-export.xlsx", "plain.csv"]) {
    const parsed = await parseSpreadsheet(await fixture(name), name);
    const result = checkDescription(BoardDescriptionSchema.parse({ workspaceId: randomUUID(), ...parsed.description }), []);
    expect(result.problems, name).toEqual([]);
  }
});

test("a __proto__ header keeps its values as own values, not a prototype", async () => {
  const parsed = await parseSpreadsheet(text("Name,__proto__,Notes\nOne,kept,A\n"), "list.csv");
  const values = parsed.description.items![0]!.values!;
  expect(Object.entries(values)).toEqual([["__proto__", "kept"], ["Notes", "A"]]);
  expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
});

test("rows without a name are skipped and reported", async () => {
  const parsed = await parseSpreadsheet(text("Name,Status\nOne,Done\n,Done\nThree,\n"), "list.csv");
  expect(parsed.description.items!.map((i) => i.name)).toEqual(["One", "Three"]);
  expect(parsed.skipped).toEqual([{ row: 3, reason: "It has no name" }]);
});

test("semicolon and tab separated files, and values written with their label's spelling", async () => {
  const parsed = await parseSpreadsheet(text("Name;Status\nOne;Done\nTwo;done\nThree;Stuck\n"), "list.csv");
  expect(parsed.description.columns).toEqual([
    { title: "Status", type: "status", labels: [{ name: "Done", color: "green" }, { name: "Stuck", color: "red" }] },
  ]);
  expect(parsed.description.items!.map((i) => i.values)).toEqual([{ Status: "Done" }, { Status: "Done" }, { Status: "Stuck" }]);
  const result = checkDescription(BoardDescriptionSchema.parse({ workspaceId: randomUUID(), ...parsed.description }), []);
  expect(result.problems).toEqual([]);
  const tabs = await parseSpreadsheet(text("Name\tNotes\nOne\tA, B\n"), "list.csv");
  expect(tabs.description.items).toEqual([{ group: "Items", name: "One", values: { Notes: "A, B" }, subitems: [] }]);
});

test("huge or hostile files are rejected before they're built in memory", async () => {
  await expect(parseSpreadsheet(text(`Name\n${"a\n".repeat(50_000)}`), "a.csv"))
    .rejects.toMatchObject({ code: "invalid", message: "The sheet has more than 50,000 rows" });
  const wide = Array.from({ length: 201 }, (_, i) => `C${i}`).join(",");
  await expect(parseSpreadsheet(text(`${wide}\n`), "a.csv")).rejects.toMatchObject({ code: "invalid", message: "The sheet has more than 200 columns" });
  const block = `${Array.from({ length: 150 }, (_, i) => `C${i}`).join(",")}\n`;
  await expect(parseSpreadsheet(text(block.repeat(17_000)), "a.csv"))
    .rejects.toMatchObject({ code: "invalid", message: "The sheet has more than 2,500,000 cells" });
  // The parser also ends a row at a lone carriage return, and reads a quote inside a cell as text.
  const rows = { code: "invalid", message: "The sheet has more than 50,000 rows" };
  const reads = vi.spyOn(Readable, "from");
  await expect(parseSpreadsheet(text(`Name\r${"a\r".repeat(50_000)}`), "a.csv")).rejects.toMatchObject(rows);
  await expect(parseSpreadsheet(text(`Name\nfive" pipe\n${"a\n".repeat(50_000)}`), "a.csv")).rejects.toMatchObject(rows);
  expect(reads).not.toHaveBeenCalled();
  reads.mockRestore();
  const mac = await parseSpreadsheet(text('Name,Notes\rOne,A\r\nTwo,5" pipe\nThree, "a\rb"\n'), "a.csv");
  expect(mac.description.items!.map((i) => [i.name, i.values])).toEqual([["One", { Notes: "A" }], ["Two", { Notes: '5" pipe' }], ["Three", { Notes: "a\rb" }]]);
  // Separators inside quotes are one cell's text.
  const quoted = await parseSpreadsheet(text(`Name,Notes\nOne,"${",".repeat(300)}"\n`), "a.csv");
  expect(quoted.description.items![0]!.values).toEqual({ Notes: ",".repeat(300) });

  const sheet = "xl/worksheets/sheet1.xml";
  await expect(parseSpreadsheet(zip(sheet, text("<x/>"), 101 * 1024 * 1024), "a.xlsx"))
    .rejects.toMatchObject({ code: "invalid", message: "The workbook is over 100 MB once unzipped" });
  // An entry that inflates past its declared size is a lying zip.
  await expect(parseSpreadsheet(zip(sheet, new Uint8Array(1_000_000), 10), "a.xlsx"))
    .rejects.toMatchObject({ code: "invalid", message: "The file isn't a readable .xlsx workbook" });

  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Wide").getCell(1, 201).value = "x";
  const tooWide = new Uint8Array(await workbook.xlsx.writeBuffer());
  await expect(parseSpreadsheet(tooWide, "a.xlsx")).rejects.toMatchObject({ code: "invalid", message: "The sheet has more than 200 columns" });
});

test("bad files are invalid with what's wrong", async () => {
  await expect(parseSpreadsheet(new Uint8Array(), "a.csv")).rejects.toMatchObject({ code: "invalid", message: "The file is empty" });
  await expect(parseSpreadsheet(text("x"), "a.txt")).rejects.toMatchObject({ code: "invalid", message: "Upload an .xlsx or .csv file" });
  await expect(parseSpreadsheet(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]), "a.xlsx")).rejects.toMatchObject({ code: "invalid", message: "The file isn't a readable .xlsx workbook" });
  await expect(parseSpreadsheet(Uint8Array.from([0x61, 0, 0x62]), "a.csv")).rejects.toMatchObject({ code: "invalid", message: "The file isn't a text .csv file" });
  await expect(parseSpreadsheet(Uint8Array.from([0x61, 0xff, 0x62]), "a.csv")).rejects.toMatchObject({ code: "invalid", message: "The .csv file must be UTF-8 text" });
  await expect(parseSpreadsheet(text("\n\n"), "a.csv")).rejects.toMatchObject({ code: "invalid", message: "The file has no rows" });
});

test("cellText reads exceljs cell values", () => {
  expect(cellText(null)).toBe("");
  expect(cellText(" a ")).toBe("a");
  expect(cellText(12.5)).toBe("12.5");
  expect(cellText(new Date(Date.UTC(2026, 10, 20)))).toBe("2026-11-20");
  expect(cellText({ richText: [{ text: "a" }, { text: "b" }] })).toBe("ab");
  expect(cellText({ text: "Brief", hyperlink: "https://example.com/brief" })).toBe("https://example.com/brief");
  expect(cellText({ formula: "A1*2", result: 4 })).toBe("4");
  expect(cellText({ error: "#REF!" })).toBe("");
});
