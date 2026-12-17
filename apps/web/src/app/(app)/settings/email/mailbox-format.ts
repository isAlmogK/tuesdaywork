import type { ActionOutput } from "@tuesday/core";

export type Mailbox = ActionOutput<"mailboxes.list">["mailboxes"][number];
export interface BoardOption { id: string; name: string; workspace: string }

/** The mailbox's state in words: a label, one line under it, and whether that line is a problem to act on. */
export function mailboxState(m: Pick<Mailbox, "status" | "lastError" | "lastSyncedAt" | "boards">, ago: (iso: string) => string): { label: string; detail: string; problem: boolean } {
  if (m.status === "needs_attention") {
    return { label: "Needs attention", detail: `${(m.lastError ?? "Google refused the sign-in").replace(/\.$/, "")}. Enter a new app password to start again.`, problem: true };
  }
  if (m.status === "paused") return { label: "Paused", detail: "Its board was deleted. Choose a board to start again.", problem: true };
  // Connected with no board: the sign-in works, and no mail is read until it has one.
  if (m.boards.length === 0) return { label: "Not reading yet", detail: "Choose a board in Edit mailbox to start reading its mail.", problem: false };
  if (m.lastError) return { label: "Active", detail: m.lastError, problem: true };
  return { label: "Active", detail: m.lastSyncedAt ? `Checked ${ago(m.lastSyncedAt)}` : "The first check runs within a minute", problem: false };
}

export function canConnect(v: { address: string; name: string; password: string }): boolean {
  return /^\S+@\S+\.\S+$/.test(v.address.trim()) && v.name.trim() !== "" && v.password.trim() !== "";
}

/** The boards under their workspace, in the order the page lists them. */
export function groupByWorkspace(boards: BoardOption[]): { workspace: string; boards: BoardOption[] }[] {
  const groups: { workspace: string; boards: BoardOption[] }[] = [];
  for (const b of boards) {
    const last = groups.at(-1);
    if (last && last.workspace === b.workspace) last.boards.push(b);
    else groups.push({ workspace: b.workspace, boards: [b] });
  }
  return groups;
}

/** The board for new people the form shows: the chosen one while it is ticked, else the only ticked board, else none (""). */
export function newPeopleBoard(ticked: readonly string[], chosen: string): string {
  if (chosen !== "" && ticked.includes(chosen)) return chosen;
  return ticked.length === 1 ? ticked[0]! : "";
}

/**
 * What the form sends for its boards: every ticked board, the board for new people first (core reads that one first when
 * an address is on two boards), the rest in the page's order. No board ticked sends none: the mailbox is connected and
 * reads nothing until it has one. Null while two or more are ticked and the board for new people isn't settled.
 */
export function boardsInput(ticked: readonly string[], chosen: string, boards: BoardOption[]): { boardIds: string[]; boardId?: string } | null {
  if (ticked.length === 0) return { boardIds: [] };
  const boardId = newPeopleBoard(ticked, chosen);
  if (boardId === "") return null;
  const order = new Map(boards.map((b, i) => [b.id, i]));
  const rest = [...new Set(ticked)].filter((id) => id !== boardId)
    .sort((a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER));
  return { boardIds: [boardId, ...rest], boardId };
}

/** A mailbox row's boards: the board for new people first. */
export function boardsText(m: Pick<Mailbox, "boards" | "boardId">): string {
  if (m.boards.length === 0) return "No board";
  const first = m.boards.filter((b) => b.id === m.boardId);
  return [...first, ...m.boards.filter((b) => b.id !== m.boardId)].map((b) => b.name).join(", ");
}

export interface SharedBoard { boardId: string; boardName: string; mailboxes: { id: string; address: string }[]; defaultId: string | null }

/** Boards that two or more mailboxes work with, each with its default mailbox for new emails. */
export function sharedBoards(mailboxes: Pick<Mailbox, "id" | "address" | "boards">[]): SharedBoard[] {
  const byBoard = new Map<string, SharedBoard>();
  for (const m of mailboxes) {
    for (const b of m.boards) {
      const entry = byBoard.get(b.id) ?? { boardId: b.id, boardName: b.name, mailboxes: [], defaultId: null };
      entry.mailboxes.push({ id: m.id, address: m.address });
      if (b.isDefault) entry.defaultId = m.id;
      byBoard.set(b.id, entry);
    }
  }
  return [...byBoard.values()].filter((e) => e.mailboxes.length >= 2);
}

/** The "Read replies with AI" switch's hint; without a team AI key it says where to set one. */
export function readWithAiHint(aiKey: boolean): { hint: string; keyMissing: string | null } {
  return { hint: "Each reply's text goes to Anthropic with your team's key, to label it.", keyMissing: aiKey ? null : "Add your team's Anthropic key in Settings → AI keys." };
}

/** What "Read it from Instantly" does with the answer: the tag to put in the field, or the reason there is none. */
export function warmupAnswer(out: { tag: string | null; reason: string | null }): { tag: string | null; message: string | null } {
  const tag = out.tag?.trim() ? out.tag.trim() : null;
  if (tag) return { tag, message: null };
  return { tag: null, message: out.reason ?? "Instantly has no warm-up tag for this mailbox." };
}
