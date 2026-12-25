import { expect, test } from "vitest";
import {
  BOARD_VIEWS, calendarSearch, hasAddedView, isGoalsBoard, nextSearch, readCalendarUrl, readBoardUrl, readTimelineUrl, shownView, timelineSearch, viewParam, viewsToAdd,
  withAddedView, withoutAddedView,
} from "./url-state";

test("defaults: no view (the board's default), no open item", () => {
  expect(readBoardUrl(new URLSearchParams(""))).toEqual({ view: null, item: null, form: null, tab: null, thread: null });
});

test("reads the kanban view and the open item; view controls live in view/codec.ts", () => {
  expect(readBoardUrl(new URLSearchParams("view=kanban&item=i1&g=groups&sort=c2.desc"))).toEqual({ view: "kanban", item: "i1", form: null, tab: null, thread: null });
});

test("an unknown view reads as none; the default view's parameter is removed", () => {
  expect(readBoardUrl(new URLSearchParams("view=gantt")).view).toBeNull();
  expect(shownView(null, [])).toBe("table");
  expect(BOARD_VIEWS).toEqual(["goals", "table", "kanban", "calendar", "timeline", "form"]);
  expect(viewParam("table", [])).toBeNull();
  expect(viewParam("kanban", [])).toBe("kanban");
});

test("a goals board (it has the Goals view) opens on Goals and has no Table or Kanban", () => {
  expect(isGoalsBoard(["goals"])).toBe(true);
  expect(isGoalsBoard(["calendar"])).toBe(false);
  expect(shownView(readBoardUrl(new URLSearchParams("")).view, ["goals"])).toBe("goals");
  // An old link to its table or Kanban shows Goals.
  expect(shownView(readBoardUrl(new URLSearchParams("view=table")).view, ["goals"])).toBe("goals");
  expect(shownView("kanban", ["goals", "calendar"])).toBe("goals");
  expect(shownView(readBoardUrl(new URLSearchParams("view=gantt")).view, ["goals", "calendar"])).toBe("goals");
  expect(shownView("calendar", ["goals", "calendar"])).toBe("calendar");
  expect(viewParam("goals", ["goals"])).toBeNull();
  expect(viewParam("calendar", ["goals", "calendar"])).toBe("calendar");
  // An added view the goals board doesn't have falls back to its default, Goals.
  expect(shownView("calendar", ["goals"])).toBe("goals");
});

test("a board without the Goals view is unchanged; ?view=goals there shows the table", () => {
  expect(shownView(null, ["calendar"])).toBe("table");
  expect(shownView("table", [])).toBe("table");
  expect(shownView("goals", [])).toBe("table");
  expect(shownView(readBoardUrl(new URLSearchParams("view=goals")).view, ["timeline"])).toBe("table");
  expect(viewParam("goals", [])).toBe("goals");
});

test("reads the form view and its form; the form view has a view parameter", () => {
  expect(readBoardUrl(new URLSearchParams("view=form&form=f1"))).toEqual({ view: "form", item: null, form: "f1", tab: null, thread: null });
  expect(readBoardUrl(new URLSearchParams("form=f1"))).toEqual({ view: null, item: null, form: "f1", tab: null, thread: null });
  expect(viewParam("form", [])).toBe("form");
  expect(viewParam("form", ["goals"])).toBe("form");
});

test("readBoardUrl reads the item tab a link opens on, and ignores any other", () => {
  expect(readBoardUrl(new URLSearchParams("item=i1&tab=emails"))).toEqual({ view: null, item: "i1", form: null, tab: "emails", thread: null });
  expect(readBoardUrl(new URLSearchParams("item=i1&tab=files")).tab).toBeNull();
  expect(readBoardUrl(new URLSearchParams("item=i1&tab=emails&thread=t9")).thread).toBe("t9");
});

test("nextSearch sets and removes parameters", () => {
  expect(nextSearch("?view=kanban&item=i1", { item: null, sort: "name.asc" })).toBe("?view=kanban&sort=name.asc");
  expect(nextSearch("?item=i1", { item: null })).toBe("");
});

