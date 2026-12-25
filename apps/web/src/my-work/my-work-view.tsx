"use client";

import type { TeamRef } from "@tuesday/core/my-work-merge";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { movedMessage, moveTitle, otherBoards } from "@/board/move-to-board";
import { SELECT_CLASS } from "@/board/toolbar/toolbar-button";
import { closeItem, openItem, setBoardUrl } from "@/board/url-actions";
import { browserStorage } from "@/board/view/storage";
import type { CellContext } from "@/columns/types";
import { ClearArt, MyWorkArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { ItemSheet } from "@/components/item-sheet";
import { MoveToBoardDialog } from "@/components/move-to-board-dialog";
import { ShortcutsButton, type Shortcut } from "@/components/shell/shortcuts-button";
import { TeamFilter } from "@/components/team-filter";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Column, Member } from "@/lib/types";
import { lockedTeamsLine } from "@/lib/plan-text";
import { undoToast } from "@/lib/undo";
import { uiCall, uiCallAs } from "@/server/ui-call";
import { sectionDefaults } from "./add-row";
import { AddTaskRow } from "./add-task-row";
import type { BoardOption, MyWorkBoard } from "./board-picker";
import { AddSubitemRow } from "./add-subitem-row";
import { BoardsTab } from "./boards-tab";
import { FirstRun } from "./first-run";
import { useBoardColumns } from "./board-columns";
import { eventsBySection, loadShowEvents, saveShowEvents, withoutDone, type CalendarEvents, type EventBucket, type MyWorkEvent } from "./calendar-events";
import { isCollapsed, loadCollapsed, saveCollapsed, toggleCollapsed } from "./collapsed";
import { CalendarNotice } from "./event-row";
import { boardSections, cursorAfterDone, hiddenBoards, HOLD_KEY, mineSections, rowOrder, sectionColor, upcomingGroups, type ItemGroup } from "./grouping";
import { dueTodayCount, showShutdown } from "./header";
import { keyCommand, moveCursor } from "./keyboard";
import { MyWorkRow } from "./my-work-row";
import { MyWorkColumns, MyWorkSection } from "./my-work-section";
import { PlanDialog } from "./plan-dialog";
import { NewTaskDialog, type NewTaskInitial } from "./new-task-dialog";
import { SnoozeMenu } from "./snooze-menu";
import { ShutdownDialog } from "./shutdown-dialog";
import { StandupBanner } from "./standup-banner";
import { StandupTab } from "./standup-tab";
import { ALL_TEAMS, filterWork, loadTeamFilter, saveTeamFilter, TEAM_FILTER_CHANGED } from "./team-filter";
import { TimeZoneSync } from "./time-zone-sync";
import type { GroupBy, MyWork, MyWorkItem } from "./types";
import { useMyWork } from "./use-my-work";
import { useStandupDays } from "./use-standup";
import { ViewMenu } from "./view-menu";

// keyboard.ts handles these.
const SHORTCUTS: Shortcut[] = [
  { keys: ["j"], label: "Next item" },
  { keys: ["k"], label: "Previous item" },
  { keys: ["Enter"], label: "Open the item" },
  { keys: ["d"], label: "Mark done" },
  { keys: ["s"], label: "Snooze" },
  { keys: ["n"], label: "New task" },
];

const GROUP_BY: { value: GroupBy; label: string }[] = [
  { value: "date", label: "Date" }, { value: "priority", label: "Priority" }, { value: "status", label: "Status" },
];

const cellContext = (members: Member[]): CellContext => ({
  members, subitemsOf: () => [], subitemColumns: [], itemColumns: [], isDone: () => false, updateColumnSettings: async () => false,
  // My Work rows show only status, date and priority cells; the item sheet has its own board context.
  files: {}, uploadFiles: async () => {}, removeFile: async () => {},
  docs: {}, rememberDoc: () => {}, createDoc: async () => null,
  goals: new Map(), saveValue: async () => null,
});
const NO_MEMBERS = cellContext([]);

