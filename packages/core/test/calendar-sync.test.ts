import { and, eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { WRITE_SCOPES } from "../src/calendar/google.ts";
import { eventIdFor } from "../src/calendar/map.ts";
import { enqueueCalendar } from "../src/calendar/queue.ts";
import { member } from "../src/db/schema/auth.ts";
import { jobs } from "../src/db/schema/automations.ts";
import { calendarSyncs } from "../src/db/schema/calendar.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeGoogle, testGoogle } from "./fake-google.ts";
import { addMember, bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

const CONNECT = { code: "c", codeVerifier: "v", redirectUri: "http://localhost/cb" };

beforeEach(() => fakeGoogle.reset());

async function setup(opts: { write?: boolean } = {}) {
  if (opts.write ?? true) fakeGoogle.scopes = ["openid", "email", ...WRITE_SCOPES];
  const a = (await createTestAccount()).via("ui");
  await a.call("calendar.connect", CONNECT);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const due = board.columns.find((c) => c.scope === "item" && c.type === "date")!;
  const dated = await a.call("items.create", { boardId: board.id, name: "Ship it", values: { [due.id]: { date: "2026-12-01" } } });
  const undated = await a.call("items.create", { boardId: board.id, name: "Plan it" });
  const run = () => runJobs({ db, bus, google: testGoogle }, { accountId: a.accountId, limit: 50, deadlineMs: 5000, now: () => new Date() });
  const enable = async () => {
    const out = await a.call("calendarSync.enable", { boardId: board.id, columnId: due.id, calendarId: "primary@x" });
    await run();
    return out.id;
  };
  return { a, ws, board, due, dated, undated, run, enable };
}

const key = (syncId: string, itemId: string, calendarId = "primary@x") => `${calendarId}/${eventIdFor(syncId, itemId)}`;

const syncRow = (a: TestAccount, id: string) => withAccount(db, a.accountId, async (tx) => {
  const [row] = await tx.select().from(calendarSyncs).where(eq(calendarSyncs.id, id));
  return row ?? null;
});

const calendarJobs = (a: TestAccount) => withAccount(db, a.accountId, (tx) => tx.select().from(jobs).where(eq(jobs.kind, "calendar")));

test("enable writes the dated item; dating, renaming, clearing and deleting follow", async () => {
  const { a, board, due, dated, undated, run, enable } = await setup();
  const sync = await enable();
  expect([...fakeGoogle.written.keys()]).toEqual([key(sync, dated.id)]);
  expect(fakeGoogle.written.get(key(sync, dated.id))).toMatchObject({ summary: "Ship it", start: { date: "2026-12-01" }, end: { date: "2026-12-02" } });
  expect(fakeGoogle.written.get(key(sync, dated.id))?.description).toContain(`/boards/`);
  expect(fakeGoogle.written.get(key(sync, dated.id))?.description).toContain(`?item=${dated.id}`);

  await a.call("items.update", { itemId: undated.id, values: { [due.id]: { date: "2026-12-03", time: "09:30" } } });
  await run();
  expect([...fakeGoogle.written.keys()].sort()).toEqual([key(sync, dated.id), key(sync, undated.id)].sort());
  expect(fakeGoogle.written.get(key(sync, undated.id))).toMatchObject({ start: { dateTime: "2026-12-03T09:30:00", timeZone: "UTC" } });

  await a.call("items.update", { itemId: dated.id, name: "Ship it now" });
  await run();
  expect(fakeGoogle.written.get(key(sync, dated.id))?.summary).toBe("Ship it now");

  await a.call("items.update", { itemId: undated.id, values: { [due.id]: null } });
  await run();
  expect(fakeGoogle.written.has(key(sync, undated.id))).toBe(false);
  expect(fakeGoogle.deleted).toContain(key(sync, undated.id));

  await a.call("items.delete", { itemId: dated.id });
  await run();
  expect(fakeGoogle.written.size).toBe(0);
  const out = await a.call("calendarSync.get", { boardId: board.id });
  expect(out.syncs).toEqual([{
    id: sync, columnId: due.id, columnTitle: "Due date", calendarName: "Dana", ownerUserId: a.userId, ownerName: "Owner",
    status: "active", lastSyncedAt: expect.any(String), lastError: null, eventCount: 0,
  }]);
});

test("get counts the synced events", async () => {
  const { a, board, enable } = await setup();
  await enable();
  expect((await a.call("calendarSync.get", { boardId: board.id })).syncs[0]).toMatchObject({ eventCount: 1, status: "active" });
});

test("undoing an item delete writes its event again", async () => {
  const { a, dated, run, enable } = await setup();
  const sync = await enable();
  await a.call("items.delete", { itemId: dated.id });
  await run();
  expect(fakeGoogle.written.has(key(sync, dated.id))).toBe(false);
  const entry = (await a.call("activity.list", { targetId: dated.id })).entries.find((e) => e.action === "items.delete")!;
  await a.call("activity.undo", { activityId: entry.id });
  await run();
  expect(fakeGoogle.written.has(key(sync, dated.id))).toBe(true);
});

test("moving the item to another board deletes its event", async () => {
  const { a, ws, dated, run, enable } = await setup();
  const sync = await enable();
  const other = await a.call("boards.create", { workspaceId: ws.id, name: "Elsewhere" });
  await a.call("items.moveToBoard", { itemId: dated.id, boardId: other.id });
  await run();
  expect(fakeGoogle.written.has(key(sync, dated.id))).toBe(false);
  expect(fakeGoogle.deleted).toContain(key(sync, dated.id));
});

test("Google refusing pauses the sync without a retry; connecting again resumes it and backfills", async () => {
  const { a, board, dated, run, enable } = await setup();
  const sync = await enable();
  fakeGoogle.refuse = true;
  await a.call("items.update", { itemId: dated.id, name: "Renamed while refused" });
  await run();
  expect(await syncRow(a, sync)).toMatchObject({ status: "paused", lastError: "Google refused the connection" });
  expect((await calendarJobs(a)).filter((j) => j.status !== "done")).toEqual([]);
  expect(fakeGoogle.written.get(key(sync, dated.id))?.summary).toBe("Ship it");

  fakeGoogle.refuse = false;
  await a.call("calendar.connect", CONNECT);
  expect(await syncRow(a, sync)).toMatchObject({ status: "active", lastError: null });
  await run();
  expect(fakeGoogle.written.get(key(sync, dated.id))?.summary).toBe("Renamed while refused");
  expect((await a.call("calendarSync.get", { boardId: board.id })).syncs[0]?.status).toBe("active");
});

test("Google failing retries the job", async () => {
  const { a, dated, run, enable } = await setup();
  await enable();
  fakeGoogle.fail = true;
  await a.call("items.update", { itemId: dated.id, name: "Retry me" });
  expect(await run()).toMatchObject({ retried: 1 });
  const pending = (await calendarJobs(a)).filter((j) => j.status !== "done");
  expect(pending).toMatchObject([{ status: "queued", attempts: 1, lastError: "Google is down" }]);
});

test("a sync whose owner left the team pauses and writes nothing", async () => {
  const { a, dated, run, enable } = await setup();
  const sync = await enable();
  const mate = await addMember(a.accountId);
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, a.userId)));
  fakeGoogle.written.clear();
  await mate.call("items.update", { itemId: dated.id, name: "After they left" });
  await run();
  expect(await syncRow(a, sync)).toMatchObject({ status: "paused", lastError: "The owner left the team" });
  expect(fakeGoogle.written.size).toBe(0);
});

