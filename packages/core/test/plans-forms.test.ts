import { expect, test } from "vitest";
import { teamPlans } from "../src/db/schema/plans.ts";
import { publicForm } from "../src/forms/public.ts";
import { signFormStart } from "../src/forms/spam.ts";
import { type SubmitDeps, type SubmitMeta, submitForm } from "../src/forms/submit.ts";
import { admitFormUpload } from "../src/forms/upload-limit.ts";
import { bus, createTestAccount, db, testStorage } from "./helpers.ts";

const SECRET = "plans-form-secret";
const DAY = 86_400_000;
type Row = Omit<typeof teamPlans.$inferInsert, "accountId">;
const setPlan = (accountId: string, row: Row) =>
  db.insert(teamPlans).values({ accountId, ...row }).onConflictDoUpdate({ target: teamPlans.accountId, set: row });
const TRIAL_OVER: Row = { status: "trial", trialEndsAt: new Date(Date.now() - DAY) };
const READ_ONLY: Row = { status: "active", plan: "team", paidUntil: new Date(Date.now() - 20 * DAY) };
const GRACE: Row = { status: "active", plan: "team", paidUntil: new Date(Date.now() - 3 * DAY) };

/** A published form with one required question, the name. */
async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Demo Request" });
  const form = await a.call("forms.create", { boardId: board.id, title: "Demo Request", questions: [{ columnId: "name", label: "Company", required: true }] });
  await a.call("forms.publish", { formId: form.id });
  const meta: SubmitMeta = { ip: "203.0.113.7", honeypot: "", started: signFormStart(SECRET, form.token, new Date(Date.now() - 5000)), turnstileToken: null, session: null };
  const deps = (plans?: "cloud"): SubmitDeps => ({ db, bus, storage: testStorage, formSecret: SECRET, ...(plans ? { plans } : {}) });
  const submit = (plans?: "cloud") => submitForm(deps(plans), form.token, { name: "Acme" }, [], meta);
  const items = async () => (await a.call("items.list", { boardId: board.id })).items.map((i) => i.name);
  return { a, form, submit, items };
}

test("a form of a team that is not working is closed: the page, a submission and an upload", async () => {
  for (const row of [TRIAL_OVER, READ_ONLY]) {
    const { a, form, submit, items } = await setup();
    await setPlan(a.accountId, row);
    expect(await publicForm(db, form.token, null, { plans: "cloud" })).toEqual({ status: "unavailable" });
    expect(await submit("cloud")).toEqual({ ok: false, reason: "unavailable" });
    expect(await admitFormUpload({ db, formSecret: SECRET, plans: "cloud" }, form.token, "203.0.113.7")).toBe("unavailable");
    expect(await items()).toEqual([]);
  }
});

test("a form of a team without a plan record is closed too", async () => {
  const { form } = await setup();
  expect(await publicForm(db, form.token, null, { plans: "cloud" })).toEqual({ status: "unavailable" });
});

test("a team in grace keeps its forms open", async () => {
  const { a, form, submit, items } = await setup();
  await setPlan(a.accountId, GRACE);
  expect(await publicForm(db, form.token, null, { plans: "cloud" })).toMatchObject({ status: "ok", form: { title: "Demo Request" } });
  expect(await admitFormUpload({ db, formSecret: SECRET, plans: "cloud" }, form.token, "203.0.113.7")).toBe("ok");
  expect(await submit("cloud")).toMatchObject({ ok: true });
  expect(await items()).toEqual(["Acme"]);
});

test("with plans off, a locked row leaves the form open", async () => {
  const { a, form, submit, items } = await setup();
  await setPlan(a.accountId, TRIAL_OVER);
  expect(await publicForm(db, form.token, null)).toMatchObject({ status: "ok" });
  expect(await admitFormUpload({ db, formSecret: SECRET }, form.token, "203.0.113.7")).toBe("ok");
  expect(await submit()).toMatchObject({ ok: true });
  expect(await items()).toEqual(["Acme"]);
});
