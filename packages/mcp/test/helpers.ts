import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { type ActionOutput, type Actor, createDb, createEventBus, describeActions, LocalDiskStorage, runAction, schema } from "@tuesday/core";
import { createTuesdayMcpServer, type TuesdayMcpDeps } from "../src/server.ts";
import { routeExecute, type TeamRef } from "../src/teams.ts";
import type { Execute } from "../src/types.ts";

export const db = createDb(process.env.DATABASE_URL!);
export const bus = createEventBus();
export const storage = new LocalDiskStorage(mkdtempSync(join(tmpdir(), "tuesday-mcp-files-")));

export interface TestAccount { accountId: string; userId: string; execute: Execute }

/** A fresh account whose owner calls actions through runAction, like the web app's MCP route. */
export async function createAccount(name = "Dana Tester"): Promise<TestAccount> {
  const now = new Date();
  const userId = randomUUID();
  const accountId = randomUUID();
  await db.insert(schema.user).values({ id: userId, name, email: `${userId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now });
  await db.insert(schema.organization).values({ id: accountId, name: "MCP Co", slug: accountId, createdAt: now });
  await db.insert(schema.member).values({ id: randomUUID(), organizationId: accountId, userId, role: "owner", createdAt: now });
  const actor: Actor = { userId, role: "admin", via: "mcp" };
  return { accountId, userId, execute: (name, input, opts) => runAction({ db, bus, storage }, { name, input, accountId, actor }, { onProgress: opts?.onProgress }) };
}

/** Another member of an existing account, calling actions as themselves. */
export async function addMember(accountId: string, name = "Sam Teammate"): Promise<TestAccount> {
  const now = new Date();
  const userId = randomUUID();
  await db.insert(schema.user).values({ id: userId, name, email: `${userId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now });
  await db.insert(schema.member).values({ id: randomUUID(), organizationId: accountId, userId, role: "member", createdAt: now });
  const actor: Actor = { userId, role: "member", via: "mcp" };
  return { accountId, userId, execute: (name, input, opts) => runAction({ db, bus, storage }, { name, input, accountId, actor }, { onProgress: opts?.onProgress }) };
}

export interface ConnectOptions { elicit?: "accept" | "decline"; deps?: Partial<TuesdayMcpDeps> }

/** Connects a real SDK client to a Tuesday MCP server over an in-memory transport (2025-era protocol). */
export async function connect(execute: Execute, opts: ConnectOptions = {}) {
  const server = await createTuesdayMcpServer({ execute, describe: describeActions, ...opts.deps });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const elicited: string[] = [];
  const client = new Client({ name: "test", version: "0" }, { capabilities: opts.elicit ? { elicitation: { form: {} } } : {} });
  const answer = opts.elicit;
  if (answer) {
    client.setRequestHandler("elicitation/create", async (request) => {
      elicited.push(request.params.message);
      return answer === "accept" ? { action: "accept", content: { confirm: true } } : { action: "decline" };
    });
  }
  await client.connect(clientSide);
  return { client, elicited };
}

/** A workspace "Ops" with a board "Launch" (group "Tasks", default columns) and one item "Write spec". */
export async function seedBoard(execute: Execute) {
  const workspace = (await execute("workspaces.create", { name: "Ops" })) as ActionOutput<"workspaces.create">;
  const board = (await execute("boards.create", { workspaceId: workspace.id, name: "Launch" })) as ActionOutput<"boards.create">;
  const item = (await execute("items.create", { boardId: board.id, name: "Write spec" })) as ActionOutput<"items.create">;
  return { workspace, board, item };
}

export const text = (result: { content?: unknown }) => JSON.stringify(result.content);

/** Another team for the same user (they own it), calling actions as them. */
export async function addTeam(userId: string, name = "Side Co"): Promise<TestAccount> {
  const accountId = randomUUID();
  await db.insert(schema.organization).values({ id: accountId, name, slug: accountId, createdAt: new Date() });
  await db.insert(schema.member).values({ id: randomUUID(), organizationId: accountId, userId, role: "owner", createdAt: new Date() });
  const actor: Actor = { userId, role: "admin", via: "mcp" };
  return { accountId, userId, execute: (n, input, opts) => runAction({ db, bus, storage }, { name: n, input, accountId, actor }, { onProgress: opts?.onProgress }) };
}

/** One Execute over several teams, like the web app's /mcp route for an OAuth connection. */
export function routed(...accounts: { account: TestAccount; name: string }[]) {
  const teams: TeamRef[] = accounts.map(({ account, name }) => ({ id: account.accountId, name, role: "admin" }));
  const byId = new Map(accounts.map(({ account }) => [account.accountId, account.execute]));
  return { teams, execute: routeExecute(teams, (teamId, n, input, opts) => byId.get(teamId)!(n, input, opts)) };
}