/** The tabs a link can open (?tab=…); anything else is the My Work tab, whose address is plain /my-work. */
const LINKED_TABS = new Set(["upcoming", "boards", "standup"]);
const tabFrom = (value: string | null) => (value && LINKED_TABS.has(value) ? value : "mine");
/** What a link can start (?do=…): the command palette's New task, Plan my day and Shut down. */
type LinkedDialog = "plan" | "shutdown";

const EVENT_BUCKETS = new Set<string>(["today", "this_week", "next_week"]);
/** The Calendar group under Group by Team, after the teams. */
const CALENDAR_KEY = "team:calendar";

/** The person's Google Calendar events, loaded after the items. */
type CalendarState = { status: "idle" | "loading" | "ok" | "error"; data?: CalendarEvents };

/** Loads calendar.events on mount, again after AI refreshes My Work, and on demand. Items never wait for it. */
function useCalendarEvents(refreshing: boolean) {
  const [cal, setCal] = useState<CalendarState>({ status: "idle" });
  const load = useCallback(async () => {
    setCal((c) => ({ ...c, status: "loading" }));
    const res = await uiCall("calendar.events", {});
    // A failed load keeps knowing the person is connected (so the switch stays) but drops the stale events.
    setCal((c) => (res.ok ? { status: "ok", data: res.data } : { status: "error", data: c.data && { ...c.data, events: [] } }));
  }, []);
  useEffect(() => void load(), [load]);
  const wasRefreshing = useRef(refreshing);
  useEffect(() => {
    if (wasRefreshing.current && !refreshing) void load();
    wasRefreshing.current = refreshing;
  }, [refreshing, load]);
  return { cal, reloadEvents: load };
}

