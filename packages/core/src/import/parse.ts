import { Readable } from "node:stream";
import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";
import ExcelJS from "exceljs";
import { invalid } from "../runtime/errors.ts";
import { type BoardDescriptionInput, IMPORT_LIMITS, groupColor, labelColor } from "./description.ts";
import { plainText } from "../export/csv.ts";
import { dayRange, guessColumn } from "./guess.ts";

export type Grid = string[][];
type ColumnInput = NonNullable<BoardDescriptionInput["columns"]>[number];
type HeaderColumn = { index: number; title: string };

export interface ParsedSheet {
  format: "monday" | "sheet";
  description: Omit<BoardDescriptionInput, "workspaceId">;
  notes: string[];
  skipped: { row: number; reason: string }[];
}

const NAME_HEADERS = new Set(["name", "item", "item name", "task", "title"]);
// Guards against huge or hostile files, checked before exceljs builds a sheet in memory. They sit above the checker's
// 20,000-row and 100-column limits (monday exports add header rows), so real files get the checker's clearer message.
const MAX_SHEET_ROWS = 50_000;
const MAX_SHEET_COLUMNS = 200;
// The checker's 20,000 rows by 100 columns, plus room for monday's header rows. Rows by columns alone (10M cells
// in a 20 MB CSV) took exceljs to 2.7 GB.
const MAX_SHEET_CELLS = 2_500_000;
const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 10_000;
const tooManyRows = () => invalid(`The sheet has more than ${MAX_SHEET_ROWS.toLocaleString("en-US")} rows`);
const tooManyColumns = () => invalid(`The sheet has more than ${MAX_SHEET_COLUMNS} columns`);
const tooManyCells = () => invalid(`The sheet has more than ${MAX_SHEET_CELLS.toLocaleString("en-US")} cells`);
const unreadableXlsx = () => invalid("The file isn't a readable .xlsx workbook");
const inflate = promisify(inflateRaw);

/** The text of an exceljs cell value. Dates become YYYY-MM-DD; links their URL; formulas their result. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) return (v.richText as { text?: string }[]).map((r) => r.text ?? "").join("").trim();
    if (typeof v.hyperlink === "string") return (v.hyperlink || String(v.text ?? "")).trim();
    if ("result" in v) return cellText(v.result);
    if ("formula" in v || "sharedFormula" in v || "error" in v) return "";
    if (typeof v.text === "string") return v.text.trim();
  }
  return String(value);
}

const filled = (row: string[]) => row.reduce((n, c) => (c === "" ? n : n + 1), 0);

/** Drops trailing empty cells and empty rows at the start and end. offset = rows dropped at the start. */
function trimGrid(grid: Grid): { rows: Grid; offset: number } {
  const rows = grid.map((r) => {
    const out = [...r];
    while (out.length && out[out.length - 1] === "") out.pop();
    return out;
  });
  let offset = 0;
  while (rows.length && rows[0]!.length === 0) {
    rows.shift();
    offset += 1;
  }
  while (rows.length && rows[rows.length - 1]!.length === 0) rows.pop();
  return { rows, offset };
}

function sheetGrid(sheet: ExcelJS.Worksheet): Grid {
  // Read once: exceljs computes both by walking the rows (columnCount visits every row).
  const rowCount = sheet.rowCount;
  const columnCount = sheet.columnCount;
  if (rowCount > MAX_SHEET_ROWS) throw tooManyRows();
  if (columnCount > MAX_SHEET_COLUMNS) throw tooManyColumns();
  if (rowCount * columnCount > MAX_SHEET_CELLS) throw tooManyCells();
  const grid: Grid = [];
  for (let r = 1; r <= rowCount; r++) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= columnCount; c++) cells.push(cellText(row.getCell(c).value));
    grid.push(cells);
  }
  return grid;
}

/**
 * Reads the zip's central directory and inflates each entry with a cap, so a zip bomb fails here with bounded memory
 * instead of inside exceljs (which unzips every entry in full). Declared sizes are checked first, then the real ones:
 * an entry that inflates past its declared size is a corrupt or lying file.
 */
