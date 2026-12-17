"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import { toast } from "sonner";
import { duplicateBoard } from "@/server/duplicate-board";

/** Copy link in the board and folder menus: the page's full address, for pasting into a chat or a doc. */
export async function copyLink(path: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(`${location.origin}${path}`);
    toast("Link copied");
  } catch {
    toast.error("We couldn't copy the link. Copy it from the address bar instead.");
  }
}

/** Duplicate in the board menus: copies the board's groups and columns (not its items), then opens the copy. */
export function useDuplicateBoard() {
  const router = useRouter();
  // A copy takes several calls: a second pick while one is running would make two.
  const busy = useRef(false);
  return async function duplicate(boardId: string): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    const working = toast.loading("Copying the board…");
    const res = await duplicateBoard(boardId);
    toast.dismiss(working);
    busy.current = false;
    if (!res.ok) return void toast.error(res.message);
    if (res.data.incomplete) toast.warning("The copy is missing some groups or columns. Check it against the original.");
    router.push(`/boards/${res.data.id}`);
    router.refresh();
  };
}
