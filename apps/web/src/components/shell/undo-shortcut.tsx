"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { runUndo } from "@/lib/undo";
import { isUndoKey, undoStack } from "@/lib/undo-stack";

/** ⌘Z anywhere in the app: undoes the newest change made in this tab. Text fields keep their own undo. Renders nothing. */
export function UndoShortcut() {
  useEffect(() => {
    // One undo at a time: two quick presses on one item would otherwise both find the same newest change to undo.
    let queue: Promise<void> = Promise.resolve();
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || !isUndoKey(e)) return;
      e.preventDefault();
      const entry = undoStack.pop();
      if (!entry) return void toast("Nothing to undo.");
      // A request that never answered (offline) still frees the queue for the next press.
      queue = queue.then(() => runUndo(entry)).catch(() => void toast.error("That didn't work"));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