test("disable with removeEvents deletes the events and the sync", async () => {
  const { a, board, dated, run, enable } = await setup();
  const sync = await enable();
  expect(await a.call("calendarSync.disable", { syncId: sync, removeEvents: true })).toEqual({ disabled: true, removingEvents: 1 });
  expect(await syncRow(a, sync)).toBeNull();
  await run();
  expect(fakeGoogle.written.has(key(sync, dated.id))).toBe(false);
  expect(fakeGoogle.deleted).toContain(key(sync, dated.id));
  expect((await a.call("calendarSync.get", { boardId: board.id })).syncs).toEqual([]);
});

test("disable without removeEvents keeps the events", async () => {
  const { a, dated, run, enable } = await setup();
  const sync = await enable();
  expect(await a.call("calendarSync.disable", { syncId: sync, removeEvents: false })).toEqual({ disabled: true, removingEvents: 0 });
  await run();
  expect(await syncRow(a, sync)).toBeNull();
  expect(fakeGoogle.written.has(key(sync, dated.id))).toBe(true);
});

test("enable with newCalendar creates a calendar named after the board", async () => {
  const { a, board, due, dated, run } = await setup();
  const out = await a.call("calendarSync.enable", { boardId: board.id, columnId: due.id, newCalendar: true });
  expect(out).toMatchObject({ calendarName: "Launch" });
  expect(fakeGoogle.calendars.find((c) => c.name === "Launch")).toMatchObject({ id: "new-Launch@x", canWrite: true });
  await run();
  expect(fakeGoogle.written.has(key(out.id, dated.id, "new-Launch@x"))).toBe(true);
});

test("enable checks write access, the column and the calendar, and refuses a second sync of a column", async () => {
  const noWrite = await setup({ write: false });
  await expect(noWrite.a.call("calendarSync.enable", { boardId: noWrite.board.id, columnId: noWrite.due.id, calendarId: "primary@x" }))
    .rejects.toMatchObject({ code: "invalid", message: "Allow Tuesday to add events first" });

  const { a, board, due, enable } = await setup();
  const status = board.columns.find((c) => c.type === "status" && c.scope === "item")!;
  await expect(a.call("calendarSync.enable", { boardId: board.id, columnId: status.id, calendarId: "primary@x" })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("calendarSync.enable", { boardId: board.id, columnId: due.id, calendarId: "team@x" })).rejects.toMatchObject({ code: "invalid" });
  await enable();
  await expect(a.call("calendarSync.enable", { boardId: board.id, columnId: due.id, calendarId: "primary@x" }))
    .rejects.toMatchObject({ code: "conflict", message: "This column already syncs to Google Calendar." });
});

