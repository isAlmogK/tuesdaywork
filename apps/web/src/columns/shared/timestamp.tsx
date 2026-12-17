"use client";

import { PeopleAvatars } from "../people/avatars";
import type { CellProps, ColumnUi } from "../types";
import type { Column, Item } from "@/lib/types";

const format = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

/** The ISO time a Created or Last updated column shows for an item. */
export const timestampOf = (column: Pick<Column, "type">, item: Pick<Item, "createdAt" | "updatedAt">) =>
  (column.type === "created" ? item.createdAt : item.updatedAt);

export function formatTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : format.format(ms);
}

function TimestampCell({ column, item, ctx }: CellProps<null>) {
  const text = formatTimestamp(timestampOf(column, item));
  return (
    <div className="flex h-full w-full min-w-0 items-center gap-2 px-cell">
      {column.type === "created" && item.createdBy ? <PeopleAvatars ids={[item.createdBy]} members={ctx.members} max={1} /> : null}
      <span className="truncate text-sm tabular-nums text-muted-foreground">{text}</span>
    </div>
  );
}

// Created / Last updated: read-only in the board. The API can set them (items.update), for migrated items.
export const timestampColumn: ColumnUi<null> = {
  Cell: TimestampCell,
  sortValue: (_value, column, item) => timestampOf(column, item) || null,
};
