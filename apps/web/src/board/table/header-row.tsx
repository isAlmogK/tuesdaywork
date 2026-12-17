"use client";

import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AddColumnCell, ColumnHeaderCell, NameHeaderCell } from "./column-header";

export function HeaderRow({ scope, columns, template, sticky = false, accent }: { scope: "item" | "subitem"; columns: Column[]; template: string; sticky?: boolean; accent?: string }) {
  const ids = columns.map((c) => c.id);
  return (
    <div
      role="row"
      className={cn("grid border-b border-grid-line bg-header-bg text-xs font-medium text-muted-foreground", sticky ? "sticky top-0 z-10 h-10" : "h-full")}
      style={{ gridTemplateColumns: template }}
    >
      <NameHeaderCell scope={scope} indent={scope === "subitem" ? 12 : 16} accent={accent} />
      {columns.map((column) => <ColumnHeaderCell key={column.id} column={column} visibleIds={ids} />)}
      <AddColumnCell scope={scope} />
    </div>
  );
}