async function checkZip(bytes: Uint8Array): Promise<void> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  // The end-of-central-directory record: 22 bytes plus a comment of up to 65,535 bytes, at the end of the file.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (u32(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end === -1) throw unreadableXlsx();
  const count = u16(end + 10); // 0xFFFF (zip64) is over MAX_ZIP_ENTRIES too
  if (count === 0 || count > MAX_ZIP_ENTRIES) throw unreadableXlsx();
  const entries: { method: number; compressed: number; size: number; local: number }[] = [];
  let declared = 0;
  for (let at = u32(end + 16), n = 0; n < count; n++) {
    if (at + 46 > bytes.length || u32(at) !== 0x02014b50) throw unreadableXlsx();
    const entry = { method: u16(at + 10), compressed: u32(at + 20), size: u32(at + 24), local: u32(at + 42) };
    declared += entry.size; // 0xFFFFFFFF (zip64) is over the cap too
    if (declared > MAX_UNZIPPED_BYTES) throw invalid("The workbook is over 100 MB once unzipped");
    entries.push(entry);
    at += 46 + u16(at + 28) + u16(at + 30) + u16(at + 32);
  }
  for (const { method, compressed, size, local } of entries) {
    if (local + 30 > bytes.length || u32(local) !== 0x04034b50) throw unreadableXlsx();
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + compressed > bytes.length) throw unreadableXlsx();
    if (method === 0 && compressed === size) continue;
    if (method !== 8) throw unreadableXlsx();
    try {
      const out = await inflate(bytes.subarray(start, start + compressed), { maxOutputLength: Math.max(1, size) });
      if (out.length !== size) throw unreadableXlsx();
    } catch {
      throw unreadableXlsx();
    }
  }
}

async function readXlsx(bytes: Uint8Array): Promise<Grid> {
  await checkZip(bytes);
  const workbook = new ExcelJS.Workbook();
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  try {
    await workbook.xlsx.load(data as unknown as Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0]);
  } catch {
    throw unreadableXlsx();
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw invalid("The workbook has no sheets");
  return sheetGrid(sheet);
}

/** `;` or tab when the first line has more of them than commas (Excel in many locales saves `;`-separated files). */
function sniffDelimiter(text: string): string {
  const lineEnd = text.indexOf("\n");
  const firstLine = lineEnd === -1 ? text : text.slice(0, lineEnd);
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const commas = count(",");
  const semicolons = count(";");
  const tabs = count("\t");
  if (tabs > commas && tabs >= semicolons) return "\t";
  return semicolons > commas ? ";" : ",";
}

/**
 * Counts rows and cells before anything is built in memory, and rejects a sheet over the caps. It reads the text as
 * the parser (fast-csv) does, or a file could hide rows from the count: \n, \r and \r\n all end a row, and a quote only
 * quotes when it starts a cell (spaces before it don't matter). Separators and line breaks inside quotes don't count.
 */
function checkCsvShape(text: string, delimiter: string): void {
  const QUOTE = 34;
  const LF = 10;
  const CR = 13;
  const sep = delimiter.charCodeAt(0);
  let rows = 0;
  let cells = 1;
  let total = 1;
  let cellStart = true;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (quoted) {
      if (ch !== QUOTE) continue;
      if (text.charCodeAt(i + 1) === QUOTE) i++;
      else quoted = false;
    } else if (ch === sep) {
      cellStart = true;
      if (++cells > MAX_SHEET_COLUMNS) throw tooManyColumns();
      if (++total > MAX_SHEET_CELLS) throw tooManyCells();
    } else if (ch === LF || ch === CR) {
      if (ch === CR && text.charCodeAt(i + 1) === LF) i++;
      cellStart = true;
      if (++rows > MAX_SHEET_ROWS) throw tooManyRows();
      cells = 1;
      if (++total > MAX_SHEET_CELLS) throw tooManyCells();
    } else if (cellStart && ch === QUOTE) {
      quoted = true;
      cellStart = false;
    } else if (cellStart && !/\s/.test(text[i]!)) {
      cellStart = false;
    }
  }
}

