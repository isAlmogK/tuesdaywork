"use client";

import type { TeamRef } from "@tuesday/core/my-work-merge";
import { CheckIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type Dispatch, type KeyboardEvent, type SetStateAction } from "react";
import { toast } from "sonner";
import { initials } from "@/columns/people/value";
import { openItem, setBoardUrl, useBoardUrl } from "@/board/url-actions";
import { InboxArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { ItemSheet } from "@/components/item-sheet";
import { ShortcutsButton, type Shortcut } from "@/components/shell/shortcuts-button";
import { TeamFilter } from "@/components/team-filter";
import { TeamTag } from "@/components/team-tag";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lockedTeamsLine } from "@/lib/plan-text";
import type { Member } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ALL_TEAMS } from "@/my-work/team-filter";
import { splitFailures } from "@/server/fan-out";
import { uiCallAll, uiCallAs } from "@/server/ui-call";
import { inboxKey, listOwnsKey } from "./keys";
import {
  boardOptions, dateRangeLabel, emptyReplies, filterTeam, leavesView, localDay, mergeReplies, needsYou, reasonLine, REPLY_VIEWS, repliesInput, replyKey, replyRowId,
  replySender, replyTime, shownLabel, type MailboxOption, type RepliesFilters, type RepliesPart, type RepliesViewKind, type TeamReply,
} from "./replies-format";
import { LabelChip } from "./reply-label";
import { ReplyPanel } from "./reply-panel";

const ALL = "all";
const full = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const SHORTCUTS: Shortcut[] = [
  { keys: ["j", "k"], label: "Next or previous reply" },
  { keys: ["Enter"], label: "Open the reply" },
  { keys: ["e"], label: "Mark done" },
];

/** view is a summary when the address carries a period (a replies summary's link), Needs you otherwise. `locked`: teams
 *  whose plan has ended (Tuesday Cloud), left out with one quiet line. */
export interface RepliesInitial { parts: RepliesPart[]; failed: TeamRef[]; locked?: TeamRef[]; filters: RepliesFilters; view: RepliesViewKind }
/** A summary's board and period, asked for from outside the tab (the Notifications list's replies summary). */
export interface RepliesRange { boardId: string; from: string; to: string; key: number }

/** The row's time, with the full date for screen readers and on hover. `now` is null until mount, as in the Notifications list. */
function Time({ iso, now }: { iso: string; now: number | null }) {
  if (now === null) return <time dateTime={iso} />;
  const long = full.format(new Date(iso));
  return <time dateTime={iso} title={long}><span aria-hidden>{replyTime(iso, now)}</span><span className="sr-only">{long}</span></time>;
}

/**
 * The Inbox's Replies tab: every email conversation of the teams' mailboxes, newest first. Needs you is what's waiting on
 * someone; All is everything. A replies summary opens its own view: what it counted, done or not, under one header line
 * with Close summary in place of the views and the filters. A row with an item opens the item on its emails; one without opens the reply panel. Like
 * the Notifications list it spans teams, and each row's actions go to its own team. Inactive, it keeps its state and
 * draws nothing.
 */
