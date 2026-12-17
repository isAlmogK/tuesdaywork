import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { calendarEventLinks, calendarSyncs, googleCalendarConnections } from "../src/db/schema/calendar.ts";
import { forms } from "../src/db/schema/forms.ts";
import { invitation, member, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, organization, session, user } from "../src/db/schema/auth.ts";
import { automations, importJobs } from "../src/db/schema/index.ts";
import { comments } from "../src/db/schema/work.ts";
import { userPrefs } from "../src/db/schema/my-work.ts";
import { deleteTeam, deleteUser } from "../src/plans/delete-team.ts";
import { startTrial } from "../src/plans/store.ts";
import type { FileStorage } from "../src/storage/storage.ts";
import { fileKey, importKey } from "../src/storage/storage.ts";
import { addMember, createTestAccount, db, insertAccount, insertUser, testStorage } from "./helpers.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64");
const later = new Date(Date.now() + 86_400_000);

/** Sign-in data that Better Auth and Google write: inserted directly, as their flows would. */
async function signInData(userId: string, accountId: string, clientOwner: string | null = null) {
  const now = new Date();
  const clientId = randomUUID();
  await db.insert(oauthClient).values({ id: randomUUID(), clientId, redirectUris: ["http://127.0.0.1/cb"], userId: clientOwner, createdAt: now, updatedAt: now });
  await db.insert(oauthConsent).values({ id: randomUUID(), clientId, userId, referenceId: accountId, scopes: ["openid"], createdAt: now, updatedAt: now });
  const refreshId = randomUUID();
  await db.insert(oauthRefreshToken).values({ id: refreshId, token: randomUUID(), clientId, userId, referenceId: accountId, expiresAt: later, createdAt: now, scopes: ["openid"] });
  await db.insert(oauthAccessToken).values({ id: randomUUID(), token: randomUUID(), clientId, userId, referenceId: accountId, refreshId, expiresAt: later, createdAt: now, scopes: ["openid"] });
  await db.insert(session).values({ id: randomUUID(), token: randomUUID(), userId, activeOrganizationId: accountId, expiresAt: later, updatedAt: now });
  await db.insert(userPrefs).values({ accountId, userId, timeZone: "Europe/London" }).onConflictDoNothing();
  await db.insert(googleCalendarConnections).values({ userId, accessTokenEnc: "enc", expiresAt: later }).onConflictDoNothing();
  return clientId;
}

/** A team with a bit of everything, made through actions where an action exists. */
async function seedTeam() {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId, "member");
  await startTrial(db, { accountId: a.accountId, userId: a.userId });
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const filesCol = await a.call("columns.create", { boardId: board.id, type: "files", title: "Files" });
  const due = await a.call("columns.create", { boardId: board.id, type: "date", title: "Due" });
  await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/t" }] });
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief" });
  await a.call("comments.create", { itemId: item.id, body: "Can you check?", mentions: [mate.userId] });
  const doc = await a.call("docs.create", { workspaceId: ws.id, title: "Brief" });
  await a.call("forms.create", { boardId: board.id });
  const cell = await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "a.txt", contentBase64: b64("a") });
  const onDoc = await a.call("files.upload", { docId: doc.id, name: "b.txt", contentBase64: b64("b") });
  const uploadId = randomUUID();
  const bytes = new TextEncoder().encode("Name\nOne\n");
  await testStorage.put(importKey(uploadId), bytes, bytes.length);
  await a.via("ui").call("import.upload", { uploadId, fileName: "list.csv", size: bytes.length });
  await a.via("ui").call("tokens.create", { name: "Claude Code" });
  await signInData(a.userId, a.accountId);
  const [sync] = await db.insert(calendarSyncs).values({
    accountId: a.accountId, boardId: board.id, columnId: due.id, ownerUserId: a.userId, googleCalendarId: "primary@x", calendarName: "Dana",
  }).returning();
  await db.insert(calendarEventLinks).values({ accountId: a.accountId, syncId: sync!.id, itemId: item.id, googleEventId: "ev1" });
  return { a, mate, keys: [fileKey(cell.file.id), fileKey(onDoc.file.id), importKey(uploadId)] };
}

/**
 * Every column that can tie a row to a team, read from the database so a table added later can't be forgotten: any
 * foreign key to organization, and any column with a team-ish name (Better Auth's reference_id and
 * active_organization_id have no foreign key).
 */
