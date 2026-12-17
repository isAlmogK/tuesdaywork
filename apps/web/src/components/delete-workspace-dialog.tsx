"use client";

import { usePathname, useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { UiCaller } from "@/lib/call-context";
import { deleteWorkspaceDescription, nameMatches, pageInWorkspace, type WorkspaceCounts, type WorkspaceIds } from "./delete-workspace";

/** Deletes a workspace for good (there is no Undo) and leaves its pages for My Work. */
export function useDeleteWorkspace(call: UiCaller) {
  const router = useRouter();
  const pathname = usePathname();
  return async function deleteWorkspace(ws: WorkspaceIds & { name: string }): Promise<boolean> {
    const res = await call("workspaces.delete", { workspaceId: ws.id });
    if (!res.ok) {
      toast.error(res.message);
      return false;
    }
    toast(`Deleted “${ws.name}”`);
    if (pageInWorkspace(pathname, ws)) router.push("/my-work");
    router.refresh();
    return true;
  };
}

/** Deleting a workspace is permanent, so Delete workspace waits for its name to be typed. */
export function DeleteWorkspaceDialog({ name, counts, open, onOpenChange, onConfirm }: {
  name: string; counts: WorkspaceCounts; open: boolean; onOpenChange(open: boolean): void; onConfirm(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        {/* The content unmounts when the dialog closes, so the typed name starts empty each time. */}
        <ConfirmByName name={name} counts={counts} onConfirm={onConfirm} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmByName({ name, counts, onConfirm }: { name: string; counts: WorkspaceCounts; onConfirm(): void }) {
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const ok = nameMatches(typed, name);
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
        <AlertDialogDescription>{deleteWorkspaceDescription(counts)}</AlertDialogDescription>
      </AlertDialogHeader>
      <div className="space-y-2">
        <Label htmlFor={inputId} className="block font-normal leading-normal">
          Type <span className="font-medium">{name}</span> to confirm
        </Label>
        <Input
          id={inputId}
          value={typed}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && ok) {
              e.preventDefault();
              onConfirm();
            }
          }}
        />
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction variant="destructive" disabled={!ok} onClick={onConfirm}>Delete workspace</AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}
