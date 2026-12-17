import { z } from "zod";
import type { AppearanceColor } from "../appearance.ts";
import {
  type AppendPlan, type BoardDescription, type CheckedBoard, type CheckedColumn, type CheckedItem, type CheckedLabel, type CheckedRow,
  IMPORT_LIMITS, IMPORT_TYPES, type ImportProblem, type ImportType, groupColor, importTypeOf, isColor, labelColor, rowCount,
} from "./description.ts";
import { parseTimestamp } from "../computed/timestamp.ts";

export interface CheckResult {
  board: CheckedBoard;
  /** Up to 500 problems, then one "…and N more problems" entry. */
  problems: ImportProblem[];
  /** Every problem found, including those past the cap. */
  problemCount: number;
  notes: string[];
  unmatchedPeople: string[];
}

/** An existing board to add the items to. Groups and columns in position order. */
export interface ImportTarget {
  id: string;
  workspaceId: string;
  name: string;
  groups: { name: string }[];
  columns: { title: string; scope: "item" | "subitem"; type: string; settings: Record<string, unknown> }[];
}

type RawColumn = BoardDescription["columns"][number];
type Blocked = Map<string, { title: string; type: string }>;
type Values = Record<string, unknown>;
type Add = (path: string, message: string) => void;

const MAX_LABELS = 40;
/** Past this many problems the list ends with one "…and N more problems" entry. */
const MAX_PROBLEMS = 500;
/** Arrays and objects inside a cell: deeper than this is refused (and never walked). */
const MAX_DEPTH = 3;
/** Values echoed in messages are cut to this many characters. */
const ECHO = 80;
const MAX_TIMELINE = 100;
const MAX_EMAIL = 254;
const RESERVED_TITLES = new Set(["__proto__", "constructor", "prototype"]);
const PHONE = /^\+?[0-9 ()\-.]{4,25}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,9})?)?(Z|[+-]([01]\d|2[0-3]):?[0-5]\d)?$/;
const NUMBER = /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?([eE][+-]?\d+)?$/;
const emailSchema = z.email();
const LABEL_TYPES = new Set<ImportType>(["status", "priority", "dropdown"]);
const FILE_TYPES = new Set(["file", "files"]);
const TRUE = new Set(["true", "yes", "y", "1", "v", "x", "checked", "done"]);
const FALSE = new Set(["false", "no", "n", "0", "unchecked"]);

const fmt = (n: number) => n.toLocaleString("en-US");
const key = (s: string) => s.trim().toLowerCase();
const show = (s: string, max = ECHO) => (s.length > max ? `${s.slice(0, max)}…` : s);
const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
const isEmail = (s: string) => s.length <= MAX_EMAIL && emailSchema.safeParse(s).success;

/** True when arrays and objects nest more than MAX_DEPTH levels. Stops walking at that depth. */
function tooDeep(v: unknown, level = 0): boolean {
  if (v === null || typeof v !== "object") return false;
  if (level >= MAX_DEPTH) return true;
  return (Array.isArray(v) ? v : Object.values(v)).some((c) => tooDeep(c, level + 1));
}

/** Only call on values that passed tooDeep. */
function scalarText(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(scalarText).filter(Boolean).join(", ");
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of ["text", "label", "name", "value"]) if (Object.hasOwn(o, k) && typeof o[k] === "string") return (o[k] as string).trim();
    return JSON.stringify(v);
  }
  return "";
}

/** A list from an array or a comma-separated string. */
function toList(v: unknown): string[] {
  let parts: string[];
  if (Array.isArray(v)) parts = v.map(scalarText);
  else {
    const s = scalarText(v);
    if (!s.includes(",")) return s ? [s] : [];
    parts = s.split(",");
  }
  return parts.map((p) => p.trim()).filter((p) => p !== "");
}

/** A number written plainly (1200, -3.5, 1e3) or with proper thousands separators (1,200.50). */
function toNumber(raw: unknown, text: string): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (!NUMBER.test(text)) return null;
  const n = Number(text.includes(",") ? text.replace(/,/g, "") : text);
  return Number.isFinite(n) ? n : null;
}

