import { z } from "zod";
import { invalid } from "../runtime/errors.ts";
import { type Label, TIMESTAMP_TYPES, columnTypes, isColumnType } from "./types.ts";

export interface ColumnLike { id: string; type: string; title: string; settings: Record<string, unknown> }

export function validateValues(
  cols: ColumnLike[],
  values: Record<string, unknown>,
  memberIds: Set<string>,
  opts: { allowReadOnly?: boolean; allowTimestamps?: boolean } = {},
): Record<string, unknown | null> {
  const byId = new Map(cols.map((c) => [c.id, c]));
  const out: Record<string, unknown | null> = {};
  for (const [columnId, raw] of Object.entries(values)) {
    const col = byId.get(columnId);
    if (!col) throw invalid(`Unknown column ${columnId}. Valid columns: ${cols.map((c) => `${c.title} (${c.id})`).join(", ")}`);
    if (col.type === "files") {
      throw invalid(`${col.title} holds uploaded files. Add files with files.upload (or by dropping them on the cell) and remove them with files.delete.`);
    }
    if (col.settings.readOnly === true && !opts.allowReadOnly) {
      throw invalid(`${col.title} is read-only (it was imported from another tool). Unlock it in the column's settings to edit it.`);
    }
    if (TIMESTAMP_TYPES.has(col.type)) {
      if (!opts.allowTimestamps) throw invalid(`${col.title} shows when the item was ${col.type === "created" ? "created" : "last updated"}. Only items.create and items.update can set it.`);
      if (raw === null) throw invalid(`${col.title} can't be cleared`);
    }
    if (raw === null) { out[columnId] = null; continue; }
    if (!isColumnType(col.type)) throw invalid(`Column ${col.title} has unsupported type ${col.type}`);
    const def = columnTypes[col.type];
    if (!def.value) throw invalid(`Column ${col.title} is computed and cannot be set`);
    const parsed = def.value.safeParse(raw);
    if (!parsed.success) throw invalid(`Invalid value for ${col.title}: ${z.prettifyError(parsed.error)}`);
    const value = parsed.data;

    if (col.type === "status" || col.type === "priority") {
      const labels = (col.settings.labels ?? []) as Label[];
      if (!labels.some((l) => l.id === value)) {
        throw invalid(`${col.title} must be one of: ${labels.map((l) => l.name).join(", ")} (use the label id)`, { labels });
      }
    }
    if (col.type === "dropdown") {
      const options = (col.settings.options ?? []) as Label[];
      const bad = (value as string[]).filter((id) => !options.some((o) => o.id === id));
      if (bad.length) throw invalid(`${col.title} options must be among: ${options.map((o) => o.name).join(", ")}`, { options });
    }
    if (col.type === "people") {
      const bad = (value as string[]).filter((id) => !memberIds.has(id));
      if (bad.length) throw invalid(`${col.title}: ${bad.join(", ")} is not a member of this account`);
    }
    if (col.type === "rating") {
      const max = typeof col.settings.max === "number" ? col.settings.max : 5;
      if ((value as number) > max) throw invalid(`${col.title} must be from 0 to ${max}`);
    }
    if ((col.type === "people" || col.type === "dropdown") && col.settings.multiple === false && (value as string[]).length > 1) {
      throw invalid(`${col.title} allows only one ${col.type === "people" ? "person" : "option"}`);
    }
    out[columnId] = value;
  }
  return out;
}

/**
 * Splits validated values into what goes in items.values and the item timestamps that Created / Last updated columns
 * set. Two columns of one type: the last one wins.
 */
export function splitTimestamps(cols: ColumnLike[], cleaned: Record<string, unknown | null>): { values: Record<string, unknown | null>; createdAt?: Date; updatedAt?: Date } {
  const byId = new Map(cols.map((c) => [c.id, c]));
  const out: { values: Record<string, unknown | null>; createdAt?: Date; updatedAt?: Date } = { values: {} };
  for (const [id, value] of Object.entries(cleaned)) {
    const type = byId.get(id)?.type;
    if (type === "created") out.createdAt = new Date(value as string);
    else if (type === "last_updated") out.updatedAt = new Date(value as string);
    else out.values[id] = value;
  }
  return out;
}