async function readCsv(bytes: Uint8Array): Promise<Grid> {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    throw invalid("The .csv file must be UTF-8 text");
  }
  if (text.includes("\u0000")) throw invalid("The file isn't a text .csv file");
  const delimiter = sniffDelimiter(text);
  checkCsvShape(text, delimiter);
  const workbook = new ExcelJS.Workbook();
  let sheet: ExcelJS.Worksheet;
  try {
    // map keeps each cell as the text in the file; guessColumn decides what it is.
    sheet = await workbook.csv.read(Readable.from([text]), { map: (value: unknown) => value, parserOptions: { delimiter } });
  } catch {
    throw invalid("The .csv file couldn't be read. Check its quotes and commas.");
  }
  return sheetGrid(sheet);
}

/** Titles from a header row starting at `from`: blanks become "Column N", repeats get " 2", " 3". */
function headerTitles(header: string[], from: number, notes: Set<string>, skip: (title: string) => boolean = () => false): HeaderColumn[] {
  const seen = new Set<string>();
  const out: HeaderColumn[] = [];
  for (let i = from; i < header.length; i++) {
    const base = header[i]!.trim() || `Column ${i + 1}`;
    if (skip(base)) continue;
    let title = base;
    for (let n = 2; seen.has(title.toLowerCase()); n++) title = `${base} ${n}`;
    if (title !== base) notes.add(`The column "${base}" appears more than once; the copies are named "${base} 2" and so on.`);
    seen.add(title.toLowerCase());
    out.push({ index: i, title });
  }
  return out;
}

const cellsBy = (cols: HeaderColumn[], cells: string[]) => Object.fromEntries(cols.map((c) => [c.title, cells[c.index] ?? ""]));

/** Guessed columns for these titles, and a function that turns a row's cell texts into plain values. */
function describeColumns(titles: string[], rows: Record<string, string>[]) {
  const guessed = titles.map((title) => ({ title, guess: guessColumn(rows.map((r) => r[title] ?? ""), title) }));
  const columns: ColumnInput[] = guessed.map(({ title, guess }) => ({
    title, type: guess.type,
    ...(guess.type === "status" || guess.type === "priority" ? { labels: guess.labels.map((name, i) => ({ name, color: labelColor(name, i) })) } : {}),
  }));
  const types = new Map(guessed.map(({ title, guess }) => [title, guess.type]));
  // Labels are deduplicated ignoring case; each value is written with its label's spelling ("done" becomes "Done").
  const spelling = new Map(guessed.map(({ title, guess }) => [title, new Map(guess.labels.map((l) => [l.toLowerCase(), l]))]));
  const convert = (cells: Record<string, string>) => {
    const values: Record<string, unknown> = {};
    for (const [title, raw] of Object.entries(cells)) {
      if (raw === "" || !types.has(title)) continue;
      const type = types.get(title);
      const value = type === "timeline" ? dayRange(raw) : type === "numbers" ? Number(raw.replace(/,/g, "")) : (spelling.get(title)?.get(raw.toLowerCase()) ?? raw);
      // An own value even for a "__proto__" header (plain assignment would drop it), as the checker does.
      Object.defineProperty(values, title, { value, enumerable: true, writable: true, configurable: true });
    }
    return values;
  };
  return { columns, convert };
}

export function isMondayExport(grid: Grid): boolean {
  if (filled(grid[0] ?? []) !== 1 || (grid[0]?.[0] ?? "") === "") return false;
  for (let r = 1; r < grid.length - 1; r++) {
    if (filled(grid[r]!) === 1 && grid[r]![0] !== "" && grid[r + 1]![0] === "Name") return true;
  }
  return false;
}