/** A real calendar day as YYYY-MM-DD (no Feb 30). */
export function isDay(s: string): boolean {
  if (!DAY.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = m === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;
  return m >= 1 && m <= 12 && d >= 1 && d <= days;
}

/** YYYY-MM-DD, or the day of a strict ISO date-time. */
function toDay(v: unknown): string | null {
  const s = scalarText(v);
  if (s.length !== 10 && !DATE_TIME.test(s)) return null;
  const day = s.slice(0, 10);
  return isDay(day) ? day : null;
}

const urlText = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) && typeof (v as { url?: unknown }).url === "string" ? (v as { url: string }).url.trim() : scalarText(v);

function toUrl(v: unknown): string | null {
  const s = urlText(v);
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? s : null;
  } catch {
    return null;
  }
}

/** A file cell's links: a real array, or a string split on whitespace when every piece is a link (URLs can hold commas). */
function fileList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(urlText).filter((p) => p !== "");
  const s = urlText(v);
  const pieces = s.split(/\s+/).filter((p) => p !== "");
  return pieces.length > 1 && pieces.every((p) => toUrl(p)) ? pieces : s ? [s] : [];
}

function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((n) => (seen.has(key(n)) ? false : (seen.add(key(n)), true)));
}

/** An own, enumerable property even for a name like __proto__ (which plain assignment would turn into a prototype). */
function setValue(values: Values, name: string, value: unknown): void {
  if (name === "__proto__") Object.defineProperty(values, name, { value, enumerable: true, writable: true, configurable: true });
  else values[name] = value;
}

function checkLabels(col: RawColumn, at: string, title: string, cells: unknown[], type: ImportType, add: Add, notes: string[]): CheckedLabel[] {
  const given = col.labels ?? [];
  if (given.length === 0) {
    const names = uniqueNames(cells.flatMap((c) => (type === "dropdown" ? toList(c) : [scalarText(c)])));
    if (names.length) notes.push(`The labels of "${title}" were taken from its values.`);
    if (names.length > MAX_LABELS) add(`${at}.labels`, `A column can have at most ${MAX_LABELS} labels (this one has ${fmt(names.length)})`);
    return names.map((name, i) => ({ name, color: labelColor(name, i) }));
  }
  const seen = new Set<string>();
  const out: CheckedLabel[] = [];
  given.forEach((l, j) => {
    const name = l.name.trim();
    if (!name) return add(`${at}.labels[${j}].name`, "A label needs a name");
    if (seen.has(key(name))) return add(`${at}.labels[${j}].name`, `There is already a label "${show(name)}"`);
    seen.add(key(name));
    out.push({ name, color: isColor(l.color) ? l.color : labelColor(name, out.length) });
  });
  if (out.length > MAX_LABELS) add(`${at}.labels`, `A column can have at most ${MAX_LABELS} labels (this one has ${fmt(out.length)})`);
  return out;
}

/**
 * One column's non-empty cells. A row's value is found by its exact title first; otherwise through that row's
 * lower-case title map, built once per row and only when needed. The first spelling of a title wins.
 */
function cellsOf(rows: Values[], maps: (Map<string, unknown> | undefined)[], title: string): unknown[] {
  const k = key(title);
  const out: unknown[] = [];
  rows.forEach((row, r) => {
    let v: unknown;
    if (Object.hasOwn(row, title)) v = row[title];
    else {
      let map = maps[r];
      if (!map) {
        map = new Map();
        for (const [name, value] of Object.entries(row)) if (!map.has(key(name))) map.set(key(name), value);
        maps[r] = map;
      }
      v = map.get(k);
    }
    // Too deeply nested cells are reported per cell by checkRow; they don't shape the column.
    if (!isEmpty(v) && !tooDeep(v)) out.push(v);
  });
  return out;
}

