import { replySnippet } from "@tuesday/core/email-text";
import type { Email, EmailThread, ItemEmails } from "@/lib/types";
import type { ItemTab } from "../url-state";

/** What the Emails tab says when there is nothing to list, or null when there are threads. */
export function emptyEmails(data: Pick<ItemEmails, "threads" | "addresses">): string | null {
  if (data.threads.length > 0) return null;
  return data.addresses.length === 0 ? "Add an email address to this item to see its emails." : "No emails with this lead yet.";
}

export const emailCount = (data: Pick<ItemEmails, "threads">) => data.threads.reduce((n, t) => n + t.messages.length, 0);

/** The item has an Emails tab when the board has a mailbox or the item already has emails. */
export const showEmailsTab = (data: Pick<ItemEmails, "threads" | "mailboxes"> | null) =>
  data !== null && (data.mailboxes.length > 0 || data.threads.length > 0);

/** The tab the panel opens on: Emails from an Inbox entry about an email (?tab=emails), else Updates. Subitems have no Emails tab. */
export const initialTab = (tab: ItemTab | null, subitem: boolean): "updates" | "emails" => (tab === "emails" && !subitem ? "emails" : "updates");

/** A tab's accessible name, with the muted count it shows when there is one: "Emails 5". */
export const tabName = (name: string, count: number) => (count > 0 ? `${name} ${count}` : name);

export const threadId = (t: Pick<EmailThread, "threadKey" | "mailboxAddress">) => `${t.mailboxAddress} ${t.threadKey}`;

/** The ids of the threads that start open: the one the link names (?thread=), else the newest. `threads` is newest first. */
export function startsOpen(threads: readonly Pick<EmailThread, "threadKey" | "mailboxAddress">[], linked: string | null): Set<string> {
  const open = threads.find((t) => t.threadKey === linked) ?? threads[0];
  return new Set(open ? [threadId(open)] : []);
}

/** A thread's time: its newest message's. */
export function newestAt(thread: Pick<EmailThread, "messages" | "lastAt">): string {
  let newest = thread.messages[0]?.sentAt ?? thread.lastAt;
  for (const m of thread.messages) if (Date.parse(m.sentAt) > Date.parse(newest)) newest = m.sentAt;
  return newest;
}

/** The Emails tab's order: the thread with the newest message first. */
export function threadsNewestFirst<T extends Pick<EmailThread, "messages" | "lastAt">>(threads: T[]): T[] {
  return [...threads].sort((a, b) => Date.parse(newestAt(b)) - Date.parse(newestAt(a)));
}

export const earlierEmails = (n: number) => (n === 1 ? "Show 1 earlier email" : `Show ${n} earlier emails`);

/**
 * A folded thread's row, from its newest message: who wrote ("You" when the mailbox sent it) and the start of what they
 * wrote without the quoted email, that message's label, and "Sending…" or "Not sent" when that is its state.
 */
export function foldedRow(thread: Pick<EmailThread, "messages">): { line: string; label: Email["label"]; status: string | null } {
  const m = thread.messages.at(-1);
  if (!m) return { line: "", label: null, status: null };
  const who = m.direction === "out" ? "You" : m.from.name || m.from.address;
  return { line: `${who}: ${replySnippet(m.body)}`, label: m.direction === "in" ? m.label : null, status: m.status === "queued" || m.status === "failed" ? statusLabel(m) : null };
}

export const isSending = (data: Pick<ItemEmails, "threads">) => data.threads.some((t) => t.messages.some((m) => m.status === "queued"));

export function statusLabel(m: Pick<Email, "status" | "autoReply">): string | null {
  if (m.status === "queued") return "Sending…";
  if (m.status === "failed") return "Not sent";
  return m.autoReply ? "Automatic reply" : null;
}

/** What was written, and the quoted email under it. It lives in core: replies.list cuts its snippets the same way. */
export { splitQuoted } from "@tuesday/core/email-text";

/** The message a reply answers: the thread's last one that arrived or left (not one still sending or not sent). */
export function replyTarget(thread: Pick<EmailThread, "messages">): Email | null {
  return thread.messages.findLast((m) => m.status === "received" || m.status === "sent") ?? null;
}

/** Why the thread can't be answered, or null when it can. */
export function replyBlocked(thread: Pick<EmailThread, "canReply" | "mailboxAddress">): string | null {
  return thread.canReply ? null : `Connect ${thread.mailboxAddress} to reply.`;
}
