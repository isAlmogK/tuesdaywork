import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createTuesdayMcpServer } from "@tuesday/mcp";
import type { RestClient } from "./client.ts";

/** A server factory whose tools call the REST API. Loads the action list once. */
export async function createCliMcpServerFactory(client: RestClient) {
  const actions = await client.actions();
  return () => createTuesdayMcpServer({ execute: (name, input) => client.call(name, input), describe: () => actions });
}

/** Serves MCP over stdin/stdout. Nothing else may write to stdout while it runs. */
export async function serveMcp(client: RestClient): Promise<void> {
  serveStdio(await createCliMcpServerFactory(client));
}