function checkColumns(raw: RawColumn[], path: string, rows: Values[], add: Add, notes: string[]): CheckedColumn[] {
  const seen = new Set<string>();
  const maps: (Map<string, unknown> | undefined)[] = [];
  return raw.map((col, i) => {
    const at = `${path}[${i}]`;
    const title = col.title.trim();
    if (!title) add(`${at}.title`, "A column needs a title");
    else if (title.length > 100) add(`${at}.title`, "A column title can be at most 100 characters");
    else if (RESERVED_TITLES.has(key(title))) add(`${at}.title`, `"${title}" can't be a column title`);
    else if (seen.has(key(title))) add(`${at}.title`, `There is already a column "${show(title)}"`);
    seen.add(key(title));
    const given = importTypeOf(key(col.type));
    // Only label, file and rating columns look at their cells here, so the rest skip the walk over every row.
    let cached: unknown[] | undefined;
    const cells = () => (cached ??= cellsOf(rows, maps, title));
    let type: ImportType;
    let readOnly = false;
    let importedType: string | null = null;
    if ((IMPORT_TYPES as readonly string[]).includes(given)) type = given as ImportType;
    else if (FILE_TYPES.has(given)) {
      type = cells().some((c) => fileList(c).length > 1) ? "long_text" : "link";
      importedType = given;
      notes.push(`"${title}" is a file column: its files come in as links.`);
    } else {
      type = "text";
      readOnly = true;
      importedType = given || "unknown";
      notes.push(`"${title}" (${importedType}) isn't a Tuesday column type, so it comes in as read-only text.`);
    }
    const out: CheckedColumn = { title, type, labels: LABEL_TYPES.has(type) ? checkLabels(col, at, title, cells(), type, add, notes) : [], readOnly, importedType };
    if (type === "rating") {
      let highest = 0;
      for (const c of cells()) {
        const n = toNumber(c, scalarText(c));
        if (n !== null && Number.isInteger(n) && n > highest) highest = n;
      }
      out.max = Math.min(10, Math.max(5, highest));
    }
    return out;
  });
}

/** Each column's labels by exact and lower-case name, so a cell's lookup doesn't scan the labels. */
const labelIndex = new WeakMap<CheckedColumn, { exact: Map<string, CheckedLabel>; lower: Map<string, CheckedLabel> }>();
function findLabel(col: CheckedColumn, name: string): CheckedLabel | undefined {
  let index = labelIndex.get(col);
  if (!index) {
    index = { exact: new Map(), lower: new Map() };
    for (const l of col.labels) {
      if (!index.exact.has(l.name)) index.exact.set(l.name, l);
      if (!index.lower.has(key(l.name))) index.lower.set(key(l.name), l);
    }
    labelIndex.set(col, index);
  }
  return index.exact.get(name) ?? index.lower.get(key(name));
}

/** A cell's problem; anything else normalize returns is the checked value (no wrapper object per cell). */
class Problem {
  readonly message: string;
  constructor(message: string) {
    this.message = message;
  }
}

