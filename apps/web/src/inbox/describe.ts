import type { ActionOutput } from "@tuesday/core";

export type InboxEntry = ActionOutput<"inbox.list">["entries"][number];
export const INBOX_CHANGED = "tuesday:inbox-changed";
/** Per-team unread counts, `Record<teamId, number>`, sent by the sidebar badge for the team menu. */
export const INBOX_COUNTS = "tuesday:inbox-counts";
/** Entries per Inbox page, across all teams. */
export const INBOX_PAGE = 50;

/** A replies summary's board and time range (ISO times), from inbox.list's meta. */
export interface SummaryMeta { boardId: string; from: string; to: string }

// Typed loosely on purpose: an entry may have no item (a replies summary), and its kind may be one this file reads first.
type EntryShape = { kind: string; itemId: string | null; meta?: SummaryMeta | null };

export function describeEntry(e: { kind: string; actorName: string | null }): string {
  if (e.kind === "automation") return "An automation";
  if (e.kind === "summary") return "Replies summary";
  // A lead's email, or a mailbox that needs attention: the summary line under it says which.
  if (e.kind === "email") return "Email";
  const who = e.actorName ?? "Someone";
  if (e.kind === "mention") return `${who} mentioned you`;
  if (e.kind === "assigned") return `${who} assigned you`;
  return `${who} commented`;
}

/** The entry's heading: what happened, and on which item when it has one ("Dana mentioned you on Ship"). */
export function entryTitle(e: { kind: string; actorName: string | null; itemName: string | null }): string {
  const what = describeEntry(e);
  return e.itemName ? `${what} on ${e.itemName}` : what;
}

/** The Replies tab for a summary's board and time range, under All: /inbox?tab=replies&board=…&from=…&to=…. */
export function repliesHref(meta: SummaryMeta): string {
  const q = new URLSearchParams({ tab: "replies", board: meta.boardId, from: meta.from, to: meta.to });
  return `/inbox?${q.toString()}`;
}

/**
 * What opening an entry does: an entry on an item opens the item (an email entry on its emails); a replies summary opens
 * the Replies tab on its board and time range; anything else opens nothing.
 */
export function entryTarget(e: EntryShape):
  | { kind: "item"; itemId: string; tab: "emails" | null }
  | { kind: "replies"; meta: SummaryMeta; href: string }
  | null {
  if (e.itemId) return { kind: "item", itemId: e.itemId, tab: e.kind === "email" ? "emails" : null };
  if (e.meta) return { kind: "replies", meta: e.meta, href: repliesHref(e.meta) };
  return null;
}

/** An entry shows its board when it opens something: an entry with no item and no summary shows none. */
export const showsBoard = (e: EntryShape) => entryTarget(e) !== null;

export interface EmptyInbox { message: string; hint: string; action: { label: string; to: "my-work" | "all" } }

/** The empty Inbox (DESIGN.md copy): what's missing, then one action. */
export function emptyInbox(filter: "all" | "unread"): EmptyInbox {
  if (filter === "unread") {
    return { message: "No unread entries.", hint: "Everything here has been read.", action: { label: "Show all", to: "all" } };
  }
  return {
    message: "Nothing in your Inbox.",
    hint: "Mentions, assignments and replies on your items show up here.",
    action: { label: "Open My Work", to: "my-work" },
  };
}