export function RepliesView({ initial, teams, mailboxes, userId, activeTeamId, membersByTeam, teamFilter, onTeamFilter, setCounts, active, range }: {
  initial: RepliesInitial; teams: TeamRef[]; mailboxes: MailboxOption[]; userId: string; activeTeamId: string;
  membersByTeam: Record<string, Member[]>; teamFilter: string; onTeamFilter(value: string): void;
  setCounts: Dispatch<SetStateAction<Record<string, number>>>; active: boolean;
  /** When it changes, the list shows that summary. */
  range?: RepliesRange | null;
}) {
  const [view, setView] = useState<RepliesViewKind>(initial.view);
  const [filters, setFilters] = useState<RepliesFilters>(initial.filters);
  const [parts, setParts] = useState<RepliesPart[]>(initial.parts);
  const [failed, setFailed] = useState<TeamRef[]>(initial.failed);
  const [locked, setLocked] = useState<TeamRef[]>(initial.locked ?? []);
  const [cursor, setCursor] = useState<string | null>(null);
  const [open, setOpen] = useState<TeamReply | null>(null);
  // Items Add as lead made, which the list shows only once the history pull moves the conversation onto them.
  const [added, setAdded] = useState<Record<string, { boardId: string; teamId: string; teamName: string }>>({});
  const listRef = useRef<HTMLDivElement>(null);
  // Only the newest load lands: switching views or filters quickly never shows an older answer.
  const loads = useRef(0);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), [parts]);

  const many = teams.length > 1;
  const summary = view === "summary";
  // A summary is one board's: the team filter doesn't hide it.
  const inFilter = (teamId: string) => summary || teamFilter === ALL_TEAMS || teamFilter === teamId;
  const shownMailboxes = mailboxes.filter((m) => inFilter(m.teamId));
  const allBoards = boardOptions(mailboxes);
  const chosenMailbox = mailboxes.find((m) => m.id === filters.mailboxId) ?? null;
  const boardChoices = boardOptions(chosenMailbox ? [chosenMailbox] : shownMailboxes);
  const shown = mergeReplies(parts.filter((p) => inFilter(p.team.id)));
  const canLoadMore = parts.some((p) => p.nextCursor !== null && inFilter(p.team.id));

  const load = useCallback(async (v: RepliesViewKind = view, f: RepliesFilters = filters) => {
    const n = ++loads.current;
    const teamId = filterTeam(f, mailboxes, boardOptions(mailboxes));
    const input = repliesInput(v, f);
    const team = teamId ? teams.find((t) => t.id === teamId) : undefined;
    const results = team ? [{ team, result: await uiCallAs(team.id, "replies.list", input) }] : await uiCallAll("replies.list", input);
    if (n !== loads.current) return;
    if (results.length === 0) return void toast.error("Your session ended. Sign in again.");
    const ok = results.flatMap((r) => (r.result.ok ? [{ team: r.team, data: r.result.data }] : []));
    const split = splitFailures(results);
    setFailed(split.failed);
    setLocked(split.locked);
    setParts(ok.map((r) => ({ team: r.team, replies: r.data.replies, nextCursor: r.data.nextCursor })));
    setCounts((c) => ({ ...c, ...Object.fromEntries(ok.map((r) => [r.team.id, r.data.needsYou])) }));
  }, [view, filters, mailboxes, teams, setCounts]);

  /** Continues every team in the filter that has more, after its last row; a row already loaded isn't added twice. */
  async function more() {
    const next = parts.filter((p) => p.nextCursor !== null && inFilter(p.team.id));
    const results = await Promise.all(next.map(async (p) => ({
      teamId: p.team.id, result: await uiCallAs(p.team.id, "replies.list", repliesInput(view, filters, p.nextCursor!)),
    })));
    const failure = results.find((r) => !r.result.ok);
    if (failure && !failure.result.ok) toast.error(failure.result.message);
    setParts((prev) => prev.map((p) => {
      const r = results.find((x) => x.teamId === p.team.id);
      if (!r?.result.ok) return p;
      const have = new Set(p.replies.map(replyKey));
      return { ...p, replies: [...p.replies, ...r.result.data.replies.filter((x) => !have.has(replyKey(x)))], nextCursor: r.result.data.nextCursor };
    }));
  }

  function changeView(v: RepliesViewKind) {
    setView(v);
    setCursor(null);
    void load(v, filters);
  }
  function changeFilters(f: RepliesFilters, v: RepliesViewKind = view) {
    setFilters(f);
    setView(v);
    setCursor(null);
    // The board and the time range are in the address, so a link (or a reload) opens the same list.
    setBoardUrl({ board: f.boardId, from: f.from, to: f.to });
    void load(v, f);
  }

  // A replies summary opened from the Notifications list: what it counted on its board in its period.
  const shownRange = useRef<number | null>(null);
  useEffect(() => {
    if (!range || shownRange.current === range.key) return;
    shownRange.current = range.key;
    changeFilters({ mailboxId: null, boardId: range.boardId, from: range.from, to: range.to }, "summary");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new range is asked for
  }, [range]);
  /** Back to Needs you, with the summary's board and period gone from the list and the address. The button goes with the header, so focus moves to the list. */
  function closeSummary() {
    changeFilters({ mailboxId: null, boardId: null, from: null, to: null }, "needs_you");
    window.setTimeout(() => listRef.current?.focus({ preventScroll: true }), 0);
  }
  function changeMailbox(value: string) {
    const box = mailboxes.find((m) => m.id === value) ?? null;
    const keepBoard = !box || box.boards.some((b) => b.id === filters.boardId);
    changeFilters({ ...filters, mailboxId: box?.id ?? null, boardId: keepBoard ? filters.boardId : null });
  }
  function changeTeam(value: string) {
    onTeamFilter(value);
    // A mailbox or board of another team would show nothing: they go.
    const keep = (teamId: string | undefined) => value === ALL_TEAMS || teamId === value;
    const mailboxId = filters.mailboxId && keep(chosenMailbox?.teamId) ? filters.mailboxId : null;
    const boardId = filters.boardId && keep(allBoards.find((b) => b.id === filters.boardId)?.teamId) ? filters.boardId : null;
    if (mailboxId !== filters.mailboxId || boardId !== filters.boardId) changeFilters({ ...filters, mailboxId, boardId });
  }

  async function markDone(r: TeamReply, done: boolean) {
    const res = await uiCallAs(r.teamId, "replies.markDone", { mailboxId: r.mailboxId, threadKey: r.threadKey, done });
    if (!res.ok) toast.error(res.message);
    await load();
  }

  /** A row with an item opens the item on its emails (as the row's team, without switching teams); one without, the reply panel. */
  function openRow(r: TeamReply) {
    setCursor(replyKey(r));
    if (r.itemId) openItem(r.itemId, "emails", r.threadKey);
    else setOpen(r);
  }
  const closePanel = useCallback(() => {
    setOpen(null);
    window.setTimeout(() => listRef.current?.focus({ preventScroll: true }), 0);
  }, []);
  const onChanged = useCallback(() => void load(), [load]);
  const openAdded = useCallback((itemId: string, boardId: string) => {
    if (!open) return;
    setAdded((a) => ({ ...a, [itemId]: { boardId, teamId: open.teamId, teamName: open.teamName } }));
    setOpen(null);
    openItem(itemId, "emails");
  }, [open]);

  const itemFor = useCallback((itemId: string) => {
    const r = parts.flatMap((p) => p.replies.map((x) => ({ ...x, teamId: p.team.id, teamName: p.team.name }))).find((x) => x.itemId === itemId);
    return r ? { boardId: r.boardId, teamId: r.teamId, teamName: r.teamName } : added[itemId];
  }, [parts, added]);

  // Closing the item panel puts focus back on the list, with the same row under the cursor (after the panel's own focus return).
  const { item: openId } = useBoardUrl();
  const wasOpen = useRef(false);
  useEffect(() => {
    if (openId) { wasOpen.current = true; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const t = window.setTimeout(() => listRef.current?.focus({ preventScroll: true }), 0);
    return () => window.clearTimeout(t);
  }, [openId]);

  useEffect(() => {
    const r = cursor ? shown.find((x) => replyKey(x) === cursor) : undefined;
    if (r) document.getElementById(replyRowId(r))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the cursor moves, not on every reload
  }, [cursor]);

  function onListKey(ev: KeyboardEvent<HTMLDivElement>) {
    if (!listOwnsKey(ev)) return;
    const keys = shown.map(replyKey);
    const res = inboxKey(ev.key, keys, cursor);
    if (res.kind === "none" || res.kind === "clear") return;
    ev.preventDefault();
    if (res.kind === "move") {
      setCursor(res.cursor);
      // From a row's button, j and k take focus back to the list, so Enter opens the row under the cursor.
      if (ev.target !== ev.currentTarget) listRef.current?.focus({ preventScroll: true });
      return;
    }
    const r = shown.find((x) => replyKey(x) === res.id);
    if (!r) return;
    if (res.kind === "open") return openRow(r);
    // e: mark done. Under Needs you and All the row leaves, so the cursor moves on, and focus goes to the list with it.
    if (!r.messageId || r.done) return;
    if (ev.target !== ev.currentTarget) listRef.current?.focus({ preventScroll: true });
    if (leavesView(view, true)) setCursor(keys[keys.indexOf(res.id) + 1] ?? keys[keys.indexOf(res.id) - 1] ?? null);
    void markDone(r, true);
  }

  if (!active) return null;
  const empty = emptyReplies(view);
  const today = now === null ? null : localDay(now);
  const rangeText = dateRangeLabel(filters.from, filters.to, (iso) => full.format(new Date(iso)));
  const summaryBoard = summary ? allBoards.find((b) => b.id === filters.boardId)?.name : undefined;
  return (
    <>
      {summary ? (
        // A summary's one header line, in place of the views and the filters.
        <div className="mb-4 flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b pb-2">
          <h2 className="text-sm font-medium">{summaryBoard ? `Replies summary: ${summaryBoard}` : "Replies summary"}</h2>
          {rangeText ? <span className="text-sm text-muted-foreground">{rangeText}</span> : null}
          <Button variant="outline" size="sm" className="ml-auto pointer-coarse:h-11" onClick={closeSummary}>Close summary</Button>
        </div>
      ) : (
      <>
      {/* The views on one full-width line, the filters under it. Narrow, the views scroll sideways, not the page. */}
      <div className="mb-3 flex items-end">
        <Tabs value={view} onValueChange={(v) => changeView(v as RepliesViewKind)} className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
          <TabsList className="min-w-full border-b">{REPLY_VIEWS.map((v) => <TabsTrigger key={v.value} value={v.value}>{v.label}</TabsTrigger>)}</TabsList>
        </Tabs>
        <div className="flex h-9 shrink-0 items-center border-b pl-2"><ShortcutsButton shortcuts={SHORTCUTS} /></div>
      </div>
      {many || shownMailboxes.length > 1 || filters.mailboxId || boardChoices.length > 1 || filters.boardId ? (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <TeamFilter teams={teams} value={teamFilter} onChange={changeTeam} className="w-44 max-w-full" />
          {shownMailboxes.length > 1 || filters.mailboxId ? (
            <Select value={filters.mailboxId ?? ALL} onValueChange={changeMailbox}>
              <SelectTrigger aria-label="Mailbox" className="w-52 max-w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All mailboxes</SelectItem>
                {shownMailboxes.map((m) => <SelectItem key={m.id} value={m.id}>{m.address}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : null}
          {boardChoices.length > 1 || filters.boardId ? (
            <Select value={filters.boardId ?? ALL} onValueChange={(v) => changeFilters({ ...filters, boardId: v === ALL ? null : v })}>
              <SelectTrigger aria-label="Board" className="w-44 max-w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All boards</SelectItem>
                {boardChoices.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      ) : null}
      {rangeText ? (
        <p className="mb-2 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {rangeText}
          <Button variant="link" className="h-auto p-0" onClick={() => changeFilters({ ...filters, from: null, to: null })}>Clear dates</Button>
        </p>
      ) : null}
      </>
      )}
      {failed.map((t) => (
        <p key={t.id} role="alert" className="mb-2 text-sm text-destructive">
          Couldn&apos;t load {t.name}. <Button variant="link" className="h-auto p-0" onClick={() => void load()}>Retry</Button>
        </p>
      ))}
      {locked.length > 0 ? <p className="mb-2 text-sm text-muted-foreground">{lockedTeamsLine(locked.map((t) => t.name))}</p> : null}
      {shown.length === 0 ? (
        <EmptyState key={view} art={<InboxArt />} message={empty.message} hint={empty.hint ?? undefined}>
          {empty.showAll ? <Button variant="outline" onClick={() => changeView("all")}>Show all</Button> : null}
        </EmptyState>
      ) : null}
      {/* The keys work while the list has focus: Tab to it, or click a row. */}
      <div ref={listRef} role="group" aria-label="Replies" tabIndex={shown.length ? 0 : -1} onKeyDown={onListKey}
        aria-activedescendant={cursor ? (() => { const r = shown.find((x) => replyKey(x) === cursor); return r ? replyRowId(r) : undefined; })() : undefined}
        className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <ul>
          {shown.map((r) => {
            const key = replyKey(r);
            const waiting = needsYou(r);
            const sender = replySender(r);
            const read = r.messageId ? shownLabel({ received: true, label: r.label }) : null;
            const why = reasonLine(r, today);
            return (
              <li key={key} id={replyRowId(r)} className={cn("group flex items-start gap-3 border-b px-2 py-3", cursor === key ? "bg-row-selected" : waiting && "bg-muted/40")}>
                <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", waiting ? "bg-primary" : "bg-transparent")} />
                <Avatar aria-hidden size="sm">
                  <AvatarFallback className="text-[10px] font-medium text-foreground">{initials(sender)}</AvatarFallback>
                </Avatar>
                <button type="button" className="min-w-0 flex-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  onClick={() => openRow(r)} onFocus={() => setCursor(key)}>
                  {waiting ? <span className="sr-only">Needs you, </span> : null}
                  <div className="flex items-baseline gap-2 text-sm">
                    <span className="min-w-0 truncate font-medium">{sender}</span>
                    {r.count > 1 ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground"><span className="sr-only">, </span>{r.count}<span className="sr-only"> emails</span></span> : null}
                    {r.itemName ? <span className="min-w-0 truncate text-muted-foreground"><span className="sr-only">, </span>{r.itemName}</span> : null}
                    <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground"><span className="sr-only">, </span><Time iso={r.lastAt} now={now} /></span>
                  </div>
                  {/* How the latest reply was read, then why: the two things to scan for. */}
                  <div className="flex min-w-0 items-center gap-1.5 text-sm">
                    {/* A summary lists done conversations too: they say so. */}
                    {summary && r.done ? (
                      <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground"><CheckIcon className="size-3.5" aria-hidden />Done<span className="sr-only">, </span></span>
                    ) : null}
                    {read ? <><LabelChip label={read} /><span className="sr-only">, </span></> : null}
                    <span className="truncate">{r.subject || "(no subject)"}</span>
                  </div>
                  {why ? <div className="line-clamp-2 text-xs">{why}</div> : null}
                  {r.snippet ? <div className={cn("text-xs text-muted-foreground", why ? "line-clamp-1" : "line-clamp-2")}>{r.snippet}</div> : null}
                  <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <span className="min-w-0 truncate">{r.mailboxAddress}</span>
                    <span aria-hidden>·</span>
                    <span className="min-w-0 truncate">{r.boardName}</span>
                    {teamFilter === ALL_TEAMS && many ? <><span aria-hidden>·</span><TeamTag name={r.teamName} /></> : null}
                  </div>
                </button>
                {r.messageId ? (
                  <div className="flex shrink-0 items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                    <Button variant="ghost" className="pointer-coarse:h-11" aria-label={`${r.done ? "Mark not done" : "Mark done"}: ${sender}, ${r.subject}`}
                      onClick={() => {
                        if (leavesView(view, !r.done) && cursor === key) {
                          const keys = shown.map(replyKey);
                          setCursor(keys[keys.indexOf(key) + 1] ?? keys[keys.indexOf(key) - 1] ?? null);
                        }
                        void markDone(r, !r.done);
                      }}>
                      {r.done ? "Mark not done" : "Mark done"}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
      {canLoadMore ? <div className="py-4 text-center"><Button variant="outline" onClick={() => void more()}>Load more</Button></div> : null}
      {open ? (
        <ReplyPanel key={replyKey(open)} reply={open} members={membersByTeam[open.teamId] ?? []} onClose={closePanel} onChanged={onChanged} onOpenItem={openAdded} />
      ) : null}
      <ItemSheet itemFor={itemFor} activeTeamId={activeTeamId} membersByTeam={membersByTeam} me={userId} onChanged={onChanged}
        missing="That item isn't in your Inbox any more." />
    </>
  );
}