test("another account's board or sync is not found", async () => {
  const { board, enable } = await setup();
  const sync = await enable();
  const other = (await createTestAccount()).via("ui");
  await expect(other.call("calendarSync.get", { boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("calendarSync.disable", { syncId: sync, removeEvents: true })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("calendarSync.enable", { boardId: board.id, columnId: board.columns[0]!.id, calendarId: "primary@x" }))
    .rejects.toMatchObject({ code: "not_found" });
});

test("enable from the API is forbidden", async () => {
  const { a, board, due } = await setup();
  await expect(a.via("api").call("calendarSync.enable", { boardId: board.id, columnId: due.id, calendarId: "primary@x" }))
    .rejects.toMatchObject({ code: "forbidden" });
});

test("a 403 Google refuses pauses the sync; a rate-limited write retries", async () => {
  const { a, dated, run, enable } = await setup();
  const sync = await enable();
  fakeGoogle.fail = true;  // a rate-limit 403 is a plain Error from google.ts (see calendar-google.test.ts)
  await a.call("items.update", { itemId: dated.id, name: "Later" });
  expect(await run()).toMatchObject({ retried: 1 });
  expect(await syncRow(a, sync)).toMatchObject({ status: "active", lastError: null });
  fakeGoogle.fail = false;
  fakeGoogle.refuse = true;  // any other 403 is GoogleRefused
  await a.call("items.update", { itemId: dated.id, name: "Refused" });
  await run();
  expect(await syncRow(a, sync)).toMatchObject({ status: "paused", lastError: "Google refused the connection" });
});

test("a deleted or unwritable calendar pauses the sync with its own reason", async () => {
  const { a, dated, run, enable } = await setup();
  const sync = await enable();
  fakeGoogle.gone.add("primary@x");
  await a.call("items.update", { itemId: dated.id, name: "Nowhere to go" });
  await run();
  expect(await syncRow(a, sync)).toMatchObject({ status: "paused", lastError: "The Google calendar is gone or no longer writable" });
  expect((await calendarJobs(a)).filter((j) => j.status !== "done")).toEqual([]);

  // A 403 "you need writer access to this calendar" says the same.
  fakeGoogle.gone.clear();
  await a.call("calendar.connect", CONNECT);
  fakeGoogle.refuse = true;
  fakeGoogle.refuseReason = "requiredAccessLevel";
  await run();
  expect(await syncRow(a, sync)).toMatchObject({ status: "paused", lastError: "The Google calendar is gone or no longer writable" });
});

test("one event Google rejects is skipped: the rest of the backfill is written and kept", async () => {
  const { a, board, due, dated, run } = await setup();
  const more = [];
  for (const name of ["Two", "Three"]) {
    more.push(await a.call("items.create", { boardId: board.id, name, values: { [due.id]: { date: "2026-12-05" } } }));
  }
  const out = await a.call("calendarSync.enable", { boardId: board.id, columnId: due.id, calendarId: "primary@x" });
  const bad = [dated, ...more].sort((x, y) => x.id.localeCompare(y.id))[1]!;  // the middle of the page
  fakeGoogle.reject.add(eventIdFor(out.id, bad.id));
  await run();
  const good = [dated, ...more].filter((i) => i.id !== bad.id);
  expect([...fakeGoogle.written.keys()].sort()).toEqual(good.map((i) => key(out.id, i.id)).sort());
  expect(await syncRow(a, out.id)).toMatchObject({ status: "active", lastError: `Google rejected an event (${bad.id})` });
  expect((await a.call("calendarSync.get", { boardId: board.id })).syncs[0]).toMatchObject({ eventCount: 2 });
  expect((await calendarJobs(a)).filter((j) => j.status !== "done")).toEqual([]);
});

test("a write job Google rejects finishes without a retry and records it", async () => {
  const { a, dated, run, enable } = await setup();
  const sync = await enable();
  fakeGoogle.reject.add(eventIdFor(sync, dated.id));
  await a.call("items.update", { itemId: dated.id, name: "Rejected" });
  expect(await run()).toMatchObject({ retried: 0 });
  expect((await calendarJobs(a)).filter((j) => j.status !== "done")).toEqual([]);
  expect(await syncRow(a, sync)).toMatchObject({ status: "active", lastError: `Google rejected an event (${dated.id})` });
});

test("an item on a deleted board counts as gone: the write job removes its event", async () => {
  const { a, board, dated, run, enable } = await setup();
  const sync = await enable();
  expect(fakeGoogle.written.has(key(sync, dated.id))).toBe(true);
  await a.call("boards.delete", { boardId: board.id });
  await withAccount(db, a.accountId, (tx) => enqueueCalendar(tx, a.accountId, { calendar: "write", syncId: sync, itemId: dated.id }));
  await run();
  expect(fakeGoogle.written.has(key(sync, dated.id))).toBe(false);
  expect(fakeGoogle.deleted).toContain(key(sync, dated.id));
});