function normalize(col: CheckedColumn, raw: unknown, emails: Set<string>): unknown {
  const text = scalarText(raw);
  if (col.readOnly) return text.slice(0, 2000);
  const labelNames = () => show(col.labels.map((l) => l.name).join(", "), 200);
  switch (col.type) {
    case "status":
    case "priority": {
      const hit = findLabel(col, text);
      return hit ? hit.name : new Problem(`"${show(text)}" is not one of ${labelNames()}`);
    }
    case "dropdown": {
      const out = new Set<string>();
      for (const name of toList(raw)) {
        const hit = findLabel(col, name);
        if (!hit) return new Problem(`"${show(name)}" is not one of ${labelNames()}`);
        out.add(hit.name);
      }
      return [...out];
    }
    case "tags": {
      const tags = uniqueNames(toList(raw));
      if (tags.length > 30) return new Problem("A cell can have at most 30 tags");
      const long = tags.find((t) => t.length > 40);
      return long ? new Problem(`Tag "${show(long)}" is longer than 40 characters`) : tags;
    }
    case "text":
      return text.length > 2000 ? new Problem("is longer than 2,000 characters; use a long_text column") : text;
    case "long_text": {
      const s = col.importedType ? fileList(raw).join("\n") : text;
      return s.length > 100_000 ? new Problem("is longer than 100,000 characters") : s;
    }
    case "link": {
      const url = toUrl(col.importedType ? fileList(raw)[0] : raw);
      if (!url) return new Problem(`"${show(text)}" is not a link (http or https)`);
      const label = raw && typeof raw === "object" && !Array.isArray(raw) && typeof (raw as { text?: unknown }).text === "string"
        ? (raw as { text: string }).text.trim().slice(0, 200) : "";
      return label ? { url, text: label } : { url };
    }
    case "location": {
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const v = raw as { address?: unknown; lat?: unknown; lng?: unknown };
        const address = typeof v.address === "string" ? v.address.trim() : "";
        if (!address) return new Problem("A location needs an address");
        if (address.length > 500) return new Problem("An address can be at most 500 characters");
        const absent = (c: unknown) => c == null || (typeof c === "string" && c.trim() === "");
        if (absent(v.lat) && absent(v.lng)) return { address };
        const lat = absent(v.lat) ? NaN : Number(v.lat);
        const lng = absent(v.lng) ? NaN : Number(v.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
          return new Problem("Coordinates are out of range (lat -90 to 90, lng -180 to 180)");
        }
        return { address, lat, lng };
      }
      const address = text.trim();
      return address.length > 500 ? new Problem("An address can be at most 500 characters") : { address };
    }
    case "email":
      return isEmail(text) ? text : new Problem(`"${show(text)}" is not an email address`);
    case "phone":
      return PHONE.test(text) ? text : new Problem(`"${show(text)}" is not a phone number`);
    case "numbers": {
      const n = toNumber(raw, text);
      return n !== null ? n : new Problem(`"${show(text)}" is not a number`);
    }
    case "rating": {
      const n = toNumber(raw, text);
      const max = col.max ?? 5;
      return n !== null && Number.isInteger(n) && n >= 0 && n <= max ? n : new Problem(`"${show(text)}" is not a rating from 0 to ${max}`);
    }
    case "date": {
      const day = toDay(raw);
      return day ? day : new Problem(`"${show(text)}" is not a date (YYYY-MM-DD)`);
    }
    case "timeline": {
      const bad = () => new Problem(`"${show(text)}" is not a timeline ({ from, to } as YYYY-MM-DD)`);
      let from: string | null = null;
      let to: string | null = null;
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        from = toDay((raw as { from?: unknown }).from);
        to = toDay((raw as { to?: unknown }).to);
      } else {
        // Capped before the split so a huge cell can't make the regex slow.
        if (text.length > MAX_TIMELINE) return bad();
        const parts = text.split(/\s+(?:-|–|to)\s+/);
        if (parts.length === 2) [from, to] = [toDay(parts[0]), toDay(parts[1])];
      }
      if (!from || !to) return bad();
      return from <= to ? { from, to } : new Problem("A timeline's from must be on or before its to");
    }
    case "people": {
      const list = [...new Set(toList(raw).map((e) => e.toLowerCase()))];
      // Emails already seen in a cell are valid; skipping them saves a parse per repeated person.
      const bad = list.find((e) => !emails.has(e) && !isEmail(e));
      if (bad) return new Problem(`"${show(bad)}" is not an email address (people are matched by email)`);
      for (const e of list) emails.add(e);
      return list;
    }
    case "created":
    case "last_updated":
      return parseTimestamp(text) ?? new Problem(`"${show(text)}" is not a date-time (2024-08-27 14:40:10 UTC, 2024-08-27T14:40:10Z or 2024-08-27)`);
    case "checkbox": {
      if (typeof raw === "boolean") return raw;
      if (TRUE.has(key(text))) return true;
      if (FALSE.has(key(text))) return false;
      return new Problem(`"${show(text)}" is not true or false`);
    }
  }
}

type FindColumn = (title: string) => CheckedColumn | undefined;

/** Finds a column by its exact title first, then case-insensitively (saves a trim and lower-case per cell). */
function columnFinder(cols: CheckedColumn[]): FindColumn {
  const exact = new Map(cols.map((c) => [c.title, c]));
  const lower = new Map(cols.map((c) => [key(c.title), c]));
  return (title) => exact.get(title) ?? lower.get(key(title));
}

