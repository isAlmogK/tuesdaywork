"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { UiCaller } from "@/lib/call-context";
import { undoLatest, undoToast } from "@/lib/undo";
import { deleteFolderDescription, folderContents, pageInFolder, type FolderTree } from "./delete-folder";

/** Deletes a folder and everything in it, offers Undo in the toast, and leaves the page when it was inside the folder. */
export function useDeleteFolder(call: UiCaller) {
  const router = useRouter();
  const pathname = usePathname();
  return async function deleteFolder(tree: FolderTree & { folder: { name: string } }, workspaceId: string): Promise<boolean> {
    const { folder } = tree;
    const res = await call("folders.delete", { folderId: folder.id, recursive: true });
    if (!res.ok) {
      toast.error(res.message);
      return false;
    }
    undoToast(`Deleted “${folder.name}”`, () =>
      undoLatest(folder.id, "folders.delete", call).then((r) => {
        if (r.ok) router.refresh();
        return r;
      }),
    );
    if (pageInFolder(pathname, folderContents(tree).ids)) router.push(`/workspaces/${workspaceId}`);
    router.refresh();
    return true;
  };
}

export function DeleteFolderDialog({ tree, onOpenChange, onConfirm }: {
  /** The folder to delete; null keeps the dialog closed. */
  tree: (FolderTree & { folder: { name: string } }) | null; onOpenChange(open: boolean): void; onConfirm(): void;
}) {
  // The dialog animates out after tree turns null; keep the last folder so its title doesn't blank while it closes.
  const [last, setLast] = useState(tree);
  if (tree && tree !== last) setLast(tree);
  const shown = tree ?? last;
  return (
    <AlertDialog open={tree !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{shown?.folder.name ?? ""}”?</AlertDialogTitle>
          <AlertDialogDescription>{shown ? deleteFolderDescription(folderContents(shown).counts) : null}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>Delete folder</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