test("an added view the board doesn't have opens the table; Table, Kanban and Form always open", () => {
  expect(readBoardUrl(new URLSearchParams("view=calendar")).view).toBe("calendar");
  expect(shownView("calendar", [])).toBe("table");
  expect(shownView("calendar", ["calendar"])).toBe("calendar");
  expect(shownView("kanban", [])).toBe("kanban");
  expect(shownView("form", [])).toBe("form");
  expect(shownView("timeline", [])).toBe("table");
  expect(shownView("timeline", ["timeline"])).toBe("timeline");
});

test("Add view offers what the board doesn't have yet, in tab order", () => {
  expect(viewsToAdd([], false)).toEqual(["calendar", "timeline", "form"]);
  expect(viewsToAdd(["calendar"], false)).toEqual(["timeline", "form"]);
  expect(viewsToAdd(["calendar", "timeline"], true)).toEqual([]);
});

test("Add view never offers Goals, and a goals board has no Add view", () => {
  expect(viewsToAdd([], true)).toEqual(["calendar", "timeline"]);
  expect(viewsToAdd(["goals"], true)).toEqual([]);
  expect(viewsToAdd(["goals", "timeline"], false)).toEqual([]);
});

test("adding and removing a view keeps the list deduped and in tab order", () => {
  expect(withAddedView(["timeline"], "calendar")).toEqual(["calendar", "timeline"]);
  expect(withAddedView(["calendar"], "calendar")).toEqual(["calendar"]);
  expect(withoutAddedView(["calendar", "timeline"], "calendar")).toEqual(["timeline"]);
  expect(withoutAddedView([], "calendar")).toEqual([]);
  expect(withAddedView(["calendar", "timeline"], "goals")).toEqual(["goals", "calendar", "timeline"]);
  expect(withoutAddedView(["goals", "calendar"], "goals")).toEqual(["calendar"]);
  expect(hasAddedView(["goals"], "goals")).toBe(true);
});

test("the Calendar's column and month read from cal and month; a bad month reads as none", () => {
  expect(readCalendarUrl(new URLSearchParams("view=calendar&cal=c1&month=2026-12"))).toEqual({ cal: "c1", month: "2026-12" });
  expect(readCalendarUrl(new URLSearchParams("view=calendar&month=2026-13&cal="))).toEqual({ cal: null, month: null });
  expect(readCalendarUrl(new URLSearchParams(""))).toEqual({ cal: null, month: null });
  // The board URL leaves them to the Calendar.
  expect(readBoardUrl(new URLSearchParams("view=calendar&cal=c1&month=2026-12"))).toEqual({ view: "calendar", item: null, form: null, tab: null, thread: null });
});

test("the remembered Calendar search round-trips and is empty without a column or month", () => {
  const search = calendarSearch({ cal: "c1", month: "2027-01" });
  expect(readCalendarUrl(new URLSearchParams(search))).toEqual({ cal: "c1", month: "2027-01" });
  expect(calendarSearch({ cal: null, month: "2027-01" })).toBe("month=2027-01");
  expect(calendarSearch({ cal: null, month: null })).toBe("");
});

test("the Timeline's column, first day and zoom read from cal, from and zoom; bad values read as none", () => {
  expect(readTimelineUrl(new URLSearchParams("view=timeline&cal=c1&from=2026-11-30&zoom=day"))).toEqual({ cal: "c1", from: "2026-11-30", zoom: "day" });
  expect(readTimelineUrl(new URLSearchParams("from=2026-13-01&zoom=year&cal="))).toEqual({ cal: null, from: null, zoom: null });
  expect(readTimelineUrl(new URLSearchParams("from=30-11-2026"))).toEqual({ cal: null, from: null, zoom: null });
  expect(readTimelineUrl(new URLSearchParams(""))).toEqual({ cal: null, from: null, zoom: null });
  expect(readBoardUrl(new URLSearchParams("view=timeline&cal=c1&zoom=week"))).toEqual({ view: "timeline", item: null, form: null, tab: null, thread: null });
});

test("the remembered Timeline search round-trips and is empty when nothing is set", () => {
  const search = timelineSearch({ cal: "c1", from: "2026-11-30", zoom: "month" });
  expect(readTimelineUrl(new URLSearchParams(search))).toEqual({ cal: "c1", from: "2026-11-30", zoom: "month" });
  expect(timelineSearch({ cal: null, from: null, zoom: "day" })).toBe("zoom=day");
  expect(timelineSearch({ cal: null, from: null, zoom: null })).toBe("");
});
