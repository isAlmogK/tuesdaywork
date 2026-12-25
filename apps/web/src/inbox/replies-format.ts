import type { ActionInput, ActionOutput } from "@tuesday/core";
import { isEngaged, REPLY_LABEL_NAMES, REPLY_LABELS, type ReplyLabel } from "@tuesday/core/automation-text";
import type { TeamRef, TeamTag } from "@tuesday/core/my-work-merge";

export type Reply = ActionOutput<"replies.list">["replies"][number];
export type TeamReply = Reply & TeamTag;
/** "summary" is what a replies summary counted for its period; it is opened from a summary, not from the views line. */
export type RepliesViewKind = "needs_you" | "all" | "done" | "not_interested" | "auto" | "summary";
/** The Replies tab's views, in order. */
export const REPLY_VIEWS: { value: RepliesViewKind; label: string }[] = [
  { value: "needs_you", label: "Needs you" },
  { value: "all", label: "All" },
  { value: "done", label: "Done" },
  { value: "not_interested", label: "Not interested" },
  { value: "auto", label: "Auto" },
];
export type InboxTab = "notifications" | "replies";
/** One team's loaded conversations: every page loaded so far, and where the next one starts. */
export interface RepliesPart { team: TeamRef; replies: Reply[]; nextCursor: string | null }
export interface RepliesFilters { mailboxId: string | null; boardId: string | null; from: string | null; to: string | null }
type Mailboxes = ActionOutput<"mailboxes.list">["mailboxes"];
export interface MailboxOption { id: string; address: string; teamId: string; boards: { id: string; name: string }[] }
export interface BoardOption { id: string; name: string; teamId: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A time from the address, as the ISO string replies.list takes, or null when there is none or it isn't a time. */
function urlTime(value: string | null): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * The Inbox's address: ?tab=replies opens the Replies tab (anything else, Notifications), with an optional board and
 * time range (from, to: ISO times or dates). A replies summary's link has both ends: see urlView. A value that can't be one is dropped.
 */
export function readInboxUrl(params: { get(name: string): string | null }): { tab: InboxTab; board: string | null; from: string | null; to: string | null } {
  const board = params.get("board");
  return {
    tab: params.get("tab") === "replies" ? "replies" : "notifications",
    board: board && UUID.test(board) ? board : null,
    from: urlTime(params.get("from")),
    to: urlTime(params.get("to")),
  };
}

/**
 * The view an address opens: a period (both ends, a replies summary's link) its summary, one end All, none Needs you.
 * `boardKnown` is false when the address names a board that isn't one of the mailboxes' (deleted, or its mailbox is
 * gone): then the period opens All, since a summary without its board would list every board's replies as one summary.
 */
export const urlView = (url: { from: string | null; to: string | null }, boardKnown = true): RepliesViewKind =>
  url.from && url.to ? (boardKnown ? "summary" : "all") : url.from || url.to ? "all" : "needs_you";

/** A server page's searchParams, read the way URLSearchParams is: the first value of a repeated key. */
export const paramsOf = (record: Record<string, string | string[] | undefined>) => ({
  get: (name: string) => {
    const v = record[name];
    return (Array.isArray(v) ? v[0] : v) ?? null;
  },
});

/**
 * Waiting on someone in the team: they wrote last, it isn't an automatic reply, nobody marked it done, and its label is
 * one worth answering (not read yet counts as Needs a look).
 */
export const needsYou = (r: Pick<Reply, "receivedLast" | "autoReply" | "done" | "label">) => r.receivedLast && !r.autoReply && !r.done && isEngaged(r.label);

/** Who the conversation is with: their name, else their address. */
export const replySender = (r: Pick<Reply, "from">) => r.from.name.trim() || r.from.address;

/** One conversation across teams: a mailbox and a thread. */
export const replyKey = (r: Pick<Reply, "mailboxId" | "threadKey">) => `${r.mailboxId} ${r.threadKey}`;

/** The row's element id (aria-activedescendant): thread keys are Google's ids or "local:<uuid>", so only a few characters change. */
export const replyRowId = (r: Pick<Reply, "mailboxId" | "threadKey">) => `reply-${r.mailboxId}-${r.threadKey.replace(/[^\w-]/g, "_")}`;

/** The count after "Replies" on the Inbox tab: Needs you across the teams shown, nothing at zero. */
export function repliesTabCount(byTeam: Record<string, number>, teamIds: string[]): string | null {
  const n = teamIds.reduce((sum, id) => sum + (byTeam[id] ?? 0), 0);
  if (n <= 0) return null;
  return n > 99 ? "99+" : String(n);
}

/**
 * A row's time: "just now" in the first minute, the time of day today, the date this year, and the date with the year
 * before that. `timeZone` is for tests; the page uses the browser's.
 */
export function replyTime(iso: string, now: number, timeZone?: string): string {
  const then = new Date(iso);
  if (now - then.getTime() < 60_000) return "just now";
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const today = new Date(now);
  if (day(then) === day(today)) return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(then);
  const sameYear = day(then).slice(0, 4) === day(today).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) }).format(then);
}

/** The line over a list cut to a time range from the address, such as "Dec 14, 9:00 AM to Dec 15, 9:00 AM". */
export function dateRangeLabel(from: string | null, to: string | null, format: (iso: string) => string): string | null {
  if (from && to) return `${format(from)} to ${format(to)}`;
  if (from) return `Since ${format(from)}`;
  if (to) return `Until ${format(to)}`;
  return null;
}

