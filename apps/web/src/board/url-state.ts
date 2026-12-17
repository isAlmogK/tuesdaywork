import { isMonth } from "./calendar/month";
import { isZoom, type Zoom } from "./timeline/axis";

// The open view, item and form live in the URL: ?view=kanban&item=<itemId>, ?view=form&form=<formId>, ?view=calendar
// and ?view=timeline (shown only once the board has added that view; see shownView). Search, filters, sorting,
// grouping and hidden columns are the board view, encoded by view/codec.ts.
/** The board's views, in tab order. The table is the default and has no ?view= value. */
export const BOARD_VIEWS = ["table", "kanban", "calendar", "timeline", "form"] as const;
export type BoardViewKind = (typeof BOARD_VIEWS)[number];

/** The views a board adds from Add view and keeps in `board.views` (core's BOARD_ADDED_VIEWS), in tab order. */
export const ADDED_VIEWS = ["calendar", "timeline"] as const satisfies readonly BoardViewKind[];
export type AddedView = (typeof ADDED_VIEWS)[number];
/** The Timeline view is built: its tab, Add view item and URL show (false hid them while it was being built). */
export const TIMELINE_READY = true;
/** What Add view can offer: the added views, then Form (which shows once the board has a form). */
export type AddableView = AddedView | "form";

const isAddedView = (view: BoardViewKind): view is AddedView => (ADDED_VIEWS as readonly string[]).includes(view);
const isBuilt = (view: AddedView) => view !== "timeline" || TIMELINE_READY;

/** Whether the board shows this added view's tab: it was added and the view is built. */
export function hasAddedView(boardViews: readonly string[], view: AddedView): boolean {
  return isBuilt(view) && boardViews.includes(view);
}

/** The view to show for the URL's view: an added view the board doesn't have falls back to the table. */
export function shownView(view: BoardViewKind, boardViews: readonly string[]): BoardViewKind {
  return isAddedView(view) && !hasAddedView(boardViews, view) ? "table" : view;
}

/** Add view's items, in tab order: the built views the board hasn't added, then Form when it has no form. */
export function viewsToAdd(boardViews: readonly string[], hasForms: boolean): AddableView[] {
  const views: AddableView[] = ADDED_VIEWS.filter((v) => isBuilt(v) && !boardViews.includes(v));
  return hasForms ? views : [...views, "form"];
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
export interface BoardUrlState { view: BoardViewKind; item: string | null; form: string | null; tab: ItemTab | null; thread: string | null }

const isBoardView = (value: string | null): value is BoardViewKind => (BOARD_VIEWS as readonly (string | null)[]).includes(value);

export function readBoardUrl(params: Pick<URLSearchParams, "get">): BoardUrlState {
  const view = params.get("view");
  return {
    view: isBoardView(view) ? view : "table", item: params.get("item"), form: params.get("form"),
    tab: params.get("tab") === "emails" ? "emails" : null, thread: params.get("thread"),
  };
}

/** The ?view= value that opens a view: null (no parameter) for the table. */
export function viewParam(view: BoardViewKind): string | null {
  return view === "table" ? null : view;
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