function fromMonday(grid: Grid, offset: number): ParsedSheet {
  const notes = new Set<string>();
  const skipped: ParsedSheet["skipped"] = [];
  const rowNumber = (r: number) => r + 1 + offset;
  type Sub = { name: string; cells: Record<string, string> };
  type Item = Sub & { group: string; subitems: Sub[] };
  const groups: string[] = [];
  const items: Item[] = [];
  const itemTitles: string[] = [];
  const subTitles: string[] = [];
  const addTitles = (into: string[], cols: HeaderColumn[]) => { for (const c of cols) if (!into.includes(c.title)) into.push(c.title); };
  let group: string | null = null;
  let header: HeaderColumn[] | null = null;
  let subHeader: HeaderColumn[] | null = null;
  let current: Item | null = null;

  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r]!;
    const first = cells[0] ?? "";
    if (filled(cells) === 0) {
      subHeader = null;
      continue;
    }
    if (filled(cells) === 1 && first !== "" && (grid[r + 1]?.[0] ?? "") === "Name") {
      group = first;
      groups.push(first);
      header = subHeader = current = null;
      continue;
    }
    if (first === "Name") {
      header = headerTitles(cells, 1, notes, (t) => t === "Subitems");
      addTitles(itemTitles, header);
      subHeader = current = null;
      continue;
    }
    if (first === "Subitems" && cells[1] === "Name") {
      subHeader = headerTitles(cells, 2, notes);
      addTitles(subTitles, subHeader);
      continue;
    }
    if (subHeader && first === "") {
      const name = cells[1] ?? "";
      if (!current) skipped.push({ row: rowNumber(r), reason: "A subitem without an item above it" });
      else if (!name) skipped.push({ row: rowNumber(r), reason: "A subitem without a name" });
      else current.subitems.push({ name, cells: cellsBy(subHeader, cells) });
      continue;
    }
    if (header && group !== null && first !== "") {
      subHeader = null;
      current = { group, name: first, cells: cellsBy(header, cells), subitems: [] };
      items.push(current);
      continue;
    }
    skipped.push({ row: rowNumber(r), reason: first === "" ? "It has no name" : "It doesn't fit monday's export layout" });
  }

  const itemCols = describeColumns(itemTitles, items.map((i) => i.cells));
  const subCols = describeColumns(subTitles, items.flatMap((i) => i.subitems.map((s) => s.cells)));
  return {
    format: "monday",
    notes: [...notes],
    skipped,
    description: {
      name: grid[0]![0]!.slice(0, 100),
      columns: itemCols.columns,
      subitemColumns: subCols.columns,
      groups: groups.map((name, i) => ({ name, color: groupColor(i) })),
      items: items.map((i) => ({
        group: i.group, name: i.name, values: itemCols.convert(i.cells),
        subitems: i.subitems.map((s) => ({ name: s.name, values: subCols.convert(s.cells) })),
      })),
    },
  };
}

function fromSheet(grid: Grid, boardName: string, offset: number): ParsedSheet {
  const notes = new Set<string>();
  const skipped: ParsedSheet["skipped"] = [];
  const header = grid[0]!;
  const found = header.findIndex((h) => NAME_HEADERS.has(h.trim().toLowerCase()));
  const nameAt = found === -1 ? 0 : found;
  const cols = headerTitles(header, 0, notes).filter((c) => c.index !== nameAt);
  const rows: { name: string; cells: Record<string, string> }[] = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r]!;
    if (filled(cells) === 0) continue;
    const name = cells[nameAt] ?? "";
    if (!name) {
      skipped.push({ row: r + 1 + offset, reason: "It has no name" });
      continue;
    }
    rows.push({ name, cells: cellsBy(cols, cells) });
  }
  const { columns, convert } = describeColumns(cols.map((c) => c.title), rows.map((r) => r.cells));
  return {
    format: "sheet",
    notes: [...notes],
    skipped,
    description: {
      name: boardName,
      columns,
      subitemColumns: [],
      groups: [{ name: "Items", color: groupColor(0) }],
      items: rows.map((r) => ({ group: "Items", name: r.name, values: convert(r.cells), subitems: [] })),
    },
  };
}

/** An uploaded .xlsx (first sheet) or .csv as a board description. monday exports keep their groups and subitems. */
export async function parseSpreadsheet(bytes: Uint8Array, fileName: string): Promise<ParsedSheet> {
  if (bytes.length === 0) throw invalid("The file is empty");
  if (bytes.length > IMPORT_LIMITS.uploadBytes) throw invalid("The file is over 25 MB");
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  if (ext !== "xlsx" && ext !== "csv") throw invalid("Upload an .xlsx or .csv file");
  const { rows, offset } = trimGrid(ext === "xlsx" ? await readXlsx(bytes) : await readCsv(bytes));
  if (rows.length === 0) throw invalid("The file has no rows");
  // Tuesday's own CSV has this layout too, with apostrophes that keep a spreadsheet from running text as a formula.
  if (isMondayExport(rows)) return fromMonday(ext === "csv" ? rows.map((r) => r.map(plainText)) : rows, offset);
  return fromSheet(rows, fileName.replace(/\.[^.]+$/, "").trim().slice(0, 100) || "Imported board", offset);
}
