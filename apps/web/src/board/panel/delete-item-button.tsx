"use client";

import { Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Result } from "@/lib/result";
import type { Item } from "@/lib/types";
import { useUiCall } from "@/lib/call-context";
import { undoToast } from "@/lib/undo";
import { useBoardApi } from "../board-context";
import { closeItem } from "../url-actions";

/**
 * Deleting one item: `ask(item)` opens the confirm, and Delete removes it and shows the Undo toast. Render `dialog`
 * once where the hook is used (the item panel, and once per board for the row menus).
 */
export function useDeleteItem(): { ask(item: Item): void; dialog: ReactNode } {
  const api = useBoardApi();
  const router = useRouter();
  const { call } = useUiCall();
  const [item, setItem] = useState<Item | null>(null);
  // The dialog keeps the last item's name while it closes.
  const [shown, setShown] = useState<Item | null>(null);
  // The dialog has no trigger of its own, so closing it puts focus back where it was asked from (the panel's button).
  const returnFocus = useRef<HTMLElement | null>(null);

  // Resolves to the outcome; undoToast shows a failure (from the toast's button or ⌘Z).
  const undoDelete = useCallback(async (target: Item): Promise<Result<unknown>> => {
    const list = await call("activity.list", { targetId: target.id, limit: 5 });
    const entry = list.ok ? list.data.entries.find((e) => e.action === "items.delete" && e.undoneAt === null) : undefined;
    if (!entry) return { ok: false, code: "not_found", message: "We couldn't find that deletion to undo." };
    const res = await call("activity.undo", { activityId: entry.id });
    if (res.ok) router.refresh();
    return res;
  }, [call, router]);

  async function confirmDelete(target: Item) {
    // The panel closes when it shows the item being deleted.
    if (new URLSearchParams(window.location.search).get("item") === target.id) closeItem();
    if (await api.deleteItem(target.id)) {
      undoToast(`Deleted “${target.name}”`, () => undoDelete(target));
    }
  }

  const ask = useCallback((target: Item) => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setItem(target);
    setShown(target);
  }, []);

  const dialog = (
    <AlertDialog open={item !== null} onOpenChange={(open) => { if (!open) setItem(null); }}>
      <AlertDialogContent
        onCloseAutoFocus={(e) => {
          const el = returnFocus.current;
          if (el?.isConnected) {
            e.preventDefault();
            el.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{shown?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {shown?.parentId ? "The subitem is removed from the board." : "The item and its subitems are removed from the board."} You can undo it from the message that follows.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (item) void confirmDelete(item); }}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { ask, dialog };
}

export function DeleteItemButton({ item }: { item: Item }) {
  const { ask, dialog } = useDeleteItem();
  return (
    <>
      <Button size="icon-sm" variant="ghost" aria-label="Delete item" onClick={() => ask(item)}>
        <Trash2Icon />
      </Button>
      {dialog}
    </>
  );
}
