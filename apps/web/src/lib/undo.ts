import { toast } from "sonner";
import type { UiCaller } from "@/lib/call-context";
import type { Result } from "@/lib/result";
import { type UndoEntry, undoOutcome, undoStack } from "@/lib/undo-stack";
import { uiCall } from "@/server/ui-call";

/**
 * Undoes the newest not-yet-undone `action` on `targetId` (a toast's Undo after a delete, ⌘Z after a board edit).
 * It looks 50 entries back: each undo logs an `activity.undo` on the same target, so a run of edits and their undos
 * would push the next one to undo out of a shorter list.
 */
export async function undoLatest(targetId: string, action: string, call: UiCaller = uiCall): Promise<Result<{ undone: true }>> {
  const list = await call("activity.list", { targetId, limit: 50 });
  if (!list.ok) return list;
  // Your own change, not one an automation made to the same item afterwards: that has its own Undo in Activity.
  const entry = list.data.entries.find((e) => e.action === action && e.undoneAt === null && e.via !== "automation");
  if (!entry) return { ok: false, code: "not_found", message: "We couldn't find that change to undo." };
  return call("activity.undo", { activityId: entry.id });
}

/** Runs an entry popped by ⌘Z: says "Undid: …", or shows why it failed. */
export async function runUndo(entry: UndoEntry): Promise<void> {
  const outcome = undoOutcome(await entry.undo());
  if (outcome.ok) toast(`Undid: ${entry.label}`);
  else if (outcome.message) toast.error(outcome.message);
}

/** How long a toast with Undo stays: long enough to read it and reach the button. */
export const UNDO_TOAST_MS = 10_000;

/**
 * The one way to show an Undo toast. Every undoable change goes through here, and onto the undo stack for ⌘Z: the
 * button and ⌘Z share one entry, so whichever comes first undoes the change and the other can't undo it again.
 * `undo` returns how it went (see UndoEntry) and leaves failures to this; `label` is what ⌘Z says it undid.
 */
export function undoToast(message: string, undo: () => void | Promise<unknown>, kind: "plain" | "success" = "plain", label = message): void {
  const show = kind === "success" ? toast.success : toast;
  let used = false;
  let toastId: string | number | undefined;
  const run = async (): Promise<unknown> => {
    if (used) return false; // undone already: nothing to do or say
    used = true;
    undoStack.drop(entry);
    if (toastId !== undefined) toast.dismiss(toastId);
    return undo();
  };
  const entry: UndoEntry = { label, undo: run };
  undoStack.push(entry);
  toastId = show(message, {
    duration: UNDO_TOAST_MS,
    action: {
      label: "Undo",
      onClick: () => void run().then((value) => {
        const outcome = undoOutcome(value);
        if (!outcome.ok && outcome.message) toast.error(outcome.message);
      }),
    },
  });
}