function checkRow(row: { name: string; values: Values }, at: string, findColumn: FindColumn, add: Add, emails: Set<string>, blocked?: Blocked): CheckedRow {
  const name = row.name.trim();
  if (!name) add(`${at}.name`, "An item needs a name");
  else if (name.length > 500) add(`${at}.name`, "A name can be at most 500 characters");
  const values: Values = {};
  for (const title of Object.keys(row.values)) {
    const raw = row.values[title];
    const col = findColumn(title);
    if (!col) {
      const no = blocked?.get(key(title));
      add(`${at}.values.${title}`, no ? `Column "${show(no.title)}" (${no.type}) can't be imported into` : `There is no column "${show(title)}"`);
      continue;
    }
    if (isEmpty(raw)) continue;
    if (tooDeep(raw)) {
      add(`${at}.values.${title}`, "is too deeply nested");
      continue;
    }
    const r = normalize(col, raw, emails);
    if (r instanceof Problem) add(`${at}.values.${title}`, r.message);
    else if (!isEmpty(r)) setValue(values, col.title, r);
  }
  return { name, values };
}

function checkGroups(raw: BoardDescription["groups"], add: Add, requireOne = true): { name: string; color: AppearanceColor }[] {
  if (raw.length === 0 && requireOne) add("groups", "Add at least one group");
  const seen = new Set<string>();
  return raw.map((g, i) => {
    const name = g.name.trim();
    if (!name) add(`groups[${i}].name`, "A group needs a name");
    else if (name.length > 100) add(`groups[${i}].name`, "A group name can be at most 100 characters");
    else if (seen.has(key(name))) add(`groups[${i}].name`, `There is already a group "${show(name)}"`);
    seen.add(key(name));
    return { name, color: isColor(g.color) ? g.color : groupColor(i) };
  });
}


/** A board column as a checked column, from its stored settings. */
function storedColumn(c: ImportTarget["columns"][number]): CheckedColumn {
  const stored = ((c.type === "dropdown" ? c.settings.options : c.settings.labels) ?? []) as { name?: unknown; color?: unknown }[];
  const labels = stored.filter((l) => typeof l.name === "string").map((l) => ({ name: l.name as string, color: isColor(l.color) ? l.color : "gray" as AppearanceColor }));
  const readOnly = c.settings.readOnly === true;
  const importedType = typeof c.settings.importedType === "string" ? c.settings.importedType : null;
  const out: CheckedColumn = { title: c.title, type: (readOnly ? "text" : c.type) as ImportType, labels, readOnly, importedType };
  if (c.type === "rating") out.max = typeof c.settings.max === "number" ? c.settings.max : 5;
  return out;
}

const writable = (c: ImportTarget["columns"][number]) => c.settings.readOnly === true || (IMPORT_TYPES as readonly string[]).includes(c.type);
/** The type a board column shows as: its source type when it came in as read-only text. */
const shownType = (c: ImportTarget["columns"][number]) => (c.settings.readOnly === true && typeof c.settings.importedType === "string" ? c.settings.importedType : c.type);

/** Whether a description column's type is this board column: the same Tuesday type, or the source type it came in from. */
function sameType(given: string, c: ImportTarget["columns"][number]): boolean {
  const readOnly = c.settings.readOnly === true;
  // A board from before created was a type keeps "creation_log" as read-only text: that still matches below.
  if (!readOnly && (IMPORT_TYPES as readonly string[]).includes(importTypeOf(given))) return c.type === importTypeOf(given);
  if ((IMPORT_TYPES as readonly string[]).includes(given)) return !readOnly && c.type === given;
  if (FILE_TYPES.has(given)) return !readOnly && (c.type === "link" || c.type === "long_text");
  return readOnly && c.settings.importedType === given;
}

/**
 * Append mode: the description's columns are matched to the board's (by title, within the scope) and the board's columns
 * are what the rows are checked against. Labels a column lacks are collected, to be added by the first step.
 */
