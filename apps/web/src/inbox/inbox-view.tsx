"use client";

import { mergeInboxPages, type InboxCursors, type TeamRef, type TeamTag as Tagged } from "@tuesday/core/my-work-merge";
import { XIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { openItem, useBoardUrl } from "@/board/url-actions";
import { browserStorage } from "@/board/view/storage";
import { PersonAvatar } from "@/columns/people/avatars";
import { InboxArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { ItemSheet } from "@/components/item-sheet";
import { ShortcutsButton, type Shortcut } from "@/components/shell/shortcuts-button";
import { TeamFilter } from "@/components/team-filter";
import { TeamTag } from "@/components/team-tag";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lockedTeamsLine } from "@/lib/plan-text";
import type { Result } from "@/lib/result";
import { timeAgo } from "@/lib/time";
import type { Member } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SnoozeMenu } from "@/my-work/snooze-menu";
import { ALL_TEAMS, loadTeamFilter, saveTeamFilter, TEAM_FILTER_CHANGED } from "@/my-work/team-filter";
import { splitFailures } from "@/server/fan-out";
import { uiCallAll, uiCallAs } from "@/server/ui-call";
import { describeEntry, emptyInbox, entryTarget, entryTitle, INBOX_CHANGED, INBOX_PAGE, showsBoard, type InboxEntry, type SummaryMeta } from "./describe";
import { inboxKey, listOwnsKey } from "./keys";

type Entry = InboxEntry & Tagged;
type Page = { entries: Entry[]; cursors: InboxCursors; more: boolean };
type Part = { team: TeamRef; entries: InboxEntry[]; nextCursor: string | null };
const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const SHORTCUTS: Shortcut[] = [
  { keys: ["j", "k"], label: "Next or previous entry" },
  { keys: ["Enter"], label: "Open the item" },
  { keys: ["e"], label: "Mark read" },
  { keys: ["#"], label: "Clear the entry" },
];

const rowId = (entryId: string) => `inbox-entry-${entryId}`;

/**
 * How long ago, with the full date for screen readers and on hover. `now` is null until mount, so server and client
 * render the same first markup; both read the browser's clock and time zone.
 */
function Time({ iso, now }: { iso: string; now: number | null }) {
  if (now === null) return <time dateTime={iso} />;
  const full = when.format(new Date(iso));
  return <time dateTime={iso} title={full}><span aria-hidden>{timeAgo(iso, now)}</span><span className="sr-only">{full}</span></time>;
}

/** Keyed by filter, so switching tabs plays the picture again. */
function EmptyInbox({ filter, onShowAll }: { filter: "all" | "unread"; onShowAll(): void }) {
  const copy = emptyInbox(filter);
  return (
    <EmptyState key={filter} art={<InboxArt />} message={copy.message} hint={copy.hint}>
      {copy.action.to === "my-work" ? (
        <Button asChild variant="outline"><Link href="/my-work">{copy.action.label}</Link></Button>
      ) : (
        <Button variant="outline" onClick={onShowAll}>{copy.action.label}</Button>
      )}
    </EmptyState>
  );
}

const newestFirst = (a: Entry, b: Entry) => (a.cursor < b.cursor ? 1 : a.cursor > b.cursor ? -1 : 0);

/**
 * The Inbox's Notifications tab, under the page's tabs (inbox-tabs.tsx). Inactive (the Replies tab is open), it keeps
 * its state and draws nothing, not even its item panel.
 */
