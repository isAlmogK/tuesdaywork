"use client";

import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { UiCaller } from "@/lib/call-context";
import { undoLatest, undoToast } from "@/lib/undo";

/** itemCount null while it loads: the sentence leaves the number out. */
export function deleteBoardDescription(itemCount: number | null): string {
  const items = itemCount === null ? "items" : `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
  return `Its ${items}, groups, columns, updates and files go with it. You can undo this right after.`;
}

/** Deletes a board, offers Undo in the toast, and leaves the board's page for My Work when it was open. */
export function useDeleteBoard(call: UiCaller) {
  const router = useRouter();
  const pathname = usePathname();
  return async function deleteBoard(board: { id: string; name: string }): Promise<boolean> {
    const res = await call("boards.delete", { boardId: board.id });
    if (!res.ok) {
      toast.error(res.message);
      return false;
    }
    undoToast(`Deleted “${board.name}”`, () =>
      undoLatest(board.id, "boards.delete", call).then((r) => {
        if (r.ok) router.refresh();
        return r;
      }),
    );
    if (pathname === `/boards/${board.id}` || pathname.startsWith(`/boards/${board.id}/`)) router.push("/my-work");
    router.refresh();
    return true;
  };
}

export function DeleteBoardDialog({ name, itemCount, open, onOpenChange, onConfirm }: {
  name: string; itemCount: number | null; open: boolean; onOpenChange(open: boolean): void; onConfirm(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
          <AlertDialogDescription>{deleteBoardDescription(itemCount)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>Delete board</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
