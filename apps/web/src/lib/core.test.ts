import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { beforeAll, expect, test, vi } from "vitest";
import { LocalDiskStorage, resolveFilesDir } from "@tuesday/core";
import { auth, call, getCaller, kickJobs, storage } from "./core";
import { latestMagicLink } from "./test-mailbox";

// after() throws outside a request, like Next's; inside one (kicks.inRequest) it records the callback instead.
const kicks = vi.hoisted(() => ({ inRequest: false, callbacks: [] as (() => Promise<void>)[] }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => Promise<void>) => {
    if (!kicks.inRequest) throw new Error("after() was called outside a request scope");
    kicks.callbacks.push(fn);
  },
}));

beforeAll(() => {
  execFileSync("pnpm", ["--filter", "@tuesday/core", "db:migrate"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
  });
}, 120_000);

async function signIn(email: string): Promise<Headers> {
  await auth.api.signInMagicLink({ body: { email }, headers: new Headers() });
  const link = latestMagicLink(email);
  if (!link) throw new Error("no magic link captured");
  const token = new URL(link).searchParams.get("token") ?? "";
  const res = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers(), asResponse: true });
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return new Headers({ cookie });
}

test("getCaller returns null without a session", async () => {
  expect(await getCaller(new Headers())).toBeNull();
});

test("getCaller returns null for a signed-in user with no active team", async () => {
  const headers = await signIn(`${randomUUID()}@test.local`);
  expect(await getCaller(headers)).toBeNull();
});

test("the team owner is an admin, and call runs actions in that team", async () => {
  const headers = await signIn(`${randomUUID()}@test.local`);
  const org = await auth.api.createOrganization({ body: { name: "Contract Co", slug: randomUUID() }, headers });
  const caller = await getCaller(headers);
  expect(caller).toMatchObject({ accountId: org!.id, actor: { role: "admin", via: "ui" } });
  const ws = await call(caller!, "workspaces.create", { name: "Ops" });
  const list = await call(caller!, "workspaces.list", {});
  expect(list.workspaces.map((w) => w.id)).toEqual([ws.id]);
});

test("getCaller passes the via value through", async () => {
  const headers = await signIn(`${randomUUID()}@test.local`);
  await auth.api.createOrganization({ body: { name: "Api Co", slug: randomUUID() }, headers });
  expect((await getCaller(headers, "api"))?.actor.via).toBe("api");
});

test("the rate limiter is off when TUESDAY_E2E=1, so the e2e specs can sign in many users", () => {
  expect(process.env.TUESDAY_E2E).toBe("1");
  expect(auth.options.rateLimit?.enabled).toBe(false);
});

test("uploads are stored under TUESDAY_FILES_DIR, by default ./data/files at the repo root", () => {
  expect(storage).toBeInstanceOf(LocalDiskStorage);
  expect((storage as LocalDiskStorage).root).toBe(resolveFilesDir(process.env.TUESDAY_FILES_DIR));
});

test("kickJobs is a no-op outside a request", () => {
  expect(kickJobs(randomUUID())).toBe(false);
});

test("call kicks the runner only after a change that queued automation jobs", async () => {
  const headers = await signIn(`${randomUUID()}@test.local`);
  await auth.api.createOrganization({ body: { name: "Kick Co", slug: randomUUID() }, headers });
  const caller = (await getCaller(headers))!;
  kicks.inRequest = true;
  kicks.callbacks.length = 0;
  try {
    const ws = await call(caller, "workspaces.create", { name: "Ops" });
    const board = await call(caller, "boards.create", { workspaceId: ws.id, name: "Launch" });
    await call(caller, "items.create", { boardId: board.id, name: "Before the rule" });
    await call(caller, "automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "Hi" }] });
    expect(kicks.callbacks).toHaveLength(0);
    const item = await call(caller, "items.create", { boardId: board.id, name: "Ship" });
    expect(kicks.callbacks).toHaveLength(1);
    await kicks.callbacks[0]!();
    expect((await call(caller, "comments.list", { itemId: item.id })).comments.map((c) => c.body)).toEqual(["Hi"]);
  } finally {
    kicks.inRequest = false;
  }
});
