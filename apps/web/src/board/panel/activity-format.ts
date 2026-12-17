import type { ActivityEntry } from "@/lib/types";
import { actorName } from "@/workspaces/activity-sentence";

// Mirrors UNDOABLE in packages/core/src/actions/activity.ts.
const UNDOABLE = new Set(["items.update", "items.move", "items.delete", "boards.delete"]);

export function canUndo(entry: Pick<ActivityEntry, "action" | "undoneAt">): boolean {
  return UNDOABLE.has(entry.action) && entry.undoneAt === null;
}

export function describeActivity(entry: Pick<ActivityEntry, "action" | "before" | "after">, columnTitle: (columnId: string) => string | undefined): string {
  switch (entry.action) {
    case "items.create":
      return "created this item";
    case "items.move":
      return "moved this item";
    case "items.moveToBoard":
      return `moved this item from ${typeof entry.before?.boardName === "string" ? entry.before.boardName : "another board"}`;
    case "items.delete":
      return "deleted this item";
    case "comments.create":
      return "posted an update";
    case "activity.undo":
      return "undid a change";
    case "items.update": {
      const afterName = entry.after?.name;
      if (afterName !== undefined && afterName !== entry.before?.name) return `renamed this item to “${String(afterName)}”`;
      const before = (entry.before?.values ?? {}) as Record<string, unknown>;
      const after = (entry.after?.values ?? {}) as Record<string, unknown>;
      const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      if (changed.length === 1) return `changed ${columnTitle(changed[0]!) ?? "a value"}`;
      return changed.length ? `changed ${changed.length} values` : "updated this item";
    }
    case "email.received":
    case "email.sent": {
      const after = (entry.after ?? {}) as { subject?: unknown; address?: unknown };
      const subject = typeof after.subject === "string" && after.subject ? after.subject : "(no subject)";
      if (entry.action === "email.received") return `sent an email: “${subject}”`;
      return `emailed ${typeof after.address === "string" && after.address ? after.address : "a lead"}: “${subject}”`;
    }
    default:
      // Never the action's id, even for an action added to core after this list.
      return "made a change to this item";
  }
}

const VIA: Record<string, string> = {
  ui: "in Tuesday",
  api: "through the API",
  mcp: "through an AI agent",
  form: "through a form",
  cli: "through the CLI",
  ai_chat: "through ⌘K chat",
  automation: "by an automation",
};

export function viaLabel(via: string, automationLabel?: string | null): string {
  if (via === "automation" && automationLabel) return `by the automation “${automationLabel}”`;
  return VIA[via] ?? via;
}

/**
 * One Activity line: who, what, and where it came from. An automation's line leads with its rule (or "An automation"
 * once the rule is deleted), never with the person the rule runs as, and has no "by the automation …" after it.
 */
export function activityLine(
  entry: Pick<ActivityEntry, "actorId" | "via" | "automationLabel" | "action" | "before" | "after">,
  names: Map<string, string>,
  columnTitle: (columnId: string) => string | undefined,
): { actor: string; automation: boolean; sentence: string; via: string | null } {
  const automation = entry.via === "automation";
  return {
    actor: actorName(entry, names),
    automation,
    sentence: describeActivity(entry, columnTitle),
    // An email's line already says it is an email.
    via: automation || entry.via === "email" ? null : viaLabel(entry.via, entry.automationLabel),
  };
}
