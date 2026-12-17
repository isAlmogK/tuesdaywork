"use client";

import { formatDuration } from "../date/value";
import type { CellProps, CellContext } from "../types";
import type { Column, Item } from "@/lib/types";
import { CellText } from "./cell-text";
import { computedSortKey, computedValue, formatComputed, numberFormatOf } from "./computed";

/** Rollup and Formula cells: read-only, worked out from the item's columns or subitems on every render. */
export function ComputedCell({ column, item, ctx }: CellProps<null>) {
  const value = computedValue(column, item, ctx);
  if (value === null) return <CellText />;
  if (value.kind === "error") return <CellText className="text-muted-foreground" title={value.message}>Error</CellText>;
  // A days rollup without a unit of its own reads "12 days".
  const days = value.kind === "number" && column.type === "rollup" && column.settings.function === "days" && typeof column.settings.unit !== "string";
  const text = days ? formatDuration(value.value) : formatComputed(value, numberFormatOf(column, ctx));
  return <CellText align={value.kind === "number" ? "right" : "left"} className="tabular-nums" title={text}>{text}</CellText>;
}

export const computedSort = (_value: unknown, column: Column, item: Item, ctx: CellContext) => computedSortKey(computedValue(column, item, ctx));
