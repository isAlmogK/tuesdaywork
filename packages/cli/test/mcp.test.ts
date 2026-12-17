import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { expect, test } from "vitest";
import { createRestClient } from "../src/client.ts";
import { createCliMcpServerFactory } from "../src/mcp.ts";

const ACTIONS = [
  { name: "items.get", description: "Get one item with its subitems.", kind: "read", role: "member", inputSchema: { type: "object", properties: { itemId: { type: "string" } }, required: ["itemId"] }, outputSchema: { type: "object", properties: { id: { type: "string" } } } },
];

test("tuesday mcp serves the REST actions as MCP tools", async () => {
  const posted: string[] = [];
  const fakeFetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    if (url.endsWith("/api/v1/actions")) return Response.json({ actions: ACTIONS });
    posted.push(`${url} ${String(init.body)}`);
    return url.endsWith("/items.get") && String(init.body).includes("missing")
      ? Response.json({ error: { code: "not_found", message: "Item not found", details: null } }, { status: 404 })
      : Response.json({ id: "i1" });
  }) as typeof fetch;
  const factory = await createCliMcpServerFactory(createRestClient({ url: "https://t.example", token: "tue_x" }, fakeFetch));
  const server = await factory();
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);

  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["items_get"]);
  const ok = await client.callTool({ name: "items_get", arguments: { itemId: "i1" } });
  expect(ok.structuredContent).toEqual({ id: "i1" });
  expect(posted).toEqual(['https://t.example/api/v1/actions/items.get {"itemId":"i1"}']);
  const missing = await client.callTool({ name: "items_get", arguments: { itemId: "missing" } });
  expect(missing.isError).toBe(true);
  expect(JSON.stringify(missing.content)).toContain("not_found: Item not found");
});