function appendColumns(
  raw: RawColumn[], path: string, scope: "item" | "subitem", boardCols: ImportTarget["columns"], rows: Values[],
  add: Add, notes: string[], plan: AppendPlan,
): { columns: CheckedColumn[]; blocked: Blocked } {
  const first = new Map<string, ImportTarget["columns"][number]>();
  for (const c of boardCols) if (c.scope === scope && !first.has(key(c.title))) first.set(key(c.title), c);
  const listed = new Map<string, { col: RawColumn; at: string }>();
  raw.forEach((col, i) => {
    const at = `${path}[${i}]`;
    const title = col.title.trim();
    const hit = first.get(key(title));
    if (!hit) return add(`${at}.title`, `There is no column "${show(title)}" on the board. Add it with columns_create, or leave it out`);
    if (!writable(hit)) return add(`${at}.title`, `Column "${show(hit.title)}" (${hit.type}) can't be imported into`);
    if (!sameType(key(col.type), hit)) return add(`${at}.type`, `"${show(hit.title)}" is a ${shownType(hit)} column on the board, not ${show(col.type.trim(), 50)}`);
    listed.set(key(title), { col, at });
  });

  const blocked: Blocked = new Map();
  const maps: (Map<string, unknown> | undefined)[] = [];
  const columns: CheckedColumn[] = [];
  for (const c of first.values()) {
    if (!writable(c)) {
      blocked.set(key(c.title), { title: c.title, type: c.type });
      continue;
    }
    const out = storedColumn(c);
    const given = listed.get(key(c.title));
    if (given && FILE_TYPES.has(key(given.col.type))) {
      out.importedType = key(given.col.type);
      // A link column holds one file; a new board would have been long_text for these cells.
      if (out.type === "link" && cellsOf(rows, maps, c.title).some((v) => fileList(v).length > 1)) {
        add(`${given.at}.type`, `"${show(c.title)}" is a link column on the board and holds one file, but some cells have several. Change it to long_text first, or send one file per cell`);
      }
    }
    if (LABEL_TYPES.has(out.type) && !out.readOnly) {
      const known = new Set(out.labels.map((l) => key(l.name)));
      const wanted: CheckedLabel[] = given?.col.labels?.length
        ? checkLabels(given.col, given.at, c.title, [], out.type, add, notes)
        : uniqueNames(cellsOf(rows, maps, c.title).flatMap((v) => (out.type === "dropdown" ? toList(v) : [scalarText(v)])))
          .map((name) => ({ name, color: "gray" as AppearanceColor }));
      const added = wanted.filter((l) => !known.has(key(l.name))).map((l, k) =>
        given?.col.labels?.length ? l : { name: l.name, color: labelColor(l.name, out.labels.length + k) });
      if (added.length) {
        const total = out.labels.length + added.length;
        if (total > MAX_LABELS) add(`${given?.at ?? `${path}.${c.title}`}.labels`, `A column can have at most ${MAX_LABELS} labels (this one has ${fmt(total)})`);
        out.labels = [...out.labels, ...added];
        plan.labels.push({ scope, title: c.title, labels: added });
        const where = scope === "subitem" ? `subitem column "${c.title}"` : `"${c.title}"`;
        for (const l of added) notes.push(`Label "${show(l.name)}" will be added to ${where}.`);
      }
    }
    columns.push(out);
  }
  return { columns, blocked };
}

/**
 * Checks a whole board description and returns every problem with its path (up to 500, then one "…and N more problems"
 * entry), plus the checked board. Never throws on hostile input.
 */
