import { z } from "zod";
import { APPEARANCE_COLORS, type AppearanceColor } from "../appearance.ts";

export const IMPORT_LIMITS = { rows: 20_000, columns: 100, stepRows: 200, uploadBytes: 25 * 1024 * 1024, keepDays: 7 } as const;

/** The writable Tuesday column types an import can create. Anything else comes in as read-only text. */
export const IMPORT_TYPES = [
  "status", "priority", "dropdown", "tags", "text", "long_text", "link", "email", "phone",
  "numbers", "rating", "date", "timeline", "people", "checkbox", "location", "created", "last_updated",
] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];
/** Other tools' names for Tuesday types (monday's creation log is Tuesday's created). */
const IMPORT_TYPE_ALIASES = new Map([["creation_log", "created"]]);
/** A description column's type (lower case) as the Tuesday type it means, when it names one by another name. */
export const importTypeOf = (given: string) => IMPORT_TYPE_ALIASES.get(given) ?? given;

const ColumnInput = z.object({
  title: z.string().max(200),
  type: z.string().max(50).describe(
    `One of ${IMPORT_TYPES.join(", ")} (creation_log means created). Other types (formula, mirror, ...) come in as read-only ` +
    "text; file columns as links. created / last_updated cells (2024-08-27 14:40:10 UTC, an ISO date-time or YYYY-MM-DD) " +
    "become the items' creation and last-change times. Add live formula and rollup columns after the import with columns_create.",
  ),
  labels: z.array(z.object({ name: z.string().max(100), color: z.string().max(20).optional() })).max(200).optional()
    .describe("For status, priority and dropdown. Left out, the labels are taken from the values."),
});
const RowInput = { name: z.string().max(1000), values: z.record(z.string(), z.unknown()).default({}).describe("Keyed by column title. Plain values: a status by its label name, people by email, dates as YYYY-MM-DD, numbers as numbers, a location as an address or { address, lat, lng }, a created / last_updated time as 2024-08-27 14:40:10 UTC.") };

// Lenient on purpose: the checker reports problems with paths, which helps an agent more than a schema error.
export const BoardDescriptionSchema = z.object({
  workspaceId: z.uuid().optional().describe("The Tuesday workspace to create the board in (workspaces_list)"),
  name: z.string().max(200).optional().describe("The new board's name"),
  boardId: z.uuid().optional().describe(
    "An existing board to add these items to, after its items. For a big board, import it in several import_start calls: " +
    "the first creates the board (workspaceId and name), later ones pass its boardId instead. Columns must already be on " +
    "the board (match by title and type); missing groups and labels are added.",
  ),
  columns: z.array(ColumnInput).max(1000).default([]).describe("Item columns. The item name is not a column."),
  subitemColumns: z.array(ColumnInput).max(1000).default([]).describe("Subitem columns, when items have subitems"),
  groups: z.array(z.object({ name: z.string().max(200), color: z.string().max(20).optional() })).max(1000).default([]),
  items: z.array(z.object({ group: z.string().max(200).describe("A group name"), ...RowInput, subitems: z.array(z.object(RowInput)).max(20_000).default([]) }))
    .max(100_000).default([]),
});
export type BoardDescriptionInput = z.input<typeof BoardDescriptionSchema>;
export type BoardDescription = z.output<typeof BoardDescriptionSchema>;

export interface CheckedLabel { name: string; color: AppearanceColor }
export interface CheckedColumn {
  title: string;
  type: ImportType;
  labels: CheckedLabel[];
  /** Unsupported source columns: text the board can't edit (settings.readOnly). */
  readOnly: boolean;
  /** The source's type when it wasn't a Tuesday type (formula, file, ...). */
  importedType: string | null;
  /** Rating columns: the highest rating (5–10). */
  max?: number;
}
export interface CheckedRow { name: string; values: Record<string, unknown> }
export interface CheckedItem extends CheckedRow { group: string; subitems: CheckedRow[] }
/** Adding to an existing board: the groups and labels it lacks, added by the first step. */
export interface AppendPlan {
  boardId: string;
  groups: { name: string; color: AppearanceColor }[];
  labels: { scope: "item" | "subitem"; title: string; labels: CheckedLabel[] }[];
}
export interface CheckedBoard {
  workspaceId: string;
  name: string;
  columns: CheckedColumn[];
  subitemColumns: CheckedColumn[];
  groups: { name: string; color: AppearanceColor }[];
  items: CheckedItem[];
  /** Set when the items go to an existing board instead of a new one. */
  append?: AppendPlan;
}
export interface ImportProblem { path: string; message: string }

const PALETTE: AppearanceColor[] = ["blue", "green", "orange", "purple", "pink", "teal", "yellow", "indigo", "red", "gray"];
// A Map, not an object: label names like "constructor" or "toString" must not reach Object.prototype.
const KNOWN_LABELS = new Map<string, AppearanceColor>([
  ["done", "green"], ["complete", "green"], ["completed", "green"], ["working on it", "orange"], ["in progress", "orange"],
  ["stuck", "red"], ["blocked", "red"], ["not started", "gray"], ["critical", "red"], ["high", "orange"], ["medium", "blue"], ["low", "gray"],
]);

export const isColor = (c: unknown): c is AppearanceColor => typeof c === "string" && (APPEARANCE_COLORS as readonly string[]).includes(c);
export const groupColor = (index: number): AppearanceColor => PALETTE[index % PALETTE.length]!;
export const labelColor = (name: string, index: number): AppearanceColor => {
  const known = KNOWN_LABELS.get(name.trim().toLowerCase());
  return isColor(known) ? known : groupColor(index);
};
export const rowCount = (d: { items: { subitems?: unknown[] }[] }) => d.items.reduce((n, i) => n + 1 + (i.subitems?.length ?? 0), 0);
