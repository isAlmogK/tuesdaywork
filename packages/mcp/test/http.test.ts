import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describeActions } from "@tuesday/core";
import { afterAll, expect, test } from "vitest";
import { createTuesdayMcpHttp } from "../src/http.ts";
import type { Execute } from "../src/types.ts";
import { bus, createAccount, seedBoard, text } from "./helpers.ts";

interface Caller { execute: Execute }

const mcp = createTuesdayMcpHttp<Caller>({ bus, depsFor: (caller) => ({ execute: caller.execute, describe: describeActions }) });
afterAll(() => mcp.close());

async function httpClient(caller: Caller, mode: "auto" | "legacy", elicit = false) {
  const client = new Client({ name: "test", version: "0" }, { capabilities: elicit ? { elicitation: { form: {} } } : {}, versionNegotiation: { mode } });
  if (elicit) client.setRequestHandler("elicitation/create", async () => ({ action: "accept", content: { confirm: true } }));
  const updated: string[] = [];
  client.setNotificationHandler("notifications/resources/updated", (n) => {
    updated.push(n.params.uri);
  });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
    fetch: (url, init) => mcp.fetch(new Request(url, init), caller),
  });
  await client.connect(transport);
  return { client, updated };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
}

test("2026-07-28 clients use the tools over HTTP as the caller", async () => {
  const caller = await createAccount();
  const { board } = await seedBoard(caller.execute);
  const { client } = await httpClient(caller, "auto");
  expect(client.getProtocolEra()).toBe("modern");
  const result = await client.callTool({ name: "items_list", arguments: { boardId: board.id } });
  expect(result.structuredContent).toMatchObject({ items: [{ name: "Write spec" }] });
  await client.close();
});

test("subscribers hear about changes to a board", async () => {
  const caller = await createAccount();
  const { board } = await seedBoard(caller.execute);
  const { client, updated } = await httpClient(caller, "auto");
  const subscription = await client.listen({ resourceSubscriptions: [`tuesday://board/${board.id}`] });
  await caller.execute("items.create", { boardId: board.id, name: "New task" });
  await until(() => updated.length > 0);
  expect(updated).toContain(`tuesday://board/${board.id}`);
  await subscription.close();
  await client.close();
});

test("subscribing to another account's resource is not_found, and the subscriber hears nothing", async () => {
  const owner = await createAccount();
  const intruder = await createAccount();
  const { board } = await seedBoard(owner.execute);
  const uri = `tuesday://board/${board.id}`;
  const theirs = await httpClient(intruder, "auto");
  await expect(theirs.client.listen({ resourceSubscriptions: [uri] })).rejects.toMatchObject({ code: -32602, message: expect.stringContaining("not_found") });
  await expect(theirs.client.listen({ resourceSubscriptions: ["tuesday://nope/1"] })).rejects.toMatchObject({ code: -32602 });

  const mine = await httpClient(owner, "auto");
  const subscription = await mine.client.listen({ resourceSubscriptions: [uri] });
  await owner.execute("items.create", { boardId: board.id, name: "Private task" });
  await until(() => mine.updated.length > 0);
  expect(mine.updated).toContain(uri);
  expect(theirs.updated).toEqual([]);
  await subscription.close();
  await mine.client.close();
  await theirs.client.close();
});

test("subscribers hear about changes to their own My Work; another user's My Work is not_found", async () => {
  const caller = await createAccount();
  const other = await createAccount();
  const uri = `tuesday://my-work/${caller.userId}`;
  const { client, updated } = await httpClient(caller, "auto");
  await expect(client.listen({ resourceSubscriptions: [`tuesday://my-work/${other.userId}`] })).rejects.toMatchObject({ code: -32602, message: expect.stringContaining("not_found") });
  const subscription = await client.listen({ resourceSubscriptions: [uri] });
  await caller.execute("myWork.acceptPlan", { itemIds: [] });
  await until(() => updated.length > 0);
  expect(updated).toContain(uri);
  await subscription.close();
  await client.close();
});

test("a JSON-RPC batch that contains subscriptions/listen is refused before the SDK sees it", async () => {
  const owner = await createAccount();
  const intruder = await createAccount();
  const { board } = await seedBoard(owner.execute);
  const listen = (id: number, uri: string) => ({ jsonrpc: "2.0", id, method: "subscriptions/listen", params: { notifications: { resourceSubscriptions: [uri] } } });
  const post = (body: unknown) => mcp.fetch(new Request("http://localhost:3000/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
  }), intruder);

  for (const batch of [
    [listen(1, `tuesday://board/${board.id}`)],
    [{ jsonrpc: "2.0", id: 1, method: "tools/list" }, listen(2, `tuesday://board/${board.id}`)],
    [listen(1, "tuesday://board/not-mine"), listen(2, `tuesday://board/${board.id}`)],
  ]) {
    const res = await post(batch);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ jsonrpc: "2.0", id: null, error: { code: -32600, message: expect.stringContaining("subscriptions/listen") } });
  }
});

test("2026-07-28 clients confirm destructive tools through elicitation", async () => {
  const caller = await createAccount();
  const { item } = await seedBoard(caller.execute);
  const { client } = await httpClient(caller, "auto", true);
  const result = await client.callTool({ name: "items_delete", arguments: { itemId: item.id } });
  expect(result.structuredContent).toEqual({ deleted: true });
  await client.close();
});

test("2025-era clients are served statelessly and confirm with confirm: true", async () => {
  const caller = await createAccount();
  const { item } = await seedBoard(caller.execute);
  const { client } = await httpClient(caller, "legacy", true);
  expect(client.getProtocolEra()).toBe("legacy");
  const dryRun = await client.callTool({ name: "items_delete", arguments: { itemId: item.id } });
  expect(text(dryRun)).toContain("dry run");
  const confirmed = await client.callTool({ name: "items_delete", arguments: { itemId: item.id, confirm: true } });
  expect(confirmed.structuredContent).toEqual({ deleted: true });
  await client.close();
});
