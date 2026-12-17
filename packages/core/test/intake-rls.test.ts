import { randomBytes, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import type { Tx } from "../src/db/client.ts";
import { automations, emailSends } from "../src/db/schema/automations.ts";
import { formSubmissions, formUploadStarts, forms } from "../src/db/schema/forms.ts";
import { boards, workspaces } from "../src/db/schema/work.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

async function seed() {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  const [ws] = await db.insert(workspaces).values({ position: 1, accountId, name: "Sales" }).returning();
  const [board] = await db.insert(boards).values({ accountId, workspaceId: ws!.id, name: "Demo Request", position: 1 }).returning();
  const token = randomBytes(24).toString("base64url");
  const [form] = await db.insert(forms).values({
    accountId, boardId: board!.id, token, title: "Demo Request", questions: [{ columnId: "name", label: "Name", required: true }],
    afterSubmit: { type: "message", text: "Thanks" }, createdBy: userId,
    draft: { title: "Demo Request", intro: "", questions: [{ columnId: "name", label: "Name", required: true }], design: { accent: "blue", band: true }, groupId: null, afterSubmit: { text: "Thanks" }, access: "public" },
  }).returning();
  const [rule] = await db.insert(automations).values({
    accountId, boardId: board!.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "hi" }], webhookSecret: "s", createdBy: userId,
  }).returning();
  return { userId, accountId, boardId: board!.id, formId: form!.id, token, ruleId: rule!.id };
}

/** tuesday_app with no team set: what a public form page sees before it knows the team. */
const asApp = <T>(fn: (tx: Tx) => Promise<T>) => db.transaction(async (tx) => {
  await tx.execute(sql`set local role tuesday_app`);
  return fn(tx);
});
const byToken = (token: string) => asApp(async (tx) => (await tx.execute(sql`select * from tuesday_form_by_token(${token}::text)`)).rows);

test("each intake table hides other teams' rows and refuses writes for them", async () => {
  const a = await seed();
  const b = await seed();
  await db.insert(formSubmissions).values({ accountId: a.accountId, formId: a.formId, ipHash: "h" });
  await db.insert(formUploadStarts).values({ accountId: a.accountId, formId: a.formId, ipHash: "h" });
  await db.insert(emailSends).values({ accountId: a.accountId, automationId: a.ruleId, jobId: randomUUID(), userId: a.userId });
  for (const table of [forms, formSubmissions, formUploadStarts, emailSends]) {
    expect(await withAccount(db, b.accountId, (tx) => tx.select().from(table).where(eq(table.accountId, a.accountId)))).toEqual([]);
    expect(await withAccount(db, a.accountId, (tx) => tx.select().from(table).where(eq(table.accountId, a.accountId)))).toHaveLength(1);
  }
  await expect(withAccount(db, a.accountId, (tx) => tx.insert(formSubmissions).values({ accountId: b.accountId, formId: b.formId, ipHash: "x" })))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
  await expect(withAccount(db, a.accountId, (tx) => tx.insert(formUploadStarts).values({ accountId: b.accountId, formId: b.formId, ipHash: "x" })))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
});

test("tuesday_form_by_token finds a form without a team, returning only its id and account id", async () => {
  const a = await seed();
  // Without a team, row-level security shows tuesday_app no forms at all; the function is the only way across.
  expect(await asApp((tx) => tx.select().from(forms))).toEqual([]);
  expect(await byToken(a.token)).toEqual([{ id: a.formId, account_id: a.accountId }]);
  expect(await byToken("not-a-real-token-at-all-000000000")).toEqual([]);
  await db.update(boards).set({ deletedAt: new Date() }).where(eq(boards.id, a.boardId));
  expect(await byToken(a.token)).toEqual([]);
});

test("only tuesday_app may execute tuesday_form_by_token", async () => {
  const rows = (await db.execute(sql`
    select has_function_privilege('public', 'tuesday_form_by_token(text)', 'execute') as public_lookup,
           has_function_privilege('tuesday_app', 'tuesday_form_by_token(text)', 'execute') as app_lookup`)).rows;
  expect(rows).toEqual([{ public_lookup: false, app_lookup: true }]);
});

test("form tokens are unique", async () => {
  const a = await seed();
  await expect(db.insert(forms).values({
    accountId: a.accountId, boardId: a.boardId, token: a.token, title: "Copy", questions: [], afterSubmit: { type: "message", text: "x" }, createdBy: a.userId,
    draft: { title: "Copy", intro: "", questions: [], design: { accent: "blue", band: true }, groupId: null, afterSubmit: { text: "Thanks" }, access: "public" },
  })).rejects.toMatchObject({ cause: { message: expect.stringMatching(/forms_token_idx/) } });
});
