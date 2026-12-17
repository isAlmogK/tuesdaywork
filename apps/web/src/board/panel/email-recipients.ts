import type { Email, EmailThread, ItemEmails } from "@/lib/types";
import { replyTarget } from "./email-format";

/** Who an email goes to: lower-cased addresses, each in one of the two lists. */
export interface Recipients { to: string[]; cc: string[] }
/** An address the To and Cc menus offer. */
export interface Choice { address: string; name: string }

const key = (address: string) => address.trim().toLowerCase();
const unique = (addresses: string[]) => [...new Set(addresses.map(key).filter(Boolean))];

/**
 * Who a new email starts with: the person (a subitem's address) who wrote last on this item, else the first person, else
 * the item's own address. Automatic replies don't count.
 */
export function startingTo({ addresses, threads }: Pick<ItemEmails, "addresses" | "threads">): string {
  const people = new Set(addresses.filter((a) => a.person).map((a) => key(a.address)));
  let last: Email | null = null;
  for (const m of threads.flatMap((t) => t.messages)) {
    if (m.direction !== "in" || m.autoReply || !people.has(key(m.from.address))) continue;
    if (!last || Date.parse(m.sentAt) > Date.parse(last.sentAt)) last = m;
  }
  return key(last?.from.address ?? (addresses.find((a) => a.person) ?? addresses[0])?.address ?? "");
}

/** The people on the item (subitems' addresses), the one a new email starts with first. */
export function peopleOn(data: Pick<ItemEmails, "addresses" | "threads">): string[] {
  const people = data.addresses.filter((a) => a.person).map((a) => key(a.address));
  const first = startingTo(data);
  return people.length === 0 ? [] : [first, ...people.filter((a) => a !== first)];
}

/** Puts an address in To or Cc, taking it out of the other; takes it out when it is already there. */
export function moveRecipient(r: Recipients, field: keyof Recipients, address: string): Recipients {
  const without = { to: r.to.filter((a) => a !== address), cc: r.cc.filter((a) => a !== address) };
  return r[field].includes(address) ? without : { ...without, [field]: [...without[field], address] };
}

/**
 * The message a reply's recipients come from: the last one a person wrote, else the last one the mailbox sent, else an
 * automatic reply (its sender is often a no-reply address, so only when there is nothing else).
 */
function replySource(thread: Pick<EmailThread, "messages">): Email | null {
  return thread.messages.findLast((m) => m.direction === "in" && !m.autoReply)
    ?? thread.messages.findLast((m) => m.direction === "out" && m.status === "sent") ?? replyTarget(thread);
}

/**
 * A reply goes to whoever wrote last. When nobody has answered yet, it goes to the people the mailbox wrote to, or, when it
 * wrote only to the company's address, to the first of `people` (peopleOn).
 */
export function replyTo(thread: Pick<EmailThread, "messages">, people: string[] = []): string[] {
  const m = replySource(thread);
  if (!m) return [];
  if (m.direction === "in" && !m.autoReply) return unique([m.from.address]);
  const to = unique(m.direction === "in" ? [m.from.address] : m.to.map((a) => a.address));
  return people.length > 0 && !to.some((a) => people.includes(a)) ? [people[0]!] : to;
}

/** The thread's mailbox, every address it sent from, and the board's other mailboxes: never someone to write to. */
const ownMail = (thread: Pick<EmailThread, "messages" | "mailboxAddress">, mailboxes: string[]) =>
  new Set([thread.mailboxAddress, ...mailboxes, ...thread.messages.filter((m) => m.direction === "out").map((m) => m.from.address)].map(key));

/** Reply all: everyone on the message a reply comes from who is not in To already. */
export function replyAllCc(thread: Pick<EmailThread, "messages" | "mailboxAddress">, mailboxes: string[], people: string[] = []): string[] {
  const m = replySource(thread);
  const skip = new Set([...ownMail(thread, mailboxes), ...replyTo(thread, people)]);
  return m ? unique([...m.to, ...m.cc].map((a) => a.address)).filter((a) => !skip.has(a)) : [];
}

/** Who a reply can go to: the item's addresses, then the people in the thread (not the senders of automatic replies). */
export function replyChoices(thread: Pick<EmailThread, "messages" | "mailboxAddress">, addresses: Choice[], mailboxes: string[]): Choice[] {
  const own = ownMail(thread, mailboxes);
  const starts = new Set(replyTo(thread));
  const inThread = thread.messages.flatMap((m) => [...(m.autoReply && !starts.has(key(m.from.address)) ? [] : [m.from]), ...m.to, ...m.cc]);
  const choices = new Map<string, string>();
  for (const a of [...addresses, ...inThread]) {
    const address = key(a.address);
    if (address && !own.has(address)) choices.set(address, choices.get(address) || a.name);
  }
  return [...choices].map(([address, name]) => ({ address, name }));
}
