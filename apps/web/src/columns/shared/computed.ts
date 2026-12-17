import { type Computed, type Scope, computedText, formulaValue, rollupValue } from "@tuesday/core/computed";
import { toIsoDay } from "@/lib/days";
import type { Column, Item } from "@/lib/types";
import { formatDay, formatTimeline } from "../date/value";
import { formatNumber, numberSettings, type NumberSettings } from "../numbers/value";
import type { SortKey } from "./compare";

// Rollup and Formula cells: their values come from @tuesday/core/computed (the same code core checks settings with).

/** What a computed value reads: the item's columns, its subitems and their columns. */
export interface ComputedContext { itemColumns: Column[]; subitemColumns: Column[]; subitemsOf(itemId: string): Item[] }

function scopeFor(item: Item, ctx: ComputedContext): Scope {
  return {
    columns: item.parentId ? ctx.subitemColumns : ctx.itemColumns,
    subitemColumns: ctx.subitemColumns,
    subitemsOf: item.parentId ? () => [] : ctx.subitemsOf,
    today: toIsoDay(new Date()),
  };
}

/** A Rollup or Formula column's value for an item; null for other types. */
export function computedValue(column: Column, item: Item, ctx: ComputedContext): Computed {
  if (column.type === "rollup") return rollupValue(item, column, scopeFor(item, ctx));
  if (column.type === "formula") return formulaValue(item, column, scopeFor(item, ctx));
  return null;
}

export type NumberFormat = Pick<NumberSettings, "unit" | "unitPosition" | "decimals">;

/** How number results show: the column's own unit and decimals, else (sum, avg, min, max) its numbers source's. */
export function numberFormatOf(column: Column, ctx: Pick<ComputedContext, "subitemColumns">): NumberFormat {
  const own = numberSettings(column.settings);
  if (column.type === "rollup" && typeof column.settings.unit !== "string") {
    const fn = column.settings.function;
    if (fn === "count" || fn === "days") return { unit: "", unitPosition: "right", decimals: 0 };
    const source = ctx.subitemColumns.find((c) => c.id === column.settings.sourceColumnId);
    if (source?.type === "numbers") {
      const s = numberSettings(source.settings);
      return { unit: s.unit, unitPosition: s.unitPosition, decimals: own.decimals ?? s.decimals };
    }
  }
  return { unit: own.unit, unitPosition: own.unitPosition, decimals: own.decimals };
}

export function formatComputed(value: Computed, format: NumberFormat, today: Date = new Date()): string {
  if (value === null) return "";
  switch (value.kind) {
    case "number": return formatNumber(value.value, format);
    case "date": return formatDay(value.value, today);
    case "range": return formatTimeline({ from: value.from, to: value.to }, today);
    default: return computedText(value);
  }
}

export function computedSortKey(value: Computed): SortKey {
  if (value === null) return null;
  switch (value.kind) {
    case "number": return value.value;
    case "text": return value.value.trim() ? value.value.trim().toLowerCase() : null;
    case "boolean": return value.value ? 1 : 0;
    case "date": return value.value;
    case "range": return `${value.from} ${value.to}`;
    case "error": return null;
  }
}
