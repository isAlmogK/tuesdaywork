import type { OverviewActivity } from "@/lib/types";

type Entry = Pick<OverviewActivity, "action" | "before" | "after" | "item" | "columnTitles">;

/** A logged name or title, only when it is a string. */
function text(record: Record<string, unknown> | null, key: string): string | undefined {
  const v = record?.[key];
  return typeof v === "string" && v.trim() ? v : undefined;
}

/** "added the group Next up" when the name is there, else "added a group". */
function named(verb: string, thing: string, name: string | undefined): string {
  return name ? `${verb} the ${thing} ${name}` : `${verb} a ${thing}`;
}

/** A rename when the name changed, else a plain change: "renamed the column Owner to “Lead”", "changed the column Owner". */
function renamedOrChanged(e: Entry, thing: string, key: "name" | "title"): string {
  const from = text(e.before, key);
  const to = text(e.after, key);
  if (to && from && to !== from) return `renamed the ${thing} ${from} to “${to}”`;
  return named("changed", thing, to ?? from);
}

/** An automation's name in curly quotes: "changed the automation “Finished work moves to Done”". */
function rule(verb: string, name: string | undefined): string {
  return name ? `${verb} the automation “${name}”` : `${verb} an automation`;
}

/** What happened, without the actor: "changed Status on Webinar #4", "created Hero copy", "created the board". */
export function activitySentence(e: Entry): string {
  const name = e.item?.name ?? "an item";
  switch (e.action) {
    case "items.create":
      return `created ${name}`;
    case "items.move":
      return `moved ${name}`;
    case "items.moveToBoard":
      return `moved ${name} here from ${typeof e.before?.boardName === "string" ? e.before.boardName : "another board"}`;
    case "items.delete":
      return `deleted ${name}`;
    case "items.bulkUpdate":
      return "changed several items";
    case "comments.create":
      return `posted an update on ${name}`;
    case "activity.undo":
      return e.item ? `undid a change to ${name}` : "undid a change to the board";
    case "boards.create":
      return "created the board";
    case "boards.update": {
      const from = text(e.before, "name");
      const to = text(e.after, "name");
      return to && from && to !== from ? `renamed the board to “${to}”` : "changed the board's settings";
    }
    case "boards.delete":
      return "deleted the board";
    case "import.board":
      return "imported the board";
    case "import.append": {
      const n = typeof e.after?.items === "number" ? e.after.items : 0;
      return `imported ${n} more item${n === 1 ? "" : "s"}`;
    }
    case "items.update": {
      const afterName = e.after?.name;
      if (afterName !== undefined && afterName !== e.before?.name) {
        return typeof e.before?.name === "string" ? `renamed ${e.before.name} to “${String(afterName)}”` : `renamed ${name}`;
      }
      const before = (e.before?.values ?? {}) as Record<string, unknown>;
      const after = (e.after?.values ?? {}) as Record<string, unknown>;
      const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      if (changed.length === 1) return `changed ${e.columnTitles[changed[0]!] ?? "a value"} on ${name}`;
      return changed.length ? `changed ${changed.length} values on ${name}` : `updated ${name}`;
    }
    case "groups.create":
      return named("added", "group", text(e.after, "name"));
    case "groups.update":
      return renamedOrChanged(e, "group", "name");
    case "groups.delete":
      return named("deleted", "group", text(e.before, "name"));
    case "columns.create":
      return named("added", "column", text(e.after, "title"));
    case "columns.update":
      return renamedOrChanged(e, "column", "title");
    case "columns.convertToPriority":
      return "made a column a Priority column";
    case "columns.delete":
      return named("deleted", "column", text(e.before, "title"));
    case "files.create":
    case "files.upload":
      return e.item ? `added a file to ${name}` : "added a file";
    case "files.updateText":
      return named("edited", "file", text(e.after, "name"));
    case "files.delete":
      return e.item ? `removed a file from ${name}` : "deleted a file";
    case "docs.create":
      return named("created", "doc", text(e.after, "title"));
    case "docs.update":
      return renamedOrChanged(e, "doc", "title");
    case "docs.delete":
      return "deleted a doc";
    case "forms.create":
      return named("created", "form", text(e.after, "title"));
    case "forms.update":
      return named("changed", "form", text(e.after, "title"));
    case "forms.addQuestion":
      return text(e.after, "label") ? `added the question ${text(e.after, "label")} to a form` : "added a question to a form";
    case "forms.publish":
      return named("published", "form", text(e.after, "title"));
    case "forms.regenerateToken":
      return "made a new link for a form";
    case "forms.delete":
      return named("deleted", "form", text(e.before, "title"));
    case "automations.create":
      return rule("added", text(e.after, "name"));
    case "automations.update":
      return rule("changed", text(e.after, "name"));
    case "automations.setEnabled":
      return e.after?.enabled === true ? "turned on an automation" : "turned off an automation";
    case "automations.delete":
      return rule("deleted", text(e.before, "name"));
    case "folders.create":
      return named("created", "folder", text(e.after, "name"));
    case "folders.update":
      return renamedOrChanged(e, "folder", "name");
    case "folders.delete":
      return "deleted a folder";
    case "workspaces.create":
      return named("created", "workspace", text(e.after, "name"));
    case "workspaces.update": {
      const from = text(e.before, "name");
      const to = text(e.after, "name");
      return to && from && to !== from ? `renamed the workspace to “${to}”` : "changed the workspace's settings";
    }
    case "workspaces.delete":
      return named("deleted", "workspace", text(e.before, "name"));
    case "tokens.create":
      return "created a token";
    case "tokens.revoke":
      return "revoked a token";
    case "tokens.remove":
      return "removed a token";
    case "email.received":
      return `emailed about ${name}`;
    case "email.sent":
      return typeof e.after?.address === "string" && e.after.address ? `emailed ${e.after.address} about ${name}` : `sent an email about ${name}`;
    default:
      // Never the action's id, even for an action added to core after this list.
      return `made a change to ${e.item ? name : "the board"}`;
  }
}

/**
 * Who did it. A rule runs as the person who made it, so an automation's entry is named by the rule in curly quotes
 * (“Finished work moves to Done”), or "An automation" once the rule is deleted; never by that person. Otherwise the
 * member's name, else "Someone".
 */
export function actorName(
  e: Pick<OverviewActivity, "actorId" | "via"> & { automationLabel?: string | null; action?: string; after?: unknown },
  names: Map<string, string>,
): string {
  if (e.via === "automation") return e.automationLabel ? `“${e.automationLabel}”` : "An automation";
  const known = e.actorId ? names.get(e.actorId) : undefined;
  if (known) return known;
  if (e.via === "email") {
    // Nobody in Tuesday did it: the lead wrote (email.received), or the mailbox sent it from somewhere else.
    const after = (e.after ?? {}) as { address?: unknown; mailbox?: unknown };
    const who = e.action === "email.received" ? after.address : after.mailbox;
    if (typeof who === "string" && who) return who;
  }
  return "Someone";
}
