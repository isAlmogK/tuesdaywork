"use client";

import { ClipboardCopyIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Item } from "@/lib/types";
import { useUiCall } from "@/lib/call-context";
import { useBoardApi } from "../board-context";
import { itemForAi } from "./copy-for-ai";

/** Copies the item, its subitems and its updates as markdown, for pasting into an AI chat. */
export function CopyForAiButton({ item }: { item: Item }) {
  const api = useBoardApi();
  const { call } = useUiCall();
  const [busy, setBusy] = useState(false);

  async function build(): Promise<string> {
    const res = await call("comments.list", { itemId: item.id });
    if (!res.ok) throw new Error(res.message);
    const ctx = api.cellContext;
    return itemForAi({
      item,
      board: api.board,
      parentName: item.parentId ? api.itemsById[item.parentId]?.name : undefined,
      columns: item.parentId ? api.subitemColumns : api.itemColumns,
      subitemColumns: api.subitemColumns,
      members: api.members,
      subitems: item.parentId ? [] : ctx.subitemsOf(item.id).map((s) => ({ name: s.name, values: s.values, done: ctx.isDone(s) })),
      comments: res.data.comments,
      origin: window.location.origin,
    });
  }

  // The clipboard write starts inside the click (Safari refuses one that starts after an await); the text follows.
  async function copy() {
    setBusy(true);
    const text = build();
    try {
      if (typeof ClipboardItem !== "undefined") {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
      toast("Copied for AI");
    } catch {
      const loadFailed = await text.then(() => null, (e: unknown) => (e instanceof Error ? e.message : null));
      toast.error(loadFailed ?? "Your browser blocked the clipboard. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="Copy for AI" disabled={busy} onClick={() => void copy()}>
          <ClipboardCopyIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Copy for AI</TooltipContent>
    </Tooltip>
  );
}
