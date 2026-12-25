import { eq } from "drizzle-orm";
import { beforeEach, expect, test, vi } from "vitest";
import { organization } from "../src/db/schema/auth.ts";
import { importJobs } from "../src/db/schema/docs.ts";
import { planEmails, teamPlans } from "../src/db/schema/plans.ts";
import type { Mailer, MailMessage } from "../src/mail/mail.ts";
import { purgeFiles } from "../src/plans/delete-team.ts";
import { DELETE_PER_RUN, deleteIfDue, PURGE_PER_RUN, runHourly } from "../src/plans/hourly.ts";
import { activatePlan, setFreeForever } from "../src/plans/store.ts";
import { db, insertAccount, insertUser, testStorage } from "./helpers.ts";

// purgeFiles is global (every team's old files) and tested in purge-files.test.ts; here only that the job calls it.
vi.mock("../src/plans/delete-team.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/plans/delete-team.ts")>();
  return { ...actual, purgeFiles: vi.fn(async () => 3) };
});

const DAY = 86_400_000;
const HOUR = 3_600_000;
const plus = (date: Date, ms: number) => new Date(date.getTime() + ms);
// A past era, so nothing here meets another test file's teams.
const END = new Date("2001-03-15T09:00:00Z");
const DELETE_AT = plus(END, 90 * DAY);
const REF = "2001-06-13";
const AFTER = plus(DELETE_AT, HOUR);

function fakeMail() {
  const sent: MailMessage[] = [];
  const mail: Mailer = { async send(m) { sent.push(m); } };
  return { sent, mail };
}

const exists = async (accountId: string) => (await db.select({ id: organization.id }).from(organization).where(eq(organization.id, accountId))).length === 1;

/** A team whose trial ended at END, with its 14-day warning on record `warnedAt` (none: no warning). */
async function lockedTeam(warnedAt: Date | null = plus(DELETE_AT, -14 * DAY), ref = REF) {
  const ownerId = await insertUser("Owner");
  const accountId = await insertAccount(ownerId);
  await db.insert(teamPlans).values({ accountId, status: "trial", trialEndsAt: END, createdBy: ownerId });
  if (warnedAt) await db.insert(planEmails).values({ accountId, kind: "delete_14_days", ref, sentAt: warnedAt });
  return { accountId, ownerId };
}

type Extra = { mail?: Mailer; storage?: typeof testStorage | undefined; plans?: "off" | "cloud"; deadlineMs?: number };
/** One hourly run over only these teams. */
const hourly = (teams: string[], now: Date, extra: Extra = {}) => runHourly(
  { db, storage: "storage" in extra ? extra.storage : testStorage, mail: extra.mail, appUrl: "https://tuesday.test", plans: extra.plans ?? "cloud" },
  { now, deadlineMs: extra.deadlineMs ?? 30_000, teams },
);

beforeEach(() => {
  vi.mocked(purgeFiles).mockClear();
});

test("a team past its deletion date, warned 14 days before, is deleted", async () => {
  const t = await lockedTeam();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const result = await hourly([t.accountId], AFTER);
  expect(result).toMatchObject({ deleted: 1 });
  expect(await exists(t.accountId)).toBe(false);
  expect(log).toHaveBeenCalledWith(`[tuesday] deleted team ${t.accountId} (0 files)`);
  log.mockRestore();
});

test("the whole way: the 14-day warning, then the 1-day one, then deletion", async () => {
  const t = await lockedTeam(null);
  const { sent, mail } = fakeMail();
  const run = (now: Date) => hourly([t.accountId], now, { mail });
  vi.spyOn(console, "log").mockImplementation(() => {});
  expect(await run(plus(DELETE_AT, -14 * DAY))).toMatchObject({ notices: 1, deleted: 0 });
  expect(sent.map((m) => m.subject)).toEqual(["Tuesday will delete Test Co in 14 days"]);
  expect(await run(plus(DELETE_AT, -DAY))).toMatchObject({ notices: 1, deleted: 0 });
  expect(await run(DELETE_AT)).toMatchObject({ notices: 0, deleted: 1 });
  expect(await exists(t.accountId)).toBe(false);
  vi.mocked(console.log).mockRestore();
});

// ---- Each guard, checked again right before deleting ----

test("no warning on record: not deleted", async () => {
  const t = await lockedTeam(null);
  expect(await deleteIfDue({ db, storage: testStorage }, t.accountId, AFTER)).toBe(false);
  expect(await exists(t.accountId)).toBe(true);
});

test("a warning less than 13 days old: not deleted", async () => {
  const t = await lockedTeam(plus(AFTER, -13 * DAY + HOUR));
  expect(await deleteIfDue({ db, storage: testStorage }, t.accountId, AFTER)).toBe(false);
  expect(await exists(t.accountId)).toBe(true);
});

test("a warning about another deletion date: not deleted", async () => {
  const t = await lockedTeam(plus(DELETE_AT, -14 * DAY), "2001-05-01");
  expect(await deleteIfDue({ db, storage: testStorage }, t.accountId, AFTER)).toBe(false);
  expect(await exists(t.accountId)).toBe(true);
});

