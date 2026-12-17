import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../src/db/client.ts";
import { member, organization, user } from "../src/db/schema/auth.ts";
import type { ActionInput, ActionName, ActionOutput } from "../src/actions/index.ts";
import type { AiProvider, AiRuntime } from "../src/ai/client.ts";
import { createEventBus } from "../src/runtime/events.ts";
import { type RunOptions, roleFromMemberRole, runAction } from "../src/runtime/run.ts";
import type { Actor, Via } from "../src/runtime/types.ts";
import { LocalDiskStorage } from "../src/storage/local-disk.ts";
import { testGeocoder } from "./fake-geocoder.ts";
import { testGoogle } from "./fake-google.ts";
import { testLookups } from "./fake-lookup.ts";
import { testMailboxes } from "./fake-mailbox.ts";
import { TEST_SECRET } from "./secret.ts";

export const db = createDb(process.env.DATABASE_URL!);

export async function insertUser(name = "Test User") {
  const id = randomUUID();
  const now = new Date();
  await db.insert(user).values({ id, name, email: `${id}@test.local`, emailVerified: true, createdAt: now, updatedAt: now });
  return id;
}

export async function insertAccount(ownerId: string) {
  const id = randomUUID();
  await db.insert(organization).values({ id, name: "Test Co", slug: id, createdAt: new Date() });
  await db.insert(member).values({ id: randomUUID(), organizationId: id, userId: ownerId, role: "owner", createdAt: new Date() });
  return id;
}

export const bus = createEventBus();

export { TEST_SECRET };

/** Queue answers for the next AI calls; set fail to make the next call throw. */
export const fakeAi = {
  queue: [] as unknown[],
  fail: false,
  prompts: [] as string[],
  reset() { this.queue = []; this.fail = false; this.prompts = []; },
};

const fakeProvider: AiProvider = {
  client: (apiKey) => ({
    async json(req) {
      fakeAi.prompts.push(req.prompt);
      if (fakeAi.fail) { fakeAi.fail = false; throw new Error("fake AI failure"); }
      if (fakeAi.queue.length === 0) throw new Error("fake AI: nothing queued");
      return req.schema.parse(fakeAi.queue.shift());
    },
    async check() {
      if (apiKey === "sk-ant-bad") throw new Error("invalid x-api-key");
      // A provider error that repeats the key it was given: the action must not pass it on.
      if (apiKey.startsWith("sk-ant-echo")) throw new Error(`invalid x-api-key: ${apiKey}`);
    },
  }),
};

export const testAi: AiRuntime = { secret: TEST_SECRET, provider: fakeProvider };

/** Uploads in tests go to a fresh temp folder per test file. */
export const testStorage = new LocalDiskStorage(mkdtempSync(join(tmpdir(), "tuesday-files-")));

export interface TestAccount {
  accountId: string;
  userId: string;
  actor: Actor;
  call<N extends ActionName>(name: N, input: ActionInput<N>): Promise<ActionOutput<N>>;
  /** Like call, with run options (progress). */
  callWith<N extends ActionName>(name: N, input: ActionInput<N>, opts: RunOptions): Promise<ActionOutput<N>>;
  /** The same user calling through another surface (tokens.* run only from the web UI, via "ui"). */
  via(via: Via): TestAccount;
}

export function asTestAccount(accountId: string, userId: string, memberRole: string, via: Via = "api"): TestAccount {
  const actor: Actor = { userId, role: roleFromMemberRole(memberRole), via };
  const deps = { db, bus, ai: testAi, storage: testStorage, google: testGoogle, geocoder: testGeocoder, mailboxes: testMailboxes, lookups: testLookups };
  return {
    accountId,
    userId,
    actor,
    call: (name, input) => runAction(deps, { name, input, accountId, actor }) as never,
    callWith: (name, input, opts) => runAction(deps, { name, input, accountId, actor }, opts) as never,
    via: (other) => asTestAccount(accountId, userId, memberRole, other),
  };
}

export async function createTestAccount(role: "owner" | "admin" | "member" = "owner"): Promise<TestAccount> {
  const ownerId = await insertUser("Owner");
  const accountId = await insertAccount(ownerId);
  if (role === "owner") return asTestAccount(accountId, ownerId, "owner");
  return addMember(accountId, role);
}

export async function addMember(accountId: string, role: "admin" | "member" = "member"): Promise<TestAccount> {
  const userId = await insertUser("Teammate");
  await db.insert(member).values({ id: randomUUID(), organizationId: accountId, userId, role, createdAt: new Date() });
  return asTestAccount(accountId, userId, role);
}
