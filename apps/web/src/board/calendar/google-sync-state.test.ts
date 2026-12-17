import { expect, test } from "vitest";
import {
  type BoardSync, type CalendarStatus, canTurnOn, connectHref, defaultCalendar, defaultColumn, enableInput, NEW_CALENDAR,
  openColumns, removeTitle, syncControl,
} from "./google-sync-state";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const sync = (over: Partial<BoardSync> = {}): BoardSync => ({
  id: "s1", columnId: "due", columnTitle: "Due", calendarName: "Work", ownerUserId: "u1", ownerName: "Dana",
  status: "active", lastSyncedAt: "2026-11-29T11:55:00Z", lastError: null, eventCount: 3, ...over,
});
const status = (over: Partial<CalendarStatus> = {}): CalendarStatus => ({
  available: true, connected: true, needsReconnect: false, email: "d@example.com", canWrite: true, calendars: [], syncs: [], ...over,
});
const cal = (id: string, primary: boolean, canWrite: boolean) => ({ id, name: id, primary, canWrite, picked: false });
const columns = [{ id: "start", title: "Start", type: "date" }, { id: "due", title: "Due", type: "date" }, { id: "tl", title: "Plan", type: "timeline" }];
const base = { me: "u1", boardId: "b1" };

test("the header reads Sync to Google Calendar until the shown column syncs", () => {
  expect(syncControl({ ...base, syncs: [], currentColumnId: "due" }, NOW)).toEqual({ kind: "off", label: "Sync to Google Calendar" });
  // Another column's sync doesn't change it.
  expect(syncControl({ ...base, syncs: [sync({ columnId: "start" })], currentColumnId: "due" }, NOW).kind).toBe("off");
  expect(syncControl({ ...base, syncs: [sync()], currentColumnId: null }, NOW).kind).toBe("off");
});

test("a synced column shows whose calendar and when it last synced", () => {
  expect(syncControl({ ...base, syncs: [sync()], currentColumnId: "due" }, NOW))
    .toMatchObject({ kind: "syncing", label: "Syncing to Dana's 'Work' calendar · 5m ago" });
  expect(syncControl({ ...base, syncs: [sync({ lastSyncedAt: null })], currentColumnId: "due" }, NOW).label)
    .toBe("Syncing to Dana's 'Work' calendar");
});

test("a paused sync links its owner to reconnect with write access, back to this Calendar", () => {
  const paused = sync({ status: "paused", lastError: "Disconnected" });
  const mine = syncControl({ ...base, syncs: [paused], currentColumnId: "due" }, NOW);
  expect(mine).toMatchObject({ kind: "paused", label: "Paused: reconnect Google Calendar" });
  expect(mine.kind === "paused" && mine.href).toBe(`/api/calendar/connect?write=1&return=${encodeURIComponent("/boards/b1?view=calendar&cal=due")}`);
  const theirs = syncControl({ ...base, me: "u2", syncs: [paused], currentColumnId: "due" }, NOW);
  expect(theirs.kind === "paused" && theirs.href).toBeNull();
});

test("the connect link always asks for write access and returns to the board's Calendar", () => {
  expect(connectHref("b1", null)).toBe(`/api/calendar/connect?write=1&return=${encodeURIComponent("/boards/b1?view=calendar")}`);
});

test("turning on needs a connection Google accepts with write access", () => {
  expect(canTurnOn(status())).toBe(true);
  expect(canTurnOn(status({ connected: false, canWrite: false }))).toBe(false);
  expect(canTurnOn(status({ canWrite: false }))).toBe(false);
  expect(canTurnOn(status({ needsReconnect: true }))).toBe(false);
});

test("the Column select offers free columns and starts on the shown one", () => {
  const syncs = [sync({ columnId: "start" })];
  expect(openColumns(columns, syncs).map((c) => c.id)).toEqual(["due", "tl"]);
  expect(defaultColumn(columns, syncs, "tl")).toBe("tl");
  expect(defaultColumn(columns, syncs, "start")).toBe("due");
  expect(defaultColumn(columns, [sync({ columnId: "start" }), sync({ columnId: "due" }), sync({ columnId: "tl" })], "due")).toBeNull();
});

test("the Calendar select starts on the writable primary, else the first writable, else a new calendar", () => {
  expect(defaultCalendar(status({ calendars: [cal("team", false, true), cal("me", true, true)] }))).toBe("me");
  expect(defaultCalendar(status({ calendars: [cal("holidays", true, false), cal("team", false, true)] }))).toBe("team");
  expect(defaultCalendar(status({ calendars: [cal("holidays", true, false)] }))).toBe(NEW_CALENDAR);
});

test("the enable input names a calendar or asks for a new one", () => {
  expect(enableInput("b1", "due", "team")).toEqual({ boardId: "b1", columnId: "due", calendarId: "team" });
  expect(enableInput("b1", "due", NEW_CALENDAR)).toEqual({ boardId: "b1", columnId: "due", newCalendar: true });
});

test("the turn-off question counts the events", () => {
  expect(removeTitle(12)).toBe("Remove the 12 events from Google Calendar?");
  expect(removeTitle(1)).toBe("Remove the 1 event from Google Calendar?");
});
