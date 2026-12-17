"use client";

import Link from "next/link";
import { LabelPill } from "@/columns/shared/label-pill";
import type { ItemLink } from "@/lib/types";
import { cn } from "@/lib/utils";

const BASE = "inline-flex max-w-full items-center gap-1.5 rounded-md border bg-muted/50 px-1.5 py-0.5 align-middle text-sm";

/** A tuesday://item link in a doc: the item's name and status. undefined while it loads; null when it's gone. */
export function ItemChip({ link }: { link: ItemLink | null | undefined }) {
  if (link === undefined) return <span data-item-chip data-testid="item-chip" className={cn(BASE, "text-muted-foreground")}>…</span>;
  if (link === null) return <span data-item-chip data-testid="item-chip" className={cn(BASE, "text-muted-foreground line-through")}>Item not found</span>;
  return (
    <Link
      data-item-chip
      data-testid="item-chip"
      href={`/boards/${link.boardId}?item=${link.itemId}`}
      title={`${link.name} on ${link.boardName}`}
      className={cn(BASE, "text-foreground hover:bg-muted")}
    >
      <span className="truncate font-medium">{link.name}</span>
      {link.status ? <LabelPill label={{ id: link.itemId, name: link.status.name, color: link.status.color }} className="h-5 leading-5" /> : null}
    </Link>
  );
}
