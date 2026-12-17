import { expect, test } from "vitest";
import { actions } from "../src/actions/index.ts";
import { teamPlans } from "../src/db/schema/plans.ts";
import { type RunDeps, runAction } from "../src/runtime/run.ts";
import { TuesdayError } from "../src/runtime/errors.ts";
import { bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const inDays = (n: number) => new Date(Date.now() + n * DAY);

type Row = Omit<typeof teamPlans.$inferInsert, "accountId">;
/** Plan rows are written through the owner connection, as the plan commands do. */
const setPlan = (accountId: string, row: Row) =>
  db.insert(teamPlans).values({ accountId, ...row }).onConflictDoUpdate({ target: teamPlans.accountId, set: row });

const TRIAL_OVER: Row = { status: "trial", trialEndsAt: daysAgo(1) };
const READ_ONLY: Row = { status: "active", plan: "team", paidUntil: daysAgo(20) };
const GRACE: Row = { status: "active", plan: "team", paidUntil: daysAgo(3) };
const PAID_LOCKED: Row = { status: "active", plan: "team", paidUntil: daysAgo(200) };
const WORKING: Row = { status: "active", plan: "team", paidUntil: inDays(30) };

/** Calls an action the way the web app would on Tuesday Cloud. */
const cloud = (a: TestAccount, extra: Partial<RunDeps> = {}) => (name: string, input: unknown) =>
  runAction({ db, bus, plans: "cloud", appUrl: "https://tuesday.test", ...extra }, { name, input, accountId: a.accountId, actor: a.actor });

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  return { a, ws, board };
}

const TRIAL_MESSAGE = "This team's trial has ended. An admin can choose a plan at https://tuesday.test/plan.";
const READ_ONLY_MESSAGE = "This team's plan has ended, so it can be read but not changed. An admin can renew it at https://tuesday.test/plan.";

test("a team whose trial ended is refused reads and writes, but may see its plan", async () => {
  const { a, board } = await setup();
  await setPlan(a.accountId, TRIAL_OVER);
  const run = cloud(a);
  await expect(run("boards.list", {})).rejects.toMatchObject({ code: "plan_required", message: TRIAL_MESSAGE });
  await expect(run("items.create", { boardId: board.id, name: "No" })).rejects.toMatchObject({ code: "plan_required", message: TRIAL_MESSAGE });
  expect(await run("plan.get", {})).toMatchObject({ state: "locked", status: "trial" });
});

test("without an app address the message leaves out where", async () => {
  const { a } = await setup();
  await setPlan(a.accountId, TRIAL_OVER);
  await expect(cloud(a, { appUrl: undefined })("boards.list", {})).rejects.toMatchObject({
    code: "plan_required", message: "This team's trial has ended. An admin can choose a plan.",
  });
});

test("a team past its grace may read but not change anything", async () => {
  const { a, ws, board } = await setup();
  await setPlan(a.accountId, READ_ONLY);
  const run = cloud(a);
  expect(await run("boards.list", { workspaceId: ws.id })).toMatchObject({ boards: [{ id: board.id }] });
  await expect(run("items.create", { boardId: board.id, name: "No" })).rejects.toMatchObject({ code: "plan_required", message: READ_ONLY_MESSAGE });
  await expect(run("boards.delete", { boardId: board.id })).rejects.toMatchObject({ code: "plan_required" });
});

test("a paid team whose read-only time ended is locked, with a plan message", async () => {
  const { a } = await setup();
  await setPlan(a.accountId, PAID_LOCKED);
  await expect(cloud(a)("boards.list", {})).rejects.toMatchObject({
    code: "plan_required", message: "This team's plan has ended. An admin can renew it at https://tuesday.test/plan.",
  });
});

test("grace and a working plan change nothing; another team is unaffected", async () => {
  const { a, board } = await setup();
  const other = await setup();
  await setPlan(a.accountId, GRACE);
  await setPlan(other.a.accountId, TRIAL_OVER);
  expect(await cloud(a)("items.create", { boardId: board.id, name: "Yes" })).toMatchObject({ name: "Yes" });
  await setPlan(a.accountId, WORKING);
  expect(await cloud(a)("items.create", { boardId: board.id, name: "Also" })).toMatchObject({ name: "Also" });
  await expect(cloud(other.a)("boards.list", {})).rejects.toMatchObject({ code: "plan_required" });
});

test("a team with no plan record counts as locked", async () => {
  const { a } = await setup();
  await expect(cloud(a)("boards.list", {})).rejects.toMatchObject({ code: "plan_required" });
});

test("with plans off, a locked row changes nothing", async () => {
  const { a, ws, board } = await setup();
  await setPlan(a.accountId, TRIAL_OVER);
  const off = (name: string, input: unknown) => runAction({ db, bus }, { name, input, accountId: a.accountId, actor: a.actor });
  expect(await off("items.create", { boardId: board.id, name: "Fine" })).toMatchObject({ name: "Fine" });
  expect(await cloud(a, { plans: "off" })("boards.list", { workspaceId: ws.id })).toMatchObject({ boards: [{ id: board.id }] });
});

test("an unknown action is still not found, and the lock comes before input errors", async () => {
  const { a } = await setup();
  await setPlan(a.accountId, TRIAL_OVER);
  await expect(cloud(a)("nope.nothing", {})).rejects.toMatchObject({ code: "not_found", message: "Unknown action: nope.nothing" });
  await expect(cloud(a)("items.create", { nonsense: true })).rejects.toMatchObject({ code: "plan_required" });
});

test("every action but plan.get is refused for a locked team", async () => {
  const { a } = await setup();
  await setPlan(a.accountId, TRIAL_OVER);
  const run = cloud(a);
  const names = Object.keys(actions);
  expect(names.length).toBeGreaterThan(50);
  for (const name of names) {
    if (name === "plan.get") continue;
    const err = await run(name, {}).then(() => null, (e: unknown) => e);
    expect(err instanceof TuesdayError ? `${name}: ${err.code}` : `${name}: ${String(err)}`).toBe(`${name}: plan_required`);
  }
});

test("a read-only team is refused every action that changes something, and no read", async () => {
  const { a } = await setup();
  await setPlan(a.accountId, READ_ONLY);
  const run = cloud(a);
  for (const [name, action] of Object.entries(actions)) {
    const err = await run(name, {}).then(() => null, (e: unknown) => e);
    const code = err instanceof TuesdayError ? err.code : null;
    if (action.kind === "read") expect(`${name}: ${code}`).not.toBe(`${name}: plan_required`);
    else expect(`${name}: ${code}`).toBe(`${name}: plan_required`);
  }
});