/** replies.list's input: the view and the filters that are set. */
export function repliesInput(view: RepliesViewKind, f: RepliesFilters, cursor?: string): ActionInput<"replies.list"> {
  return {
    view,
    ...(f.mailboxId ? { mailboxId: f.mailboxId } : {}),
    ...(f.boardId ? { boardId: f.boardId } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(cursor ? { cursor } : {}),
  };
}

/** The team a mailbox or board filter belongs to (a mailbox's boards are its team's), or null to ask every team. */
export function filterTeam(f: Pick<RepliesFilters, "mailboxId" | "boardId">, mailboxes: MailboxOption[], boards: BoardOption[]): string | null {
  if (f.mailboxId) return mailboxes.find((m) => m.id === f.mailboxId)?.teamId ?? null;
  if (f.boardId) return boards.find((b) => b.id === f.boardId)?.teamId ?? null;
  return null;
}

/** Every team's connected mailboxes, for the mailbox filter. */
export function mailboxOptions(lists: { team: TeamRef; mailboxes: Mailboxes }[]): MailboxOption[] {
  return lists.flatMap((l) => l.mailboxes.map((m) => ({ id: m.id, address: m.address, teamId: l.team.id, boards: m.boards.map((b) => ({ id: b.id, name: b.name })) })));
}

/** The boards the mailboxes work with, each once, by name: the board filter's choices. */
export function boardOptions(mailboxes: MailboxOption[]): BoardOption[] {
  const byId = new Map<string, BoardOption>();
  for (const m of mailboxes) for (const b of m.boards) if (!byId.has(b.id)) byId.set(b.id, { id: b.id, name: b.name, teamId: m.teamId });
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const newestFirst = (a: Reply, b: Reply) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0);

/**
 * The rows to show from every team's pages, newest first. A team with more to load holds back the others' older rows,
 * so Load more only adds rows under the ones on screen: nothing is shown that is older than the oldest row loaded from
 * a team with more.
 */
export function mergeReplies(parts: RepliesPart[]): TeamReply[] {
  const horizon = parts
    .filter((p) => p.nextCursor !== null && p.replies.length > 0)
    .reduce<string | null>((h, p) => {
      const oldest = p.replies.at(-1)!.lastAt;
      return h === null || oldest > h ? oldest : h;
    }, null);
  return parts
    .flatMap((p) => p.replies.map((r) => ({ ...r, teamId: p.team.id, teamName: p.team.name })))
    .filter((r) => horizon === null || r.lastAt >= horizon)
    .sort(newestFirst);
}

/** Marking a row done (or not done) takes it out of Needs you and All (or out of Done). A summary keeps both. */
export const leavesView = (view: RepliesViewKind, done: boolean) => (done ? view === "needs_you" || view === "all" : view === "done");

/** The empty Replies list (DESIGN.md copy): All says how replies come in; the other views offer All; a summary is closed. */
export function emptyReplies(view: RepliesViewKind): { message: string; hint: string | null; showAll: boolean } {
  if (view === "summary") return { message: "No replies in this summary.", hint: null, showAll: false };
  if (view === "all") return { message: "No replies yet.", hint: "Connect a mailbox in Settings → Email.", showAll: false };
  if (view === "not_interested") return { message: "Nobody said no.", hint: null, showAll: true };
  if (view === "done") return { message: "Nothing is marked done.", hint: null, showAll: true };
  if (view === "auto") return { message: "No automatic replies.", hint: "Out-of-office notes, auto-replies and mail that isn't about the sale go here.", showAll: true };
  return { message: "No replies need you.", hint: null, showAll: true };
}

/**
 * The label a received message shows: a message not read yet counts as Needs a look. Null for a conversation nobody
 * replied to (no received message) and for sent mail.
 */
export function shownLabel(m: { received: boolean; label: ReplyLabel | null }): ReplyLabel | null {
  return m.received ? m.label ?? "needs_look" : null;
}

/** Each label's chip colour, from the label colours: the ones that need an answer stand out, the rest are gray. */
const CHIP_COLORS: Partial<Record<ReplyLabel, string>> = {
  hot: "red", interested: "green", question: "blue", not_now: "amber", referral: "purple", needs_look: "orange",
};
export const labelChipColor = (label: ReplyLabel) => CHIP_COLORS[label] ?? "gray";

/** The eleven labels with their names, in the order the label list has them: the Change label menu. */
export const LABEL_CHOICES: { value: ReplyLabel; name: string }[] = REPLY_LABELS.map((value) => ({ value, name: REPLY_LABEL_NAMES[value] }));

const followUpDay = (year: boolean) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });

/**
 * "Follow up Mar 3" for a follow-up day (YYYY-MM-DD), with the year when it isn't this one; null without one. `today` is
 * the reader's day, YYYY-MM-DD.
 */
export function followUpText(day: string | null, today: string): string | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return `Follow up ${followUpDay(day.slice(0, 4) !== today.slice(0, 4)).format(date)}`;
}

/** The reader's day, YYYY-MM-DD, in their time zone (`timeZone` is for tests). */
export const localDay = (now: number, timeZone?: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));

/**
 * A row's line under the subject: the reason, then the follow-up day. Null when there is neither. `today` is null until
 * the page knows the reader's day (after mount): the follow-up waits for it.
 */
export function reasonLine(r: Pick<Reply, "reason" | "followUpOn">, today: string | null): string | null {
  const parts = [r.reason.trim(), today === null ? null : followUpText(r.followUpOn, today)].filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(" · ") : null;
}

/** The toast after Add as lead: the new item, or a rule that will make it. */
export function addedAsLead(res: { queued: boolean; boardName: string }, reply: Pick<Reply, "from">): string {
  return res.queued ? "Adding the lead. It will show in a moment." : `Added ${replySender(reply)} to ${res.boardName}.`;
}