export function InboxView({ initial, teams, failed: initialFailed, locked: initialLocked = [], userId, activeTeamId, membersByTeam, active = true, onOpenReplies }: {
  initial: Page; teams: TeamRef[]; failed: TeamRef[];
  /** Teams whose plan has ended (Tuesday Cloud), left out with one quiet line. */
  locked?: TeamRef[];
  userId: string; activeTeamId: string; membersByTeam: Record<string, Member[]>; active?: boolean;
  /** Opens the Replies tab on a replies summary's board and time range. Without it, the page goes to that address. */
  onOpenReplies?: (meta: SummaryMeta) => void;
}) {
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [page, setPage] = useState<Page>(initial);
  const [failed, setFailed] = useState<TeamRef[]>(initialFailed);
  const [locked, setLocked] = useState<TeamRef[]>(initialLocked);
  // The entry j and k move between; Enter, e and # act on it.
  const [cursor, setCursor] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // "5m ago" reads the browser's clock, so only after mount (and again when the entries change).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), [page]);

  const teamKey = teams.map((t) => t.id).join(",");
  const many = teams.length > 1;
  const [teamFilter, setTeamFilter] = useState(ALL_TEAMS);
  // Read after mount, as My Work does, so the server render matches. Both pages share the one remembered filter, and
  // the Replies tab can change it while this tab waits.
  useEffect(() => {
    const read = () => setTeamFilter(loadTeamFilter(browserStorage(), userId, teamKey.split(",")));
    read();
    window.addEventListener(TEAM_FILTER_CHANGED, read);
    return () => window.removeEventListener(TEAM_FILTER_CHANGED, read);
  }, [userId, teamKey]);
  const changeTeamFilter = (value: string) => {
    setTeamFilter(value);
    saveTeamFilter(browserStorage(), userId, value);
    window.dispatchEvent(new Event(TEAM_FILTER_CHANGED));
  };
  const inFilter = (teamId: string) => teamFilter === ALL_TEAMS || teamFilter === teamId;
  const shownTeams = teams.filter((t) => inFilter(t.id));
  const shown = page.entries.filter((e) => inFilter(e.teamId));
  const canLoadMore = Object.entries(page.cursors).some(([teamId, c]) => c.more && inFilter(teamId));
  const readShown = shown.filter((e) => e.readAt);

  const load = useCallback(async (f = filter) => {
    const results = await uiCallAll("inbox.list", { filter: f });
    if (results.length === 0) toast.error("Your session ended. Sign in again.");
    else {
      const parts: Part[] = results.flatMap((r) => (r.result.ok ? [{ team: r.team, ...r.result.data }] : []));
      const split = splitFailures(results);
      setFailed(split.failed);
      setLocked(split.locked);
      setPage(mergeInboxPages(parts, INBOX_PAGE, {}));
    }
    window.dispatchEvent(new Event(INBOX_CHANGED));
  }, [filter]);

  async function act(calls: Promise<Result<unknown>>[]) {
    const failure = (await Promise.all(calls)).find((r) => !r.ok);
    if (failure && !failure.ok) toast.error(failure.message);
    await load();
  }
  /** Continues every team in the filter that has more, after its last entry shown; other teams keep their place. */
  async function more() {
    const next = Object.entries(page.cursors).filter(([teamId, c]) => c.more && inFilter(teamId));
    const results = await Promise.all(next.map(async ([teamId, c]) => ({
      team: teams.find((t) => t.id === teamId) ?? { id: teamId, name: "" },
      result: await uiCallAs(teamId, "inbox.list", { filter, cursor: c.after ?? undefined }),
    })));
    const failure = results.find((r) => !r.result.ok);
    if (failure && !failure.result.ok) toast.error(failure.result.message);
    const parts: Part[] = results.flatMap((r) => (r.result.ok ? [{ team: r.team, ...r.result.data }] : []));
    if (parts.length === 0) return;
    const merged = mergeInboxPages(parts, INBOX_PAGE, page.cursors);
    const cursors = { ...page.cursors, ...merged.cursors };
    // Sorted again: after a one-team Load more, another team's next entries can be newer than the ones just added.
    setPage({
      entries: [...page.entries, ...merged.entries].sort(newestFirst),
      cursors,
      more: Object.values(cursors).some((c) => c.more),
    });
  }
  /**
   * Opens the item in the panel over the Inbox (as the entry's team, without switching teams), or a replies summary's
   * replies, and marks the entry read. An entry with neither opens nothing.
   */
  function open(e: Entry) {
    setCursor(e.id);
    const target = entryTarget(e);
    if (target?.kind === "item") openItem(target.itemId, target.tab);
    else if (target?.kind === "replies") {
      if (onOpenReplies) onOpenReplies(target.meta);
      else window.location.assign(target.href);
    }
    if (e.readAt) return;
    const readAt = new Date().toISOString();
    setPage((p) => ({ ...p, entries: p.entries.map((x) => (x.id === e.id ? { ...x, readAt } : x)) }));
    void uiCallAs(e.teamId, "inbox.markRead", { ids: [e.id] }).then((res) => {
      if (!res.ok) toast.error(res.message);
      window.dispatchEvent(new Event(INBOX_CHANGED));
    });
  }
  /** Clears exactly the read entries the confirm counted, per team, at most 500 ids a call. */
  function clearRead() {
    const calls = teams.flatMap((t) => {
      const ids = readShown.filter((e) => e.teamId === t.id).map((e) => e.id);
      return Array.from({ length: Math.ceil(ids.length / 500) }, (_, i) => uiCallAs(t.id, "inbox.clear", { ids: ids.slice(i * 500, (i + 1) * 500) }));
    });
    void act(calls);
  }

  const itemFor = useCallback((itemId: string) => {
    const e = page.entries.find((x) => x.itemId === itemId);
    return e && e.boardId ? { boardId: e.boardId, teamId: e.teamId, teamName: e.teamName } : undefined;
  }, [page.entries]);
  const onChanged = useCallback(() => void load(), [load]);

  // Closing the panel puts focus back on the list, with the same entry under the cursor. After the panel's own focus
  // return, which runs on a timeout.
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
    if (cursor) document.getElementById(rowId(cursor))?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  function onListKey(ev: KeyboardEvent<HTMLDivElement>) {
    if (!listOwnsKey(ev)) return;
    const ids = shown.map((x) => x.id);
    const r = inboxKey(ev.key, ids, cursor);
    if (r.kind === "none") return;
    ev.preventDefault();
    if (r.kind === "move") {
      setCursor(r.cursor);
      // From an entry's button, j and k take focus back to the list, so Enter opens the entry under the cursor.
      if (ev.target !== ev.currentTarget) listRef.current?.focus({ preventScroll: true });
      return;
    }
    const e = shown.find((x) => x.id === r.id);
    if (!e) return;
    if (r.kind === "open") return open(e);
    // From an entry's own button, e and # hand focus to the list first: the entry may leave, and focus with it.
    const keepFocus = () => { if (ev.target !== ev.currentTarget) listRef.current?.focus({ preventScroll: true }); };
    if (r.kind === "read") {
      if (e.readAt) return;
      keepFocus();
      // Under Unread the entry leaves the list, so the cursor moves on as it does for #.
      if (filter === "unread") setCursor(ids[ids.indexOf(e.id) + 1] ?? ids[ids.indexOf(e.id) - 1] ?? null);
      return void act([uiCallAs(e.teamId, "inbox.markRead", { ids: [e.id] })]);
    }
    if (r.kind !== "clear") return;
    keepFocus();
    setCursor(r.next);
    void act([uiCallAs(e.teamId, "inbox.clear", { ids: [e.id] })]);
  }

  if (!active) return null;
  return (
    <>
      <div>
        {/* The views on one full-width line, the team filter and actions under it, as in Replies. */}
        <div className="mb-3 flex items-end">
          <Tabs value={filter} onValueChange={(v) => { setFilter(v as "all" | "unread"); void load(v as "all" | "unread"); }} className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
            <TabsList className="min-w-full border-b"><TabsTrigger value="all">All</TabsTrigger><TabsTrigger value="unread">Unread</TabsTrigger></TabsList>
          </Tabs>
          <div className="flex h-9 shrink-0 items-center border-b pl-2"><ShortcutsButton shortcuts={SHORTCUTS} /></div>
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <TeamFilter teams={teams} value={teamFilter} onChange={changeTeamFilter} className="w-44 max-w-full" />
          <Button variant="ghost" size="sm" className="first:-ml-2.5" onClick={() => void act(shownTeams.map((t) => uiCallAs(t.id, "inbox.markRead", { all: true })))}>Mark all read</Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="sm" disabled={readShown.length === 0}>Clear all read</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {readShown.length === 1 ? "Clear 1 read notification?" : `Clear ${readShown.length} read notifications?`}
                </AlertDialogTitle>
                <AlertDialogDescription>This can&apos;t be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={clearRead}>Clear</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        {failed.map((t) => (
          <p key={t.id} role="alert" className="mb-2 text-sm text-destructive">
            Couldn&apos;t load {t.name}. <Button variant="link" className="h-auto p-0" onClick={() => void load()}>Retry</Button>
          </p>
        ))}
        {locked.length > 0 ? <p className="mb-2 text-sm text-muted-foreground">{lockedTeamsLine(locked.map((t) => t.name))}</p> : null}
        {shown.length === 0 ? <EmptyInbox filter={filter} onShowAll={() => { setFilter("all"); void load("all"); }} /> : null}
        {/* The keys work while the list has focus: Tab to it, or click an entry. */}
        <div ref={listRef} role="group" aria-label="Inbox entries" tabIndex={shown.length ? 0 : -1} onKeyDown={onListKey}
          aria-activedescendant={cursor && shown.some((x) => x.id === cursor) ? rowId(cursor) : undefined}
          className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <ul>
            {shown.map((e) => {
              const actor = e.actorId === null ? null
                : membersByTeam[e.teamId]?.find((m) => m.userId === e.actorId) ?? { userId: e.actorId, name: e.actorName ?? "", email: "", role: "member" as const };
              return (
                <li key={e.id} id={rowId(e.id)} className={cn("group flex items-start gap-3 border-b px-2 py-3", cursor === e.id ? "bg-row-selected" : !e.readAt && "bg-muted/40")}>
                  <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", e.readAt ? "bg-transparent" : "bg-primary")} />
                  {actor ? <PersonAvatar member={actor} aria-hidden title={e.actorName ?? undefined} className="ring-0" /> : <span aria-hidden className="size-6 shrink-0" />}
                  <button type="button" className="min-w-0 flex-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    onClick={() => open(e)} onFocus={() => setCursor(e.id)}>
                    {e.readAt ? null : <span className="sr-only">Unread, </span>}
                    <div className="text-sm"><span className="font-medium">{describeEntry(e)}</span>{e.itemName ? <> on {e.itemName}</> : null}</div>
                    {e.summary && e.kind !== "assigned" ? <div className="line-clamp-2 text-xs text-muted-foreground">{e.summary}</div> : null}
                    <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                      {showsBoard(e) && e.boardName ? <><span className="min-w-0 truncate">{e.boardName}</span><span aria-hidden>·</span></> : null}
                      {teamFilter === ALL_TEAMS && many ? <><TeamTag name={e.teamName} /><span aria-hidden>·</span></> : null}
                      <Time iso={e.createdAt} now={now} />
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:opacity-100">
                    <SnoozeMenu label={`Snooze ${entryTitle(e)}`} onSnooze={(preset) => void act([uiCallAs(e.teamId, "inbox.snooze", { id: e.id, preset })])} />
                    <Button size="icon-sm" variant="ghost" aria-label={`Clear ${entryTitle(e)}`} onClick={() => void act([uiCallAs(e.teamId, "inbox.clear", { ids: [e.id] })])}><XIcon /></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        {canLoadMore ? <div className="py-4 text-center"><Button variant="outline" onClick={() => void more()}>Load more</Button></div> : null}
      </div>
      <ItemSheet itemFor={itemFor} activeTeamId={activeTeamId} membersByTeam={membersByTeam} me={userId} onChanged={onChanged}
        missing="That item isn't in your Inbox any more." />
    </>
  );
}
