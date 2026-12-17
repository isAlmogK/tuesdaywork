import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import { activity, workspaces } from "../src/db/schema/work.ts";
import { defineAction } from "../src/runtime/define.ts";
import { TuesdayError } from "../src/runtime/errors.ts";
import { createEventBus } from "../src/runtime/events.ts";
import { roleFromMemberRole, runAction } from "../src/runtime/run.ts";
import { createTestAccount, db } from "./helpers.ts";

const makeSpace = defineAction({
  name: "test.makeSpace",
  description: "test",
  input: z.object({ name: z.string().min(1) }),
  output: z.object({ id: z.string(), name: z.string() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const [row] = await ctx.tx.insert(workspaces).values({ position: 1, accountId: ctx.accountId, name: input.name }).returning();
    await ctx.log({ action: "test.makeSpace", targetType: "workspace", targetId: row!.id, after: { name: input.name } });
    ctx.emit("workspace.created", { workspaceId: row!.id });
    return { id: row!.id, name: row!.name };
  },
});

const adminOnly = defineAction({
  name: "test.adminOnly", description: "test", input: z.object({}), output: z.object({ ok: z.boolean() }),
  kind: "read", role: "admin", async run() { return { ok: true }; },
});

const failing = defineAction({
  name: "test.failing", description: "test", input: z.object({}), output: z.object({}),
  kind: "write", role: "member",
  async run(ctx) {
    await ctx.tx.insert(workspaces).values({ position: 1, accountId: ctx.accountId, name: "rolled back" });
    ctx.emit("never.sent", {});
    throw new TuesdayError("conflict", "boom");
  },
});

const registry = { [makeSpace.name]: makeSpace, [adminOnly.name]: adminOnly, [failing.name]: failing };

test("runs an action, logs activity and emits events after commit", async () => {
  const acct = await createTestAccount();
  const bus = createEventBus();
  const seen = vi.fn();
  // Listener errors are swallowed by the bus, so record what a separate connection sees and assert below.
  const visibleOutsideTx: number[] = [];
  bus.on(async (event) => {
    seen(event);
    const id = (event.payload as { workspaceId: string }).workspaceId;
    visibleOutsideTx.push((await db.select().from(workspaces).where(eq(workspaces.id, id))).length);
  });
  const out = (await runAction({ db, bus, registry }, { name: "test.makeSpace", input: { name: "Ops" }, accountId: acct.accountId, actor: acct.actor })) as { id: string };
  expect(out.id).toBeTruthy();
  expect(seen).toHaveBeenCalledWith(expect.objectContaining({ type: "workspace.created", accountId: acct.accountId }));
  // The row is committed by the time the event fires: a query outside the action's transaction sees it.
  expect(visibleOutsideTx).toEqual([1]);
  const log = await db.select().from(activity).where(eq(activity.targetId, out.id));
  expect(log[0]).toMatchObject({ action: "test.makeSpace", via: "api", actorId: acct.userId });
});

test("rejects invalid input with code invalid", async () => {
  const acct = await createTestAccount();
  await expect(runAction({ db, bus: createEventBus(), registry }, { name: "test.makeSpace", input: { name: "" }, accountId: acct.accountId, actor: acct.actor }))
    .rejects.toMatchObject({ code: "invalid" });
});

test("rejects unknown actions with not_found", async () => {
  const acct = await createTestAccount();
  await expect(runAction({ db, bus: createEventBus(), registry }, { name: "nope", input: {}, accountId: acct.accountId, actor: acct.actor }))
    .rejects.toMatchObject({ code: "not_found" });
});

test("inherited object keys are unknown actions, not crashes", async () => {
  const acct = await createTestAccount();
  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    await expect(runAction({ db, bus: createEventBus(), registry }, { name, input: {}, accountId: acct.accountId, actor: acct.actor }))
      .rejects.toMatchObject({ code: "not_found" });
  }
});

test("members cannot run admin actions", async () => {
  const acct = await createTestAccount("member");
  await expect(runAction({ db, bus: createEventBus(), registry }, { name: "test.adminOnly", input: {}, accountId: acct.accountId, actor: acct.actor }))
    .rejects.toMatchObject({ code: "forbidden" });
});

test("a failing action rolls back and emits nothing", async () => {
  const acct = await createTestAccount();
  const bus = createEventBus();
  const seen = vi.fn();
  bus.on(seen);
  await expect(runAction({ db, bus, registry }, { name: "test.failing", input: {}, accountId: acct.accountId, actor: acct.actor }))
    .rejects.toMatchObject({ code: "conflict" });
  const rows = await db.select().from(workspaces).where(eq(workspaces.accountId, acct.accountId));
  expect(rows).toHaveLength(0);
  expect(seen).not.toHaveBeenCalled();
});

test("maps Better Auth roles to Tuesday roles", () => {
  expect(roleFromMemberRole("owner")).toBe("admin");
  expect(roleFromMemberRole("admin")).toBe("admin");
  expect(roleFromMemberRole("member")).toBe("member");
});