export function MyWorkView({ initial, failed, locked = [], membersByTeam, activeTeamId, unsetZones, boards, allBoards, defaultBoardId, standupDays, firstRun = false, canImport = false }: {
  initial: MyWork; failed: TeamRef[]; membersByTeam: Record<string, Member[]>; activeTeamId: string;
  /** Teams whose plan has ended (Tuesday Cloud), left out with one quiet line. */
  locked?: TeamRef[];
  /** Teams with no saved time zone. */
  unsetZones: string[];
  /** New task's boards (hidden ones left out), and every board for the Boards tab. */
  boards: BoardOption[]; allBoards: MyWorkBoard[]; defaultBoardId: string | null;
  /** Your standup days, read with the page so the banner shows on first paint. */
  standupDays: number[];
  /** The active team has no workspace yet: with nothing in My Work, its empty state is the first-run screen. */
  firstRun?: boolean;
  /** An admin, who can use Settings → Import (the first-run screen's Import row). */
  canImport?: boolean;
}) {
  const api = useMyWork(initial, failed, locked);
  const { reload } = api;
  const onReload = useCallback(() => void reload(), [reload]);
  const { work } = api;
  const itemFor = useCallback((itemId: string) => {
    const i = api.byId.get(itemId);
    return i && { boardId: i.boardId, teamId: i.teamId, teamName: i.teamName };
  }, [api.byId]);
  // On a phone a row is one line, so Snooze is in the item's panel; the item then leaves the list, and the panel closes.
  const panelActions = (itemId: string) => (api.byId.has(itemId)
    ? <SnoozeMenu onSnooze={(p) => void api.snooze(itemId, p).then(closeItem)} /> : null);
  const searchParams = useSearchParams();
  const [tab, setTab] = useState(() => tabFrom(searchParams.get("tab")));
  const [groupBy, setGroupBy] = useState<GroupBy>("date");
  const [cursor, setCursor] = useState<string | null>(null);
  // The tab lives in the address, so a reload or a shared link opens it; other params (an open item) stay.
  const changeTab = useCallback((value: string) => {
    setTab(value);
    setCursor(null);
    setBoardUrl({ tab: value === "mine" ? null : value });
  }, []);
  const [snoozeFor, setSnoozeFor] = useState<string | null>(null);
  // The row (section/item key) whose add-subitem box is open, so the same item in two sections opens once.
  const [subitemFor, setSubitemFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newTaskInitial, setNewTaskInitial] = useState<NewTaskInitial | null>(null);
  // Plan my day or Shut down opened from a link, shown in the header instead of the usual one until it closes.
  const [linked, setLinked] = useState<LinkedDialog | null>(null);
  const clearLinked = useCallback(() => setLinked(null), []);

  const columnsOf = useMemo(() => new Map(work.boards.map((b) => [b.id, b.columns as Column[]])), [work.boards]);
  // The add rows' Status and Priority chips: My Work's boards, else boards.get once per board.
  const boardColumns = useBoardColumns(work.boards as { id: string; columns: Column[] }[]);
  // A row's people picker lists its own team's members.
  const ctxByTeam = useMemo(() => new Map(Object.entries(membersByTeam).map(([teamId, members]) => [teamId, cellContext(members)])), [membersByTeam]);
  const cellContextFor = useCallback((teamId: string) => ctxByTeam.get(teamId) ?? NO_MEMBERS, [ctxByTeam]);

  const userId = work.userId;
  const teamKey = work.teams.map((t) => t.id).join(",");
  const many = work.teams.length > 1;
  const [teamFilter, setTeamFilter] = useState(ALL_TEAMS);
  // Read after mount, like the collapsed sections, so the server render matches.
  useEffect(() => setTeamFilter(loadTeamFilter(browserStorage(), userId, teamKey.split(","))), [userId, teamKey]);
  // ?do=new|plan|shutdown, on load or added while the page is open: start it once, then drop it from the address
  // (no navigation, no scroll; tab and item stay). Any other value is left alone.
  const doParam = searchParams.get("do");
  useEffect(() => {
    if (doParam === "new") setAdding(true);
    else if (doParam === "plan" || doParam === "shutdown") setLinked(doParam);
    else return;
    setBoardUrl({ do: null });
  }, [doParam]);
  const changeTeamFilter = (value: string) => {
    setTeamFilter(value);
    saveTeamFilter(browserStorage(), userId, value);
    window.dispatchEvent(new Event(TEAM_FILTER_CHANGED));
  };
  const shown = filterWork(work, teamFilter);
  // New task's boards in the team filter (all of them under All teams).
  const filteredBoards = teamFilter === ALL_TEAMS ? boards : boards.filter((b) => b.teamId === teamFilter);
  const openNewTask = useCallback((initial: NewTaskInitial) => {
    setNewTaskInitial(initial);
    setAdding(true);
  }, []);
  /** The add row under a section, or nothing when the section has none (spec section 2). */
  const addRow = (sectionKey: string, sectionLabel: string) => {
    const defaults = sectionDefaults(sectionKey, work.today);
    if (!defaults) return undefined;
    const list = defaults.teamId ? boards.filter((b) => b.teamId === defaults.teamId) : defaults.boardId ? boards : filteredBoards;
    return <AddTaskRow sectionKey={sectionKey} sectionLabel={sectionLabel} defaults={defaults} boards={list}
      defaultBoardId={defaultBoardId} today={work.today} columns={boardColumns} onAdded={onReload} onMore={openNewTask} />;
  };
  const groupByOptions = many ? [...GROUP_BY, { value: "team" as const, label: "Team" }] : GROUP_BY;

  const { cal, reloadEvents } = useCalendarEvents(api.refreshing);
  const standup = useStandupDays(standupDays);
  // The standup follows the team filter; "Team / Board" lines only under All teams with 2+ teams.
  const standupTeam = teamFilter === ALL_TEAMS ? undefined : teamFilter;
  const standupMany = teamFilter === ALL_TEAMS && many;
  const onRetryEvents = useCallback(() => void reloadEvents(), [reloadEvents]);
  const onZoneSaved = useCallback(() => { onReload(); onRetryEvents(); }, [onReload, onRetryEvents]);
  const [showEvents, setShowEvents] = useState(() => loadShowEvents(browserStorage(), userId));
  const changeShowEvents = (on: boolean) => {
    setShowEvents(on);
    saveShowEvents(browserStorage(), userId, on);
  };
  // Not connected: nothing about the calendar shows. A failed load shows its row even before we know.
  const connected = cal.data?.connected === true;
  const eventsOn = showEvents && (connected || cal.status === "error");
  // Events marked done here leave at once; calendar.events leaves them out from the next load on.
  const [doneEvents, setDoneEvents] = useState<ReadonlySet<string>>(() => new Set());
  const allEvents = useMemo(() => (eventsOn ? withoutDone(cal.data?.events ?? [], doneEvents) : []), [eventsOn, cal.data, doneEvents]);
  const onEventDone = useCallback(async (event: MyWorkEvent) => {
    const show = (shown: boolean) => setDoneEvents((s) => {
      const next = new Set(s);
      if (shown) next.delete(event.id);
      else next.add(event.id);
      return next;
    });
    const save = (done: boolean) => uiCall("calendar.setEventDone", { eventId: event.id, day: event.day, done });
    show(false);
    const res = await save(true);
    if (!res.ok) { show(true); return void toast.error(res.message); }
    // Undo puts it back in My Work; false tells undoToast and ⌘Z the undo failed.
    undoToast("Marked done", async () => {
      const back = await save(false);
      if (!back.ok) { toast.error(back.message); return false; }
      show(true);
      void reloadEvents();
      return true;
    }, "success", `marked ${event.title} done`);
  }, [reloadEvents]);
  const bySection = useMemo(() => eventsBySection(allEvents), [allEvents]);
  const notice = !eventsOn ? null
    : cal.status === "error" ? <CalendarNotice kind="error" onRetry={onRetryEvents} />
    : cal.data?.needsReconnect ? <CalendarNotice kind="reconnect" canWrite={cal.data.canWrite} onRetry={onRetryEvents} />
    : null;
  // By date, This week and Next week show when they hold only events.
  const keep = useMemo(() => new Set(groupBy === "date" ? Object.keys(bySection) : []), [groupBy, bySection]);
  const eventsFor = (sectionKey: string) => {
    const bucket = groupBy === "date" && sectionKey.startsWith("date:") ? sectionKey.slice("date:".length) : "";
    return EVENT_BUCKETS.has(bucket) ? bySection[bucket as EventBucket] : undefined;
  };

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  // Read after mount: the server render has no localStorage, so starting expanded keeps hydration identical.
  useEffect(() => setCollapsed(loadCollapsed(browserStorage(), userId)), [userId]);
  // Saved keys flip a section from its default (On hold starts collapsed).
  const toggle = (key: string) => {
    const next = toggleCollapsed(collapsed, key);
    setCollapsed(next);
    saveCollapsed(browserStorage(), userId, next);
  };

  const focus: ItemGroup = { key: "focus", label: "Focus", items: shown.focus.map((f) => api.byId.get(f.itemId)!).filter(Boolean) };
  // An item in Focus isn't listed again below it.
  const focusIds = new Set(focus.items.map((i) => i.id));
  const sections = mineSections(shown, groupBy, focusIds, keep);
  // Overdue sits above Focus and, like Focus, doesn't collapse.
  const above = sections.filter((g) => g.aboveFocus);
  const below = sections.filter((g) => !g.aboveFocus);
  const calendarGroup = groupBy === "team" && (allEvents.length > 0 || notice !== null);
  // Events show by date and by team only; with no items, they alone keep the sections on screen.
  const eventsShown = (groupBy === "date" || groupBy === "team") && allEvents.length > 0;
  const closed = new Set([...below.map((g) => g.key), ...(calendarGroup ? [CALENDAR_KEY] : [])].filter((k) => isCollapsed(collapsed, k)));
  // Upcoming lists only the days that have items.
  const upcoming = upcomingGroups(shown).filter((g) => g.items.length > 0).map((g) => ({ ...g, key: `upcoming:${g.key}` }));
  // The Boards tab: hiding or showing a board moves it at once; the page's refresh brings the saved list back.
  const [hiddenOverride, setHiddenOverride] = useState<Record<string, boolean>>({});
  useEffect(() => setHiddenOverride({}), [allBoards]);
  const boardsNow = useMemo(() => allBoards.map((b) => ({ ...b, hidden: hiddenOverride[b.id] ?? b.hidden })), [allBoards, hiddenOverride]);
  const boardTab = boardSections(shown, boardsNow).filter((s) => !boardsNow.find((b) => b.id === s.board.id)?.hidden);
  const hiddenList = hiddenBoards(boardsNow, teamFilter);
  const boardClosed = new Set(boardTab.map((s) => s.key).filter((k) => isCollapsed(collapsed, k)));
  // A row marked done is on its way out: j and k skip it.
  const rows = (tab === "mine" ? rowOrder([...above, focus, ...below], closed)
    : tab === "upcoming" ? rowOrder(upcoming, new Set()) : tab === "boards" ? rowOrder(boardTab, boardClosed) : [])
    .filter((r) => !api.leaving.has(r.itemId));
  const order = rows.map((r) => r.key);
  // A plain link opens in the active team, so the empty state offers only its boards.
  const openBoard = boards.find((b) => b.teamId === activeTeamId);
  // Nothing left due today (Focus included) and something finished: Today says so, with a small picture. A row just
  // marked done counts as gone from the moment it leaves, before the reload.
  const openToday = (shown.buckets.find((b) => b.key === "today")?.itemIds ?? []).filter((id) => api.byId.has(id)).length;
  const todayClear = openToday === 0 && api.doneToday > 0
    ? <div className="flex items-center gap-3 px-4 py-3"><ClearArt /><p className="text-sm">Today is clear.</p></div>
    : undefined;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const cmd = keyCommand(e);
      if (!cmd) return;
      if (cmd === "new") { setAdding(true); e.preventDefault(); return; }
      if (cmd === "next" || cmd === "prev") { setCursor((c) => moveCursor(order, c, cmd === "next" ? 1 : -1)); e.preventDefault(); return; }
      const itemId = rows.find((r) => r.key === cursor)?.itemId;
      const item = itemId ? api.byId.get(itemId) : undefined;
      if (!item || !cursor) return;
      e.preventDefault();
      if (cmd === "done") {
        // Keep the highlight in place: the next item, or the previous one when this was the last.
        setCursor(cursorAfterDone(rows, cursor));
        void api.markDone(item.id);
      }
      if (cmd === "snooze") setSnoozeFor(cursor);
      if (cmd === "open") openItem(item.id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, rows, cursor, api]);

  // Move to another board: the row asked for (kept while the dialog closes) and its team's other boards.
  const router = useRouter();
  const [moving, setMoving] = useState<{ item: MyWorkItem; open: boolean } | null>(null);
  const moveItem = moving?.item;
  const moveBoards = useMemo(() => (moveItem ? otherBoards(allBoards, moveItem.teamId, moveItem.boardId) : []), [allBoards, moveItem]);
  const moveToBoard = async (board: BoardOption, groupId: string | undefined) => {
    if (!moveItem) return;
    const res = await uiCallAs(moveItem.teamId, "items.moveToBoard", { itemId: moveItem.id, boardId: board.id, ...(groupId ? { groupId } : {}) });
    if (!res.ok) return void toast.error(res.message);
    setMoving({ item: moveItem, open: false });
    // Open goes to the board in the active team; another team's board opens from its row, which switches teams.
    toast.success(movedMessage(1, board.name), board.teamId === activeTeamId
      ? { action: { label: "Open", onClick: () => router.push(`/boards/${board.id}?item=${moveItem.id}`) } } : undefined);
    await reload();
  };

  const row = (section: string, i: MyWorkItem, showBoard = true) => {
    const key = `${section}/${i.id}`;
    return (
      <Fragment key={key}>
        <MyWorkRow item={i} columns={columnsOf.get(i.boardId) ?? []} ctx={ctxByTeam.get(i.teamId) ?? NO_MEMBERS} api={api}
          active={cursor === key} activeTeamId={activeTeamId} showBoard={showBoard}
          teamName={teamFilter === ALL_TEAMS && many ? i.teamName : undefined}
          snoozeOpen={snoozeFor === key} onSnoozeOpenChange={(open) => setSnoozeFor(open ? key : null)}
          onAddSubitem={() => setSubitemFor(key)} onMoveBoard={() => setMoving({ item: i, open: true })} onActivate={() => setCursor(key)} />
        {subitemFor === key ? (
          <AddSubitemRow parent={i} showBoard={showBoard} onAdd={(name) => void api.addSubitem(i.id, name)} onClose={() => setSubitemFor(null)} />
        ) : null}
      </Fragment>
    );
  };

  const calendarSection = (
    <MyWorkSection label="Calendar" items={[]} renderItem={() => null} events={allEvents} onEventDone={onEventDone} notices={notice}
      countLabel={`${allEvents.length} ${allEvents.length === 1 ? "event" : "events"}`}
      collapsed={closed.has(CALENDAR_KEY)} onToggle={() => toggle(CALENDAR_KEY)} />
  );

  return (
    <div className="relative h-full overflow-y-auto">
      {/* A new time zone moves events between days, too. */}
      <TimeZoneSync teamIds={unsetZones} onSaved={onZoneSaved} />
      <ItemSheet itemFor={itemFor} activeTeamId={activeTeamId} membersByTeam={membersByTeam} me={work.userId} onChanged={onReload} actions={panelActions} />
      <MoveToBoardDialog open={moving?.open === true} onOpenChange={(open) => setMoving((m) => m && { ...m, open })}
        title={moveItem ? moveTitle([moveItem.name]) : ""} boards={moveBoards} onMove={moveToBoard} />
      {/* The @container lets rows switch between table and two-line layouts by the width they really have. */}
      <div className="@container mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* One line: the title, N due today, Plan my day (or Shut down) and New task. No stat tiles; the view
            controls sit on the tabs line. Below md it stacks: the title and count, then the buttons with New task
            taking the rest of the line. */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 md:gap-y-2">
          <h1 className="text-xl font-semibold">My Work</h1>
          <span className="text-sm tabular-nums text-muted-foreground">{dueTodayCount(shown)} due today</span>
          <div className="flex w-full items-center gap-2 md:ml-auto md:w-auto">
            {(linked ?? (showShutdown(shown) ? "shutdown" : "plan")) === "shutdown"
              ? <ShutdownDialog api={api} teamFilter={teamFilter} autoOpen={linked === "shutdown"} onClosed={clearLinked} />
              : <PlanDialog api={api} teamFilter={teamFilter} autoOpen={linked === "plan"} onClosed={clearLinked} />}
            <Button className="flex-1 md:flex-none" onClick={() => setAdding(true)}><PlusIcon aria-hidden />New task</Button>
          </div>
          <NewTaskDialog open={adding} onOpenChange={(open) => { setAdding(open); if (!open) setNewTaskInitial(null); }}
            boards={boards} defaultBoardId={defaultBoardId} initial={newTaskInitial} userId={work.userId} cellContextFor={cellContextFor} onAdded={onReload} />
        </header>
        {shown.briefs.length ? (
          <div className="mt-3 space-y-1 text-sm text-muted-foreground">
            {shown.briefs.map((b) => (
              <p key={b.teamId} className="whitespace-pre-line">{shown.briefs.length > 1 ? `${b.teamName}: ` : ""}{b.brief}</p>
            ))}
          </div>
        ) : null}
        {api.refreshing ? <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">Planning your day…</p> : null}
        {api.failed.map((t) => (
          <p key={t.id} role="alert" className="mt-2 text-sm text-destructive">
            Couldn&apos;t load {t.name}. <Button variant="link" className="h-auto p-0" onClick={onReload}>Retry</Button>
          </p>
        ))}
        {api.locked.length > 0 ? <p className="mt-2 text-sm text-muted-foreground">{lockedTeamsLine(api.locked.map((t) => t.name))}</p> : null}
        <Tabs value={tab} onValueChange={changeTab} className="mt-4"
          style={teamFilter === ALL_TEAMS && many ? ({ "--my-work-board": "15rem" } as CSSProperties) : undefined}>
          {/* The tabs, then the view controls on the right: the team filter, View (My Work tab only) and shortcuts.
              Below md the tabs keep their own line (and its border) and the controls sit under it, right-aligned. */}
          <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:gap-x-1 md:gap-y-0 md:border-b">
            <TabsList variant="line" className="w-full border-b md:mr-auto md:w-fit md:border-b-0">
              <TabsTrigger value="mine">My Work</TabsTrigger>
              <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
              <TabsTrigger value="boards">Boards</TabsTrigger>
              <TabsTrigger value="standup">Standup</TabsTrigger>
            </TabsList>
            {/* Empty (one team, another tab): no row at all on a phone. */}
            <div className="flex items-center justify-end gap-1 empty:hidden md:ml-auto">
              <TeamFilter teams={work.teams} value={teamFilter} onChange={changeTeamFilter} className={SELECT_CLASS} />
              {tab === "mine" ? (
                <ViewMenu groupBy={groupBy} options={groupByOptions} onGroupBy={setGroupBy}
                  showEvents={connected ? showEvents : null} onShowEvents={changeShowEvents} />
              ) : null}
            </div>
            {/* Keyboard shortcuts mean nothing on a touch screen or a phone. */}
            <div className="hidden md:flex pointer-coarse:hidden">
              <ShortcutsButton shortcuts={SHORTCUTS} />
            </div>
          </div>
          <TabsContent value="mine">
            {standup.days ? <StandupBanner days={standup.days} today={work.today} manyTeams={standupMany} teamId={standupTeam} onOpen={() => changeTab("standup")} /> : null}
            {/* Nothing in any team (not just the filtered one): a person whose other team has work sees it instead. */}
            {firstRun && work.items.length === 0 ? <FirstRun canImport={canImport} /> : shown.items.length === 0 && !eventsShown ? (
              <>
                <EmptyState art={<MyWorkArt />} message="Nothing due." hint="Items assigned to you on any board show up here.">
                  {openBoard ? (
                    <Button asChild variant="outline">
                      <Link href={`/boards/${openBoard.id}`}>Open a board</Link>
                    </Button>
                  ) : null}
                </EmptyState>
                {addRow("date:today", "Today")}
              </>
            ) : (
              <>
                <MyWorkColumns />
                {above.map((g) => (
                  <MyWorkSection key={g.key} label={g.label} items={g.items} renderItem={(i) => row(g.key, i)} color={sectionColor(g.key)} />
                ))}
                <MyWorkSection label="Focus" items={focus.items} renderItem={(i) => row(focus.key, i)} empty="Nothing needs you today."
                  footer={addRow("focus", "Focus")} />
                {below.map((g) => (
                  <Fragment key={g.key}>
                    {/* The Calendar group sits after the teams, before On hold. */}
                    {calendarGroup && g.key === HOLD_KEY ? calendarSection : null}
                    <MyWorkSection label={g.label} items={g.items} renderItem={(i) => row(g.key, i)} color={sectionColor(g.key)} empty={(g.key === "date:today" && todayClear) || g.empty}
                      events={eventsFor(g.key)} onEventDone={onEventDone} notices={g.key === "date:today" ? notice : undefined}
                      collapsed={closed.has(g.key)} onToggle={() => toggle(g.key)} footer={addRow(g.key, g.label)} />
                  </Fragment>
                ))}
                {calendarGroup && !below.some((g) => g.key === HOLD_KEY) ? calendarSection : null}
              </>
            )}
          </TabsContent>
          <TabsContent value="upcoming">
            {upcoming.length === 0 ? <EmptyState message="Nothing is due in the next two weeks." /> : <MyWorkColumns />}
            {upcoming.map((g) => (
              <MyWorkSection key={g.key} label={g.label} items={g.items} renderItem={(i) => row(g.key, i)} />
            ))}
          </TabsContent>
          <TabsContent value="boards">
            <BoardsTab sections={boardTab} hidden={hiddenList} activeTeamId={activeTeamId}
              renderItem={(key, i) => row(key, i, false)}
              isClosed={(k) => isCollapsed(collapsed, k)} onToggle={toggle}
              onHidden={(boardId, hidden) => setHiddenOverride((o) => ({ ...o, [boardId]: hidden }))}
              onDatesChanged={onReload} footerFor={(key, label) => addRow(key, label)} />
          </TabsContent>
          <TabsContent value="standup">
            <StandupTab days={standup.days} onDaysChange={standup.save} today={work.today} manyTeams={standupMany} teamId={standupTeam} activeTeamId={activeTeamId} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
