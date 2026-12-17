import { eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { WRITE_SCOPES } from "../src/calendar/google.ts";
import type { GoogleEvent } from "../src/calendar/types.ts";
import { calendarSyncs, googleCalendarConnections } from "../src/db/schema/calendar.ts";
import { runAction } from "../src/runtime/run.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeGoogle } from "./fake-google.ts";
import { addMember, bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

const CONNECT = { code: "c", codeVerifier: "v", redirectUri: "http://localhost/cb" };

beforeEach(() => fakeGoogle.reset());

async function connected(): Promise<TestAccount> {
  const a = (await createTestAccount()).via("ui");
  await a.call("calendar.connect", CONNECT);
  return a;
}

const storedRow = (a: TestAccount) => withAccount(db, a.accountId, async (tx) => {
  const [row] = await tx.select().from(googleCalendarConnections).where(eq(googleCalendarConnections.userId, a.userId));
  return row ?? null;
}, { userId: a.userId });

test("status before connecting", async () => {
  const a = (await createTestAccount()).via("ui");
  expect(await a.call("calendar.status", {})).toEqual({
    available: true, connected: false, needsReconnect: false, email: null, calendars: [], canWrite: false, syncs: [],
  });
});

test("connect stores encrypted tokens and status lists the calendars, primary picked", async () => {
  const a = await connected();
  const status = await a.call("calendar.status", {});
  expect(status).toMatchObject({ available: true, connected: true, needsReconnect: false, email: "dana@example.com", canWrite: false, syncs: [] });
  expect(status.calendars).toEqual([
    { id: "primary@x", name: "Dana", primary: true, canWrite: true, picked: true },
    { id: "team@x", name: "Team", primary: false, canWrite: false, picked: false },
  ]);
  const row = await storedRow(a);
  expect(row?.accessTokenEnc).toBeTruthy();
  expect(row?.accessTokenEnc).not.toBe("at");
  expect(row?.refreshTokenEnc).not.toBe("rt");
});

test("connect from the API is forbidden", async () => {
  const a = await createTestAccount();
  await expect(a.call("calendar.connect", CONNECT)).rejects.toMatchObject({ code: "forbidden" });
});

test("setCalendars picks calendars; an unknown id is invalid", async () => {
  const a = await connected();
  await a.call("calendar.setCalendars", { calendarIds: ["team@x"] });
  const picked = (await a.call("calendar.status", {})).calendars.map((c) => [c.id, c.picked]);
  expect(picked).toEqual([["primary@x", false], ["team@x", true]]);
  await expect(a.call("calendar.setCalendars", { calendarIds: ["nope@x"] })).rejects.toMatchObject({ code: "invalid" });
});

test("setCalendars before connecting is invalid", async () => {
  const a = await createTestAccount();
  await expect(a.call("calendar.setCalendars", { calendarIds: [] })).rejects.toMatchObject({ code: "invalid" });
});

test("events returns the picked calendars' events placed in My Work", async () => {
  const a = await connected();
  const start = new Date(Date.now() + 3_600_000);
  const end = new Date(start.getTime() + 1_800_000);
  const event: GoogleEvent = { id: "e1", cancelled: false, declined: false, fromTuesday: false, title: "Standup", link: "https://g/e1", allDay: false, start: start.toISOString(), end: end.toISOString() };
  fakeGoogle.events.set("primary@x", [event]);
  fakeGoogle.events.set("team@x", [{ ...event, id: "e2", title: "Not picked" }]);
  const out = await a.call("calendar.events", {});
  expect(out).toMatchObject({ connected: true, needsReconnect: false, timeZone: "UTC", today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  expect(out.events).toHaveLength(1);
  expect(out.events[0]).toMatchObject({ id: "e1", calendarName: "Dana", title: "Standup", link: "https://g/e1", allDay: false, startsAt: event.start, endsAt: event.end });
});

test("setEventDone hides an event from My Work, for that person only, and undoing brings it back", async () => {
  const a = await connected();
  const start = new Date(Date.now() + 3_600_000);
  const event: GoogleEvent = { id: "e1", cancelled: false, declined: false, fromTuesday: false, title: "Standup", link: "https://g/e1", allDay: false, start: start.toISOString(), end: new Date(start.getTime() + 1_800_000).toISOString() };
  fakeGoogle.events.set("primary@x", [event, { ...event, id: "e2", title: "Review" }]);
  const { events, today } = await a.call("calendar.events", {});
  const day = events.find((e) => e.id === "e1")!.day;
  expect(await a.call("calendar.setEventDone", { eventId: "e1", day, done: true })).toEqual({ done: true });
  // Twice is the same as once.
  await a.call("calendar.setEventDone", { eventId: "e1", day, done: true });
  expect((await storedRow(a))!.doneEvents).toEqual([{ id: "e1", day }]);
  expect((await a.call("calendar.events", {})).events.map((e) => e.id)).toEqual(["e2"]);
  // Marking another drops entries from before yesterday.
  await withAccount(db, a.accountId, (tx) => tx.update(googleCalendarConnections)
    .set({ doneEvents: [{ id: "old", day: "2020-01-01" }, { id: "e1", day }] }).where(eq(googleCalendarConnections.userId, a.userId)), { userId: a.userId });
  await a.call("calendar.setEventDone", { eventId: "e2", day, done: true });
  expect((await storedRow(a))!.doneEvents).toEqual([{ id: "e1", day }, { id: "e2", day }]);
  expect(today <= day).toBe(true);
  expect(await a.call("calendar.setEventDone", { eventId: "e1", day, done: false })).toEqual({ done: false });
  expect((await a.call("calendar.events", {})).events.map((e) => e.id)).toEqual(["e1"]);
});

test("setEventDone needs a connection, and a teammate's list is their own", async () => {
  const a = await connected();
  const mate = (await addMember(a.accountId)).via("ui");
  await expect(mate.call("calendar.setEventDone", { eventId: "e1", day: "2026-12-08", done: true })).rejects.toMatchObject({ code: "not_found" });
  expect((await storedRow(a))!.doneEvents).toEqual([]);
  await expect(a.call("calendar.setEventDone", { eventId: "e1", day: "tomorrow", done: true })).rejects.toMatchObject({ code: "invalid" });
});

test("events: Google refusing means reconnect, not an error; Google failing throws", async () => {
  const a = await connected();
  fakeGoogle.refuse = true;
  expect(await a.call("calendar.events", {})).toMatchObject({ connected: true, needsReconnect: true, events: [] });
  expect(await a.call("calendar.status", {})).toMatchObject({ connected: true, needsReconnect: true, calendars: [] });
  fakeGoogle.refuse = false;
  fakeGoogle.fail = true;
  await expect(a.call("calendar.events", {})).rejects.toThrow(/Google is down/);
});

test("events before connecting is empty", async () => {
  const a = await createTestAccount();
  expect(await a.call("calendar.events", {})).toMatchObject({ connected: false, needsReconnect: false, events: [] });
});

test("disconnect revokes the token and deletes the row", async () => {
  const a = await connected();
  expect(await a.call("calendar.disconnect", {})).toEqual({ disconnected: true });
  expect(fakeGoogle.revoked).toEqual(["rt"]);
  expect(await storedRow(a)).toBeNull();
  expect(await a.call("calendar.status", {})).toMatchObject({ connected: false, email: null, calendars: [] });
  await expect(a.call("calendar.disconnect", {})).rejects.toMatchObject({ code: "not_found" });
});

test("disconnect from the API is forbidden", async () => {
  const a = await connected();
  await expect(a.via("api").call("calendar.disconnect", {})).rejects.toMatchObject({ code: "forbidden" });
});

test("a teammate never sees another person's connection", async () => {
  const a = await connected();
  const mate = (await addMember(a.accountId)).via("ui");
  expect(await mate.call("calendar.status", {})).toMatchObject({ connected: false, email: null, calendars: [] });
  expect(await mate.call("calendar.events", {})).toMatchObject({ connected: false, events: [] });
  await expect(mate.call("calendar.disconnect", {})).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("calendar.status", {})).connected).toBe(true);
});

test("another account's person never sees the connection", async () => {
  await connected();
  const other = (await createTestAccount()).via("ui");
  expect(await other.call("calendar.status", {})).toMatchObject({ connected: false, calendars: [] });
});

test("without a Google runtime: status is unavailable, events is empty, connect is invalid", async () => {
  const a = await createTestAccount();
  const call = (name: string, input: unknown, via: "api" | "ui" = "api") =>
    runAction({ db, bus }, { name, input, accountId: a.accountId, actor: { ...a.actor, via } });
  expect(await call("calendar.status", {})).toMatchObject({ available: false, connected: false, calendars: [] });
  expect(await call("calendar.events", {})).toMatchObject({ connected: false, needsReconnect: false, events: [] });
  await expect(call("calendar.connect", CONNECT, "ui")).rejects.toMatchObject({ code: "invalid" });
});

test("disconnect pauses your syncs in this team; connecting again resumes them", async () => {
  const a = await connected();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const due = await a.call("columns.create", { boardId: board.id, type: "date", title: "Due" });
  await withAccount(db, a.accountId, (tx) => tx.insert(calendarSyncs).values({
    accountId: a.accountId, boardId: board.id, columnId: due.id, ownerUserId: a.userId, googleCalendarId: "primary@x", calendarName: "Dana",
  }), { userId: a.userId });
  expect((await a.call("calendar.status", {})).syncs).toEqual([
    { id: expect.any(String), boardId: board.id, boardName: "Launch", columnTitle: "Due", calendarName: "Dana", status: "active", lastSyncedAt: null },
  ]);
  await a.call("calendar.disconnect", {});
  const paused = await withAccount(db, a.accountId, (tx) => tx.select().from(calendarSyncs).where(eq(calendarSyncs.boardId, board.id)), { userId: a.userId });
  expect(paused.map((s) => [s.status, s.lastError])).toEqual([["paused", "Disconnected"]]);
  await a.call("calendar.connect", CONNECT);
  const resumed = await withAccount(db, a.accountId, (tx) => tx.select().from(calendarSyncs).where(eq(calendarSyncs.boardId, board.id)), { userId: a.userId });
  expect(resumed.map((s) => [s.status, s.lastError])).toEqual([["active", null]]);
});

test("reconnecting stores only the scopes Google returned: losing write access shows canWrite false", async () => {
  fakeGoogle.scopes = ["openid", "email", ...WRITE_SCOPES];
  const a = await connected();
  expect((await a.call("calendar.status", {})).canWrite).toBe(true);
  expect((await a.call("calendar.events", {})).canWrite).toBe(true);
  fakeGoogle.scopes = ["openid", "email"];
  await a.call("calendar.connect", CONNECT);
  expect((await a.call("calendar.status", {})).canWrite).toBe(false);
  expect((await a.call("calendar.events", {})).canWrite).toBe(false);
  expect((await storedRow(a))?.scopes).toEqual(["openid", "email"]);
});

test("disconnect still forgets the connection and pauses syncs when the token can't be decrypted", async () => {
  const a = await connected();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const due = await a.call("columns.create", { boardId: board.id, type: "date", title: "Due" });
  await withAccount(db, a.accountId, async (tx) => {
    await tx.insert(calendarSyncs).values({
      accountId: a.accountId, boardId: board.id, columnId: due.id, ownerUserId: a.userId, googleCalendarId: "primary@x", calendarName: "Dana",
    });
    // Written under another server key: decrypting fails.
    await tx.update(googleCalendarConnections).set({ accessTokenEnc: "bm90LWEtdG9rZW4tYXQtYWxsLWp1c3QtZ2FyYmFnZQ==", refreshTokenEnc: "Z2FyYmFnZQ==" })
      .where(eq(googleCalendarConnections.userId, a.userId));
  }, { userId: a.userId });
  expect(await a.call("calendar.disconnect", {})).toEqual({ disconnected: true });
  expect(fakeGoogle.revoked).toEqual([]);
  expect(await storedRow(a)).toBeNull();
  const syncs = await withAccount(db, a.accountId, (tx) => tx.select().from(calendarSyncs).where(eq(calendarSyncs.boardId, board.id)), { userId: a.userId });
  expect(syncs.map((s) => [s.status, s.lastError])).toEqual([["paused", "Disconnected"]]);
});