const inner = defineAction({
  name: "test.inner", description: "test", input: z.object({ name: z.string() }), output: z.object({ id: z.string() }),
  kind: "write", role: "member",
  async run(ctx, input) {
    const [row] = await ctx.tx.insert(workspaces).values({ position: 1, accountId: ctx.accountId, name: input.name }).returning();
    return { id: row!.id };
  },
});

const outer = defineAction({
  name: "test.outer", description: "test", input: z.object({}), output: z.object({}),
  kind: "write", role: "member",
  async run(ctx) {
    await ctx.call("test.inner", { name: "committed on its own" });
    await ctx.progress({ progress: 1, total: 2, message: "Halfway" });
    throw new TuesdayError("conflict", "outer fails after the inner call");
  },
});

const nested = { [inner.name]: inner, [outer.name]: outer };

test("ctx.call runs another action in its own transaction, so its writes survive the caller's failure", async () => {
  const acct = await createTestAccount();
  const seen: unknown[] = [];
  await expect(runAction({ db, bus: createEventBus(), registry: nested }, { name: "test.outer", input: {}, accountId: acct.accountId, actor: acct.actor }, {
    onProgress: async (p) => void seen.push(p),
  })).rejects.toMatchObject({ code: "conflict" });
  const rows = await db.select().from(workspaces).where(eq(workspaces.accountId, acct.accountId));
  expect(rows.map((r) => r.name)).toEqual(["committed on its own"]);
  expect(seen).toEqual([{ progress: 1, total: 2, message: "Halfway" }]);
});

test("ctx.progress is a no-op without a listener, and a failing listener doesn't fail the action", async () => {
  const acct = await createTestAccount();
  const run = (onProgress?: () => Promise<void>) =>
    runAction({ db, bus: createEventBus(), registry: nested }, { name: "test.outer", input: {}, accountId: acct.accountId, actor: acct.actor }, { onProgress });
  await expect(run()).rejects.toMatchObject({ code: "conflict" });
  await expect(run(async () => { throw new Error("client went away"); })).rejects.toMatchObject({ code: "conflict" });
});

const uiOnlyForForms = defineAction({
  name: "test.uiOnlyForForms", description: "test", uiOnly: "Only in the web app.", alsoVia: ["form"],
  input: z.object({}), output: z.object({ ok: z.boolean() }), kind: "read", role: "member", async run() { return { ok: true }; },
});
const seesMail = defineAction({
  name: "test.seesMail", description: "test", input: z.object({}), output: z.object({ mail: z.boolean() }), kind: "read", role: "member",
  async run(ctx) { return { mail: ctx.mail !== undefined }; },
});

test("a uiOnly action with alsoVia runs for those in-process callers and no one else", async () => {
  const a = await createTestAccount();
  const registry = { [uiOnlyForForms.name]: uiOnlyForForms };
  const run = (via: "form" | "ui" | "api") =>
    runAction({ db, bus: createEventBus(), registry }, { name: "test.uiOnlyForForms", input: {}, accountId: a.accountId, actor: { ...a.actor, via } });
  await expect(run("form")).resolves.toEqual({ ok: true });
  await expect(run("ui")).resolves.toEqual({ ok: true });
  await expect(run("api")).rejects.toMatchObject({ code: "forbidden", message: "Only in the web app." });
});

test("actions see the injected mailer", async () => {
  const a = await createTestAccount();
  const registry = { [seesMail.name]: seesMail };
  const call = (mail?: { send(): Promise<void> }) =>
    runAction({ db, bus: createEventBus(), registry, ...(mail ? { mail } : {}) }, { name: "test.seesMail", input: {}, accountId: a.accountId, actor: a.actor });
  expect(await call()).toEqual({ mail: false });
  expect(await call({ send: async () => undefined })).toEqual({ mail: true });
});

test("an item made through a form logs via form, and its item.created event names the form", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Demo Request" });
  const bus = createEventBus();
  const created: Record<string, unknown>[] = [];
  bus.on((e) => {
    if (e.type === "item.created") created.push(e.payload);
  });
  const formId = randomUUID();
  const viaForm = (await runAction({ db, bus }, {
    name: "items.create", input: { boardId: board.id, name: "Acme" }, accountId: a.accountId, actor: { ...a.actor, via: "form", formId },
  })) as { id: string };
  const byHand = (await runAction({ db, bus }, { name: "items.create", input: { boardId: board.id, name: "Typed in" }, accountId: a.accountId, actor: a.actor })) as { id: string };
  expect(created).toEqual([expect.objectContaining({ itemId: viaForm.id, formId }), expect.not.objectContaining({ formId: expect.anything() })]);
  expect(created[1]).toMatchObject({ itemId: byHand.id });
  const [entry] = await db.select().from(activity).where(eq(activity.targetId, viaForm.id));
  expect(entry!.via).toBe("form");
});
