import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { member } from "../src/db/schema/auth.ts";
import { boards, groups, items, workspaces } from "../src/db/schema/work.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

async function asAccount<T>(accountId: string, fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.account_id', ${accountId}, true)`);
    await tx.execute(sql`set local role tuesday_app`);
    return fn(tx);
  });
}

test("row-level security hides other accounts' rows", async () => {
  const a = await insertAccount(await insertUser());
  const b = await insertAccount(await insertUser());
  await asAccount(a, (tx) => tx.insert(workspaces).values({ position: 1, accountId: a, name: "A space" }));

  const seenByB = await asAccount(b, (tx) => tx.select().from(workspaces));
  expect(seenByB.find((w) => w.accountId === a)).toBeUndefined();

  const seenByA = await asAccount(a, (tx) => tx.select().from(workspaces));
  expect(seenByA.map((w) => w.name)).toContain("A space");
});

test("row-level security blocks writing rows for another account", async () => {
  const a = await insertAccount(await insertUser());
  const b = await insertAccount(await insertUser());
  await expect(
    asAccount(a, (tx) => tx.insert(workspaces).values({ position: 1, accountId: b, name: "sneaky" })),
  // drizzle-orm wraps driver errors in DrizzleQueryError; Postgres's own message is on `cause`.
  ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
});

const permissionDenied = { cause: { message: expect.stringMatching(/permission denied/) } };

test("tuesday_app cannot read Better Auth secrets", async () => {
  const a = await insertAccount(await insertUser());
  await expect(asAccount(a, (tx) => tx.execute(sql`select * from "session"`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`select * from "account"`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`select * from "verification"`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`select email_verified from "user"`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`select * from "user"`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`update "user" set email = 'x' where false`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`delete from "member" where false`))).rejects.toMatchObject(permissionDenied);
});

test("tuesday_app can read what actions need from Better Auth tables", async () => {
  const a = await insertAccount(await insertUser());
  await asAccount(a, async (tx) => {
    await tx.execute(sql`select id, name, email from "user" limit 1`);
    await tx.execute(sql`select * from "member" limit 1`);
    await tx.execute(sql`select * from "organization" limit 1`);
  });
});

test("tuesday_app can rename a team but change nothing else on it", async () => {
  const a = await insertAccount(await insertUser());
  await asAccount(a, (tx) => tx.execute(sql`update "organization" set name = 'Renamed' where id = ${a}`));
  await expect(asAccount(a, (tx) => tx.execute(sql`update "organization" set slug = 'x' where false`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`delete from "organization" where false`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`update "member" set role = 'owner' where false`))).rejects.toMatchObject(permissionDenied);
});

test("tuesday_app can change a person's name but nothing else on the user table", async () => {
  const u = await insertUser();
  const a = await insertAccount(u);
  await asAccount(a, (tx) => tx.execute(sql`update "user" set name = 'Renamed', updated_at = now() where id = ${u}`));
  await expect(asAccount(a, (tx) => tx.execute(sql`update "user" set email = 'x' where false`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`update "user" set email_verified = true where false`))).rejects.toMatchObject(permissionDenied);
  await expect(asAccount(a, (tx) => tx.execute(sql`delete from "user" where false`))).rejects.toMatchObject(permissionDenied);
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** My Work and Inbox tenant tables, each with the SQL that inserts one row into it. */
const myWorkTables = {
  notifications: (accountId: string, userId: string, itemId: string) =>
    sql`insert into notifications (account_id, user_id, kind, item_id) values (${accountId}, ${userId}, 'mention', ${itemId})`,
  my_work_items: (accountId: string, userId: string, itemId: string) =>
    sql`insert into my_work_items (account_id, user_id, item_id) values (${accountId}, ${userId}, ${itemId})`,
  my_work_days: (accountId: string, userId: string) =>
    sql`insert into my_work_days (account_id, user_id, day) values (${accountId}, ${userId}, '2026-11-14')`,
  user_prefs: (accountId: string, userId: string) =>
    sql`insert into user_prefs (account_id, user_id) values (${accountId}, ${userId})`,
  account_settings: (accountId: string) =>
    sql`insert into account_settings (account_id) values (${accountId})`,
};
const myWorkTableNames = Object.keys(myWorkTables) as (keyof typeof myWorkTables)[];

async function insertItem(tx: Tx, accountId: string) {
  const [ws] = await tx.insert(workspaces).values({ position: 1, accountId, name: "W" }).returning();
  const [board] = await tx.insert(boards).values({ accountId, workspaceId: ws!.id, name: "B", position: 1 }).returning();
  const [group] = await tx.insert(groups).values({ accountId, boardId: board!.id, name: "G", position: 1 }).returning();
  const [item] = await tx.insert(items).values({ accountId, boardId: board!.id, groupId: group!.id, name: "I", position: 1 }).returning();
  return item!.id;
}

test.each(myWorkTableNames)("row-level security hides other accounts' %s rows", async (table) => {
  const userA = await insertUser();
  const a = await insertAccount(userA);
  const b = await insertAccount(await insertUser());
  await asAccount(a, async (tx) => tx.execute(myWorkTables[table](a, userA, await insertItem(tx, a))));

  const countOfA = (viewer: string) => asAccount(viewer, async (tx) => {
    const res = await tx.execute(sql`select count(*)::int as n from ${sql.identifier(table)} where account_id = ${a}`);
    return (res.rows[0] as { n: number }).n;
  });
  expect(await countOfA(b)).toBe(0);
  expect(await countOfA(a)).toBe(1);
});

test.each(myWorkTableNames)("row-level security blocks writing %s rows for another account", async (table) => {
  const a = await insertAccount(await insertUser());
  const userB = await insertUser();
  const b = await insertAccount(userB);
  await expect(
    asAccount(a, async (tx) => tx.execute(myWorkTables[table](b, userB, await insertItem(tx, a)))),
  ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
});

test("the same user can save a my_work_days row for the same day in two accounts", async () => {
  const userId = await insertUser();
  const a = await insertAccount(userId);
  const b = await insertAccount(await insertUser());
  await db.insert(member).values({ id: randomUUID(), organizationId: b, userId, role: "member", createdAt: new Date() });

  await asAccount(a, (tx) => tx.execute(myWorkTables.my_work_days(a, userId)));
  await asAccount(b, (tx) => tx.execute(myWorkTables.my_work_days(b, userId)));

  const seenByB = await asAccount(b, (tx) => tx.execute(sql`select account_id from my_work_days where user_id = ${userId}`));
  expect(seenByB.rows).toEqual([{ account_id: b }]);
});

async function insertWorkspace(tx: Tx, accountId: string) {
  const [ws] = await tx.insert(workspaces).values({ position: 1, accountId, name: "W" }).returning();
  return ws!.id;
}

/** Docs, files and import tenant tables, each with the SQL that inserts one row into it. */
const docsTables = {
  folders: (accountId: string, _userId: string, workspaceId: string) =>
    sql`insert into folders (account_id, workspace_id, name, position) values (${accountId}, ${workspaceId}, 'F', 1)`,
  docs: (accountId: string, _userId: string, workspaceId: string) =>
    sql`insert into docs (account_id, workspace_id, title) values (${accountId}, ${workspaceId}, 'D')`,
  files: (accountId: string, _userId: string, workspaceId: string) => {
    const id = randomUUID();
    return sql`insert into files (id, account_id, workspace_id, name, mime, size, storage_key)
      values (${id}, ${accountId}, ${workspaceId}, 'f.txt', 'text/plain', 1, ${`files/${id}`})`;
  },
  import_jobs: (accountId: string, userId: string) =>
    sql`insert into import_jobs (id, account_id, created_by, source, status) values (${randomUUID()}, ${accountId}, ${userId}, 'description', 'previewed')`,
};
const docsTableNames = Object.keys(docsTables) as (keyof typeof docsTables)[];

test.each(docsTableNames)("row-level security hides other accounts' %s rows", async (table) => {
  const userA = await insertUser();
  const a = await insertAccount(userA);
  const b = await insertAccount(await insertUser());
  await asAccount(a, async (tx) => tx.execute(docsTables[table](a, userA, await insertWorkspace(tx, a))));

  const countOfA = (viewer: string) => asAccount(viewer, async (tx) => {
    const res = await tx.execute(sql`select count(*)::int as n from ${sql.identifier(table)} where account_id = ${a}`);
    return (res.rows[0] as { n: number }).n;
  });
  expect(await countOfA(b)).toBe(0);
  expect(await countOfA(a)).toBe(1);
});

test.each(docsTableNames)("row-level security blocks writing %s rows for another account", async (table) => {
  const a = await insertAccount(await insertUser());
  const userB = await insertUser();
  const b = await insertAccount(userB);
  await expect(
    asAccount(a, async (tx) => tx.execute(docsTables[table](b, userB, await insertWorkspace(tx, a)))),
  ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
});

test("a file sits in at most one place", async () => {
  const userA = await insertUser();
  const a = await insertAccount(userA);
  await expect(asAccount(a, async (tx) => {
    const workspaceId = await insertWorkspace(tx, a);
    const folder = await tx.execute(sql`insert into folders (account_id, workspace_id, name, position) values (${a}, ${workspaceId}, 'F', 1) returning id`);
    const doc = await tx.execute(sql`insert into docs (account_id, workspace_id, title) values (${a}, ${workspaceId}, 'D') returning id`);
    const id = randomUUID();
    await tx.execute(sql`insert into files (id, account_id, workspace_id, folder_id, doc_id, name, mime, size, storage_key)
      values (${id}, ${a}, ${workspaceId}, ${(folder.rows[0] as { id: string }).id}, ${(doc.rows[0] as { id: string }).id}, 'f', 'text/plain', 1, ${`files/${id}`})`);
  })).rejects.toMatchObject({ cause: { message: expect.stringMatching(/files_one_place/) } });
});
