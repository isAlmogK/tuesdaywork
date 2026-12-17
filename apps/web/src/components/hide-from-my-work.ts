"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { UiCaller } from "@/lib/call-context";
import { undoToast } from "@/lib/undo";

/** Sent when the caller's hidden boards change, so an open My Work reloads (it keeps its own copy of the data). */
export const MY_WORK_HIDDEN_CHANGED = "tuesday:my-work-hidden-changed";

/** The board menu's item: "Hide from my My Work", or "Show in my My Work" when it's hidden. */
export const hideFromMyWorkLabel = (hidden: boolean) => (hidden ? "Show in my My Work" : "Hide from my My Work");

/**
 * Hides a board from the caller's own My Work (or shows it again), with Undo in the toast after hiding. The sidebar,
 * the board menu, Settings → Preferences and My Work's Boards tab read the list from the server, so it refreshes.
 */
export function useHideFromMyWork(call: UiCaller) {
  const router = useRouter();
  return async function setHidden(boardId: string, hidden: boolean): Promise<boolean> {
    const res = await call("myWork.hideBoard", { boardId, hidden });
    if (!res.ok) {
      toast.error(res.message);
      return false;
    }
    // setHidden shows its own error and resolves to false, which tells undoToast and ⌘Z the undo failed.
    if (hidden) undoToast("Hidden from your My Work", () => setHidden(boardId, false));
    else toast("Shown in your My Work");
    router.refresh();
    window.dispatchEvent(new Event(MY_WORK_HIDDEN_CHANGED));
    return true;
  };
}