test("not yet past the deletion date: not deleted", async () => {
  const t = await lockedTeam();
  expect(await deleteIfDue({ db, storage: testStorage }, t.accountId, plus(DELETE_AT, -1))).toBe(false);
  expect(await exists(t.accountId)).toBe(true);
});

test("a plan turned on after the warning: not deleted", async () => {
  const t = await lockedTeam();
  await activatePlan(db, { accountId: t.accountId, plan: "team", until: plus(AFTER, 365 * DAY), now: plus(AFTER, -HOUR) });
  expect(await deleteIfDue({ db, storage: testStorage }, t.accountId, AFTER)).toBe(false);
  expect((await hourly([t.accountId], AFTER)).deleted).toBe(0);
  expect(await exists(t.accountId)).toBe(true);
});

test("a team with no plan record: never deleted", async () => {
  const ownerId = await insertUser("Owner");
  const accountId = await insertAccount(ownerId);
  await db.insert(planEmails).values({ accountId, kind: "delete_14_days", ref: REF, sentAt: plus(DELETE_AT, -14 * DAY) });
  expect(await deleteIfDue({ db, storage: testStorage }, accountId, plus(AFTER, 1000 * DAY))).toBe(false);
  expect((await hourly([accountId], plus(AFTER, 1000 * DAY))).deleted).toBe(0);
  expect(await exists(accountId)).toBe(true);
});

test("a free_forever team: never deleted", async () => {
  const t = await lockedTeam();
  await setFreeForever(db, { accountId: t.accountId, now: plus(AFTER, -HOUR) });
  expect(await deleteIfDue({ db, storage: testStorage }, t.accountId, plus(AFTER, 1000 * DAY))).toBe(false);
  expect((await hourly([t.accountId], plus(AFTER, 1000 * DAY))).deleted).toBe(0);
  expect(await exists(t.accountId)).toBe(true);
});

test("plans off: no notices and no deletion, but old files are still purged", async () => {
  const t = await lockedTeam();
  const { sent, mail } = fakeMail();
  const result = await hourly([t.accountId], AFTER, { mail, plans: "off" });
  expect(result).toEqual({ notices: 0, deleted: 0, purged: 3 });
  expect(sent).toEqual([]);
  expect(await exists(t.accountId)).toBe(true);
  expect(purgeFiles).toHaveBeenCalledWith(expect.objectContaining({ db, storage: testStorage }), { now: AFTER, limit: PURGE_PER_RUN });
  // And with cloud.
  await hourly([], AFTER);
  expect(purgeFiles).toHaveBeenCalledTimes(2);
});

test("unfinished uploads are swept when the storage can, and a failed sweep doesn't fail the run", async () => {
  const sweepIncoming = vi.fn(async () => { throw new Error("blob is down"); });
  const storage = Object.assign(Object.create(testStorage) as typeof testStorage, { sweepIncoming });
  const result = await runHourly({ db, storage, plans: "off" }, { now: AFTER, deadlineMs: 60_000, teams: [] });
  expect(sweepIncoming).toHaveBeenCalledWith(86_400_000, AFTER.getTime());
  expect(result).toEqual({ notices: 0, deleted: 0, purged: 3 });
  const none = vi.fn(async () => undefined);
  await runHourly({ db, storage: Object.assign(Object.create(testStorage) as typeof testStorage, { sweepIncoming: none }), plans: "off" }, { now: AFTER, deadlineMs: 0, teams: [] });
  expect(none).not.toHaveBeenCalled();
});

test("a failed deletion leaves the team locked for the next run, and the others still go", async () => {
  const broken = await lockedTeam();
  // An uploaded import has stored bytes: with no storage set up, the team can't be deleted yet.
  await db.insert(importJobs).values({ accountId: broken.accountId, createdBy: broken.ownerId, source: "file", status: "uploaded" });
  const fine = await lockedTeam();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const first = await hourly([broken.accountId, fine.accountId], AFTER, { storage: undefined });
  expect(first.deleted).toBe(1);
  expect(await exists(broken.accountId)).toBe(true);
  expect(await exists(fine.accountId)).toBe(false);
  expect(error).toHaveBeenCalled();
  const next = await hourly([broken.accountId], plus(AFTER, HOUR));
  expect(next.deleted).toBe(1);
  expect(await exists(broken.accountId)).toBe(false);
  error.mockRestore();
  log.mockRestore();
});

test(`at most ${DELETE_PER_RUN} teams a run`, async () => {
  const teams = await Promise.all(Array.from({ length: DELETE_PER_RUN + 1 }, () => lockedTeam()));
  const ids = teams.map((t) => t.accountId);
  vi.spyOn(console, "log").mockImplementation(() => {});
  expect((await hourly(ids, AFTER, { deadlineMs: 60_000 })).deleted).toBe(DELETE_PER_RUN);
  expect((await hourly(ids, AFTER, { deadlineMs: 60_000 })).deleted).toBe(1);
  vi.mocked(console.log).mockRestore();
});

test("past the deadline, nothing more is started", async () => {
  const t = await lockedTeam();
  expect(await hourly([t.accountId], AFTER, { deadlineMs: 0 })).toEqual({ notices: 0, deleted: 0, purged: 0 });
  expect(await exists(t.accountId)).toBe(true);
});
