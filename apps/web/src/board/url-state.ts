import { isMonth } from "./calendar/month";
import { isZoom, type Zoom } from "./timeline/axis";

// The open view, item and form live in the URL: ?view=kanban&item=<itemId>, ?view=form&form=<formId>, ?view=goals,
// ?view=calendar and ?view=timeline (shown only once the board has added that view; see shownView). Search, filters,
// sorting, grouping and hidden columns are the board view, encoded by view/codec.ts.
/** The board's views, in tab order. The board's default view (defaultView) has no ?view= value. */
export const BOARD_VIEWS = ["goals", "table", "kanban", "calendar", "timeline", "form"] as const;
export type BoardViewKind = (typeof BOARD_VIEWS)[number];

/** The views a board adds from Add view and keeps in `board.views` (core's BOARD_ADDED_VIEWS), in tab order. */
export const ADDED_VIEWS = ["goals", "calendar", "timeline"] as const satisfies readonly BoardViewKind[];
export type AddedView = (typeof ADDED_VIEWS)[number];
/** The Timeline view is built: its tab, Add view item and URL show (false hid them while it was being built). */
export const TIMELINE_READY = true;
/** What Add view can offer: the added views but Goals, then Form (which shows once the board has a form). */
export type AddableView = Exclude<AddedView, "goals"> | "form";

const isAddedView = (view: BoardViewKind): view is AddedView => (ADDED_VIEWS as readonly string[]).includes(view);
const isBuilt = (view: AddedView) => view !== "timeline" || TIMELINE_READY;

/** Whether the board shows this added view's tab: it was added and the view is built. */
export function hasAddedView(boardViews: readonly string[], view: AddedView): boolean {
  return isBuilt(view) && boardViews.includes(view);
}

/**
 * A goals board: a board with the Goals view. Its items are goals and show only as goal cards, so it has no Table or
 * Kanban tab (the first version showed goals as a table; the owner had that removed).
 */
export function isGoalsBoard(boardViews: readonly string[]): boolean {
  return hasAddedView(boardViews, "goals");
}

/** The view a board opens on when the URL names none: Goals on a goals board, else the table. */
export function defaultView(boardViews: readonly string[]): BoardViewKind {
  return isGoalsBoard(boardViews) ? "goals" : "table";
}

/**
 * The view to show for the URL's view: no view (or an unknown one) is the board's default, and so is an added view
 * the board doesn't have, and the table or Kanban of a goals board (an old link).
 */
export function shownView(view: BoardViewKind | null, boardViews: readonly string[]): BoardViewKind {
  if (view === null || (isAddedView(view) && !hasAddedView(boardViews, view))) return defaultView(boardViews);
  if ((view === "table" || view === "kanban") && isGoalsBoard(boardViews)) return "goals";
  return view;
}

/**
 * Add view's items, in tab order: the built views the board hasn't added, then Form when it has no form. Goals is never
 * offered: it would turn the board into a goals board, which has no table. A goals board comes from "New goals", and
 * has no Add view: its goals show as cards, not on a calendar or through a form.
 */
export function viewsToAdd(boardViews: readonly string[], hasForms: boolean): AddableView[] {
  if (isGoalsBoard(boardViews)) return [];
  const added = ADDED_VIEWS.filter((v): v is Exclude<AddedView, "goals"> => v !== "goals" && isBuilt(v) && !boardViews.includes(v));
  return hasForms ? added : [...added, "form"];
}

/** The board's views with one added or removed, deduped and in tab order (what boards.update stores). */
export function withAddedView(boardViews: readonly string[], view: AddedView): AddedView[] {
  return ADDED_VIEWS.filter((v) => v === view || boardViews.includes(v));
}
export function withoutAddedView(boardViews: readonly string[], view: AddedView): AddedView[] {
  return ADDED_VIEWS.filter((v) => v !== view && boardViews.includes(v));
}
/** The item panel tab a link opens on: ?item=<id>&tab=emails opens the Emails tab (an Inbox entry about an email). No value: Updates. */
export type ItemTab = "emails";
/** `thread` is the email conversation a reply in the Inbox opens there: ?item=<id>&tab=emails&thread=<threadKey>. */
/** `view` is null when the URL names no (known) view: the board's default then shows (shownView). */
export interface BoardUrlState { view: BoardViewKind | null; item: string | null; form: string | null; tab: ItemTab | null; thread: string | null }

const isBoardView = (value: string | null): value is BoardViewKind => (BOARD_VIEWS as readonly (string | null)[]).includes(value);

export function readBoardUrl(params: Pick<URLSearchParams, "get">): BoardUrlState {
  const view = params.get("view");
  return {
    view: isBoardView(view) ? view : null, item: params.get("item"), form: params.get("form"),
    tab: params.get("tab") === "emails" ? "emails" : null, thread: params.get("thread"),
  };
}

/** The ?view= value that opens a view on this board: null (no parameter) for its default view (defaultView). */
export function viewParam(view: BoardViewKind, boardViews: readonly string[]): string | null {
  return view === defaultView(boardViews) ? null : view;
}

/**
 * The Calendar's column and month: ?view=calendar&cal=<columnId>&month=2026-12. A month that isn't YYYY-MM reads as
 * none (the view then picks the stored or current month).
 */
export interface CalendarUrlState { cal: string | null; month: string | null }
export const CALENDAR_PARAMS = ["cal", "month"] as const;

export function readCalendarUrl(params: Pick<URLSearchParams, "get">): CalendarUrlState {
  const month = params.get("month");
  return { cal: params.get("cal") || null, month: isMonth(month) ? month : null };
}

/** The query string the Calendar remembers per board ("" when neither is set), read back by readCalendarUrl. */
export function calendarSearch(state: CalendarUrlState): string {
  const params = new URLSearchParams();
  if (state.cal) params.set("cal", state.cal);
  if (state.month) params.set("month", state.month);
  return params.toString();
}

/**
 * The Timeline's column, first shown day and zoom: ?view=timeline&cal=<columnId>&from=2026-11-30&zoom=week. `cal` is
 * shared with the Calendar. A `from` that isn't a real YYYY-MM-DD day or an unknown zoom reads as none.
 */
export interface TimelineUrlState { cal: string | null; from: string | null; zoom: Zoom | null }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function isDay(value: string | null): value is string {
  if (value === null || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function readTimelineUrl(params: Pick<URLSearchParams, "get">): TimelineUrlState {
  const from = params.get("from");
  const zoom = params.get("zoom");
  return { cal: params.get("cal") || null, from: isDay(from) ? from : null, zoom: isZoom(zoom) ? zoom : null };
}

/** The query string the Timeline remembers per board ("" when nothing is set), read back by readTimelineUrl. */
export function timelineSearch(state: TimelineUrlState): string {
  const params = new URLSearchParams();
  if (state.cal) params.set("cal", state.cal);
  if (state.from) params.set("from", state.from);
  if (state.zoom) params.set("zoom", state.zoom);
  return params.toString();
}

export function nextSearch(current: string, patch: Record<string, string | null>): string {
  const params = new URLSearchParams(current);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const search = params.toString();
  return search ? `?${search}` : "";
}