export function checkDescription(desc: BoardDescription, memberEmails: readonly string[], target?: ImportTarget): CheckResult {
  const problems: ImportProblem[] = [];
  let extra = 0;
  const notes: string[] = [];
  const add: Add = (path, message) => {
    if (problems.length < MAX_PROBLEMS) problems.push({ path, message });
    else extra += 1;
  };
  const finish = (result: Omit<CheckResult, "problems" | "problemCount">): CheckResult => ({
    ...result,
    problemCount: problems.length + extra,
    problems: extra ? [...problems, { path: "", message: `…and ${fmt(extra)} more problem${extra === 1 ? "" : "s"}` }] : problems,
  });
  // Appending, the board keeps its name and workspace; a workspaceId that is given must be the board's.
  const workspaceId = target?.workspaceId ?? desc.workspaceId ?? "";
  const name = target ? target.name : (desc.name ?? "").trim();
  if (target) {
    if (desc.workspaceId && desc.workspaceId !== target.workspaceId) add("workspaceId", "The board is in another workspace");
  } else {
    if (!desc.workspaceId) add("workspaceId", "Pass workspaceId to create a board, or boardId to add to one");
    if (!name) add("name", "The board needs a name");
    else if (name.length > 100) add("name", "A board name can be at most 100 characters");
  }

  const empty: CheckedBoard = { workspaceId, name, columns: [], subitemColumns: [], groups: [], items: [] };
  const columnCount = desc.columns.length + desc.subitemColumns.length;
  const rows = rowCount(desc);
  let overLimit = false;
  if (columnCount > IMPORT_LIMITS.columns) {
    overLimit = true;
    add("columns", `An import can have at most ${fmt(IMPORT_LIMITS.columns)} columns, item and subitem columns together (this one has ${fmt(columnCount)})`);
  }
  if (rows > IMPORT_LIMITS.rows) {
    overLimit = true;
    add("items", `An import can have at most ${fmt(IMPORT_LIMITS.rows)} rows, items and subitems together (this one has ${fmt(rows)})`);
  }
  // Past a limit, stop: checking every cell of a board that is refused anyway wastes time.
  if (overLimit) return finish({ board: empty, notes, unmatchedPeople: [] });
  if (desc.items.length === 0) add("items", "There are no items to import");

  const itemRows = desc.items.map((i) => i.values);
  const subRows = desc.items.flatMap((i) => i.subitems.map((s) => s.values));
  let columns: CheckedColumn[];
  let subitemColumns: CheckedColumn[];
  let groups: { name: string; color: AppearanceColor }[];
  let append: AppendPlan | undefined;
  let blocked: Blocked | undefined;
  let subBlocked: Blocked | undefined;
  if (target) {
    append = { boardId: target.id, groups: [], labels: [] };
    ({ columns, blocked } = appendColumns(desc.columns, "columns", "item", target.columns, itemRows, add, notes, append));
    ({ columns: subitemColumns, blocked: subBlocked } = appendColumns(desc.subitemColumns, "subitemColumns", "subitem", target.columns, subRows, add, notes, append));
    const listed = checkGroups(desc.groups, add, false);
    const onBoard = new Set<string>();
    groups = [];
    for (const g of target.groups) if (!onBoard.has(key(g.name))) (onBoard.add(key(g.name)), groups.push({ name: g.name, color: groupColor(groups.length) }));
    for (const g of listed) {
      if (onBoard.has(key(g.name))) continue;
      onBoard.add(key(g.name));
      groups.push(g);
      append.groups.push(g);
      notes.push(`Group "${show(g.name)}" will be added to the board.`);
    }
  } else {
    columns = checkColumns(desc.columns, "columns", itemRows, add, notes);
    subitemColumns = checkColumns(desc.subitemColumns, "subitemColumns", subRows, add, notes);
    groups = checkGroups(desc.groups, add);
  }
  const groupNames = new Map(groups.map((g) => [key(g.name), g.name]));
  const groupList = show(groups.map((g) => g.name).join(", "), 200);
  const itemCols = columnFinder(columns);
  const subCols = columnFinder(subitemColumns);
  const emails = new Set<string>();
  const items: CheckedItem[] = desc.items.map((item, i) => {
    const at = `items[${i}]`;
    const group = groupNames.get(key(item.group));
    if (!group) add(`${at}.group`, `"${show(item.group)}" is not one of the groups: ${groupList}`);
    const row = checkRow(item, at, itemCols, add, emails, blocked);
    const subitems = item.subitems.map((s, j) => checkRow(s, `${at}.subitems[${j}]`, subCols, add, emails, subBlocked));
    return { group: group ?? item.group.trim(), ...row, subitems };
  });
  const known = new Set(memberEmails.map(key));
  return finish({
    board: { workspaceId, name, columns, subitemColumns, groups, items, ...(append ? { append } : {}) },
    notes, unmatchedPeople: [...emails].filter((e) => !known.has(e)).sort(),
  });
}