async function teamColumns(): Promise<{ table: string; column: string }[]> {
  const res = await db.execute<{ table: string; column: string }>(sql`
    select cl.relname as table, a.attname as column
    from pg_constraint con
    join pg_class cl on cl.oid = con.conrelid
    join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
    join lateral unnest(con.conkey) as k(attnum) on true
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
    where con.contype = 'f' and con.confrelid = 'public.organization'::regclass
    union
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and column_name in ('account_id', 'organization_id', 'reference_id', 'active_organization_id', 'team_id')
    order by 1, 2`);
  return res.rows;
}

/** Every column with a foreign key to user, read from the database. */
async function userColumns(): Promise<{ table: string; column: string }[]> {
  const res = await db.execute<{ table: string; column: string }>(sql`
    select distinct cl.relname as table, a.attname as column
    from pg_constraint con
    join pg_class cl on cl.oid = con.conrelid
    join lateral unnest(con.conkey) as k(attnum) on true
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
    where con.contype = 'f' and con.confrelid = 'public.user'::regclass
    order by 1, 2`);
  return res.rows;
}

async function countBy(cols: { table: string; column: string }[], id: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const { table, column } of cols) {
    const res = await db.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(table)} where ${sql.identifier(column)}::text = ${id}`);
    out[`${table}.${column}`] = res.rows[0]!.n;
  }
  return out;
}

const deps = { db, storage: testStorage };

test("deleteTeam removes every row and stored file of the team and touches no other team", async () => {
  const A = await seedTeam();
  const B = await seedTeam();
  const cols = await teamColumns();
  expect(cols.map((c) => `${c.table}.${c.column}`)).toEqual(expect.arrayContaining([
    "files.account_id", "jobs.account_id", "member.organization_id", "oauth_consent.reference_id", "session.active_organization_id",
  ]));

  const beforeA = await countBy(cols, A.a.accountId);
  const beforeB = await countBy(cols, B.a.accountId);
  // The seed reached the tables this test is about.
  for (const key of ["files.account_id", "comments.account_id", "forms.account_id", "automations.account_id", "jobs.account_id",
    "api_tokens.account_id", "import_jobs.account_id", "oauth_consent.reference_id", "oauth_access_token.reference_id",
    "oauth_refresh_token.reference_id", "calendar_syncs.account_id", "calendar_event_links.account_id", "notifications.account_id",
    "session.active_organization_id", "team_plans.account_id", "user_prefs.account_id", "member.organization_id"]) {
    expect(beforeA[key], key).toBeGreaterThan(0);
  }

  expect(await deleteTeam(deps, A.a.accountId)).toEqual({ files: 2 });

  const afterA = await countBy(cols, A.a.accountId);
  expect(Object.entries(afterA).filter(([, n]) => n > 0)).toEqual([]);
  expect(await countBy(cols, B.a.accountId)).toEqual(beforeB);
  for (const key of A.keys) expect(await testStorage.exists(key), key).toBe(false);
  for (const key of B.keys) expect(await testStorage.exists(key), key).toBe(true);

  // People stay: their own sign-in and calendar connection are theirs, not the team's.
  const people = await db.select({ id: user.id }).from(user).where(sql`${user.id} in (${A.a.userId}, ${A.mate.userId})`);
  expect(people).toHaveLength(2);
  const sessions = await db.select().from(session).where(eq(session.userId, A.a.userId));
  expect(sessions.map((s) => s.activeOrganizationId)).toEqual([null]);
  expect(await db.select().from(googleCalendarConnections).where(eq(googleCalendarConnections.userId, A.a.userId))).toHaveLength(1);

  await expect(deleteTeam(deps, A.a.accountId)).rejects.toMatchObject({ code: "not_found" });
});

test("deleteTeam refuses before deleting anything when files exist and storage is missing or fails", async () => {
  const A = await seedTeam();
  await expect(deleteTeam({ db }, A.a.accountId)).rejects.toMatchObject({ code: "unavailable" });

  const failing: FileStorage = { ...testStorage, put: testStorage.put.bind(testStorage), get: testStorage.get.bind(testStorage),
    exists: testStorage.exists.bind(testStorage), size: testStorage.size.bind(testStorage), move: testStorage.move.bind(testStorage),
    delete: async () => { throw new Error("storage is down"); } };
  await expect(deleteTeam({ db, storage: failing }, A.a.accountId)).rejects.toThrow("storage is down");

  expect(await db.select().from(organization).where(eq(organization.id, A.a.accountId))).toHaveLength(1);
  const cols = await teamColumns();
  expect((await countBy(cols, A.a.accountId))["files.account_id"]).toBe(2);

  // Run again once storage works: it finishes.
  expect(await deleteTeam(deps, A.a.accountId)).toEqual({ files: 2 });
  for (const key of A.keys) expect(await testStorage.exists(key)).toBe(false);
});

test("deleteTeam without storage works when the team has no files", async () => {
  const a = await createTestAccount();
  await a.call("workspaces.create", { name: "Ops" });
  expect(await deleteTeam({ db }, a.accountId)).toEqual({ files: 0 });
  expect(await db.select().from(organization).where(eq(organization.id, a.accountId))).toHaveLength(0);
});

test("deleteTeam ends an app grant that reached only the deleted team and keeps one that reaches another", async () => {
  const a = await createTestAccount();
  const other = await createTestAccount();
  await db.insert(member).values({ id: randomUUID(), organizationId: other.accountId, userId: a.userId, role: "member", createdAt: new Date() });
  // One grant (home team: other) with a consent row in both teams; its tokens carry the home team.
  const clientId = await signInData(a.userId, other.accountId);
  const now = new Date();
  await db.insert(oauthConsent).values({ id: randomUUID(), clientId, userId: a.userId, referenceId: a.accountId, scopes: ["openid"], createdAt: now, updatedAt: now });
  await deleteTeam(deps, a.accountId);
  const tokens = await db.select().from(oauthAccessToken).where(eq(oauthAccessToken.clientId, clientId));
  expect(tokens.map((t) => t.revoked)).toEqual([null]);
  expect((await db.select().from(oauthConsent).where(eq(oauthConsent.clientId, clientId))).map((c) => c.referenceId)).toEqual([other.accountId]);
});

async function sharedTeam() {
  // owner is the team's oldest owner; x is an admin who made things; a later owner must not receive them.
  const owner = await createTestAccount();
  const x = await addMember(owner.accountId, "admin");
  const laterOwnerId = await insertUser("Later owner");
  await db.insert(member).values({ id: randomUUID(), organizationId: owner.accountId, userId: laterOwnerId, role: "owner", createdAt: new Date(Date.now() + 1000) });
  const ws = await owner.call("workspaces.create", { name: "Ops" });
  const board = await owner.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const due = await owner.call("columns.create", { boardId: board.id, type: "date", title: "Due" });
  await db.insert(calendarSyncs).values({
    accountId: owner.accountId, boardId: board.id, columnId: due.id, ownerUserId: x.userId, googleCalendarId: "x@x", calendarName: "X",
  });
  const form = await x.call("forms.create", { boardId: board.id });
  const rule = await x.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/t" }] });
  const item = await x.call("items.create", { boardId: board.id, name: "Write brief" });
  const comment = await x.call("comments.create", { itemId: item.id, body: "Done on my side", mentions: [owner.userId] });
  await owner.call("comments.create", { itemId: item.id, body: "Thanks", mentions: [x.userId] });
  const uploadId = randomUUID();
  const bytes = new TextEncoder().encode("Name\nOne\n");
  await testStorage.put(importKey(uploadId), bytes, bytes.length);
  await x.via("ui").call("import.upload", { uploadId, fileName: "list.csv", size: bytes.length });
  await x.via("ui").call("tokens.create", { name: "x's token" });
  const inviteId = randomUUID();
  await db.insert(invitation).values({ id: inviteId, organizationId: owner.accountId, email: "new@team.test", role: "member", expiresAt: later, inviterId: x.userId });
  return { owner, x, laterOwnerId, form, rule, item, comment, uploadId, inviteId };
}

test("deleteUser refuses while the person is a team's only owner, naming the teams", async () => {
  const solo = await createTestAccount();
  await db.update(organization).set({ name: "Solo Co" }).where(eq(organization.id, solo.accountId));
  await expect(deleteUser(deps, solo.userId)).rejects.toMatchObject({
    code: "conflict", message: "You're the only owner of Solo Co. Make someone else an owner, or delete the team first.",
  });
  // An only owner with teammates is still the only owner.
  await addMember(solo.accountId, "admin");
  await expect(deleteUser(deps, solo.userId)).rejects.toMatchObject({ code: "conflict" });
  expect(await db.select().from(user).where(eq(user.id, solo.userId))).toHaveLength(1);
  await expect(deleteUser(deps, randomUUID())).rejects.toMatchObject({ code: "not_found" });
});

test("deleteUser keeps a shared team's forms, rules, imports, invitations and comments, and leaves no sign-in data", async () => {
  const s = await sharedTeam();
  const xTeam = await createTestAccount();
  // x owns a second team together with someone older there.
  await db.insert(member).values({ id: randomUUID(), organizationId: xTeam.accountId, userId: s.x.userId, role: "owner", createdAt: new Date() });
  await signInData(s.x.userId, s.owner.accountId, s.x.userId);
  // An app x registered that someone else also uses: it stays, without an owner.
  const shared = await signInData(s.x.userId, s.owner.accountId, s.x.userId);
  await signInData(s.owner.userId, s.owner.accountId).then(async () => {
    const now = new Date();
    await db.insert(oauthConsent).values({ id: randomUUID(), clientId: shared, userId: s.owner.userId, referenceId: s.owner.accountId, scopes: ["openid"], createdAt: now, updatedAt: now });
  });
  const teamCols = await teamColumns();
  const before = await countBy(teamCols, s.owner.accountId);

  await deleteUser(deps, s.x.userId);

  expect(await db.select().from(user).where(eq(user.id, s.x.userId))).toHaveLength(0);
  // Nothing anywhere still points at the person: sessions, accounts, tokens, consents, calendar, prefs, notifications.
  const left = await countBy(await userColumns(), s.x.userId);
  expect(Object.entries(left).filter(([, n]) => n > 0)).toEqual([]);
  expect(await db.select().from(session).where(eq(session.userId, s.x.userId))).toHaveLength(0);

  // What x made in the shared team now belongs to its oldest other owner.
  const [form] = await db.select().from(forms).where(eq(forms.id, s.form.id));
  const [rule] = await db.select().from(automations).where(eq(automations.id, s.rule.id));
  const [job] = await db.select().from(importJobs).where(eq(importJobs.id, s.uploadId));
  const [invite] = await db.select().from(invitation).where(eq(invitation.id, s.inviteId));
  expect([form?.createdBy, rule?.createdBy, job?.createdBy, invite?.inviterId]).toEqual(Array(4).fill(s.owner.userId));
  expect(await testStorage.exists(importKey(s.uploadId))).toBe(true);
  // Comments keep their words with no author.
  const listed = await s.owner.call("comments.list", { itemId: s.item.id });
  expect(listed.comments.map((c) => [c.body, c.authorId])).toEqual([["Done on my side", null], ["Thanks", s.owner.userId]]);
  expect((await db.select().from(comments).where(eq(comments.id, s.comment.id)))).toHaveLength(1);

  // The team lost only x's own rows: their membership, tokens, prefs and the notifications sent to them.
  const after = await countBy(teamCols, s.owner.accountId);
  const changed = Object.fromEntries(Object.entries(after).filter(([k, n]) => before[k] !== n).map(([k, n]) => [k, before[k]! - n]));
  expect(changed).toEqual({
    "api_tokens.account_id": 1, "calendar_syncs.account_id": 1, "member.organization_id": 1, "notifications.account_id": 1,
    "oauth_access_token.reference_id": 2, "oauth_consent.reference_id": 2, "oauth_refresh_token.reference_id": 2,
    "session.active_organization_id": 2, "user_prefs.account_id": 1,
  });
  // The other team x was in keeps its owner and its other member's sign-in.
  expect(await db.select().from(member).where(eq(member.organizationId, xTeam.accountId))).toHaveLength(1);
  expect((await db.select().from(oauthClient).where(eq(oauthClient.clientId, shared))).map((c) => c.userId)).toEqual([null]);
  expect(await db.select().from(oauthConsent).where(eq(oauthConsent.clientId, shared))).toHaveLength(1);
});

test("deleteUser hands rows over in a team the person has left", async () => {
  const s = await sharedTeam();
  await db.delete(member).where(eq(member.userId, s.x.userId));
  await deleteUser(deps, s.x.userId);
  const [form] = await db.select().from(forms).where(eq(forms.id, s.form.id));
  expect(form?.createdBy).toBe(s.owner.userId);
});

test("two owners deleting their accounts at once: one goes, the other is now the only owner and is refused", async () => {
  const [first, second] = [await insertUser(), await insertUser()];
  const accountId = await insertAccount(first);
  await db.insert(member).values({ id: randomUUID(), organizationId: accountId, userId: second, role: "owner", createdAt: new Date() });
  const results = await Promise.allSettled([deleteUser({ db }, first), deleteUser({ db }, second)]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "conflict" } });
  expect(await db.select().from(member).where(eq(member.organizationId, accountId))).toHaveLength(1);
});
