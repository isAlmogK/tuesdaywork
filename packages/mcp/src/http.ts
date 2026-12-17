import { type AuthInfo, createMcpHandler } from "@modelcontextprotocol/server";
import type { EventBus } from "@tuesday/core";
import { TuesdayError } from "@tuesday/core/errors";
import { fixItMessage } from "./errors.ts";
import { defaultResources, type ResourceDef, resourceUrisForEvent } from "./resources.ts";
import { createTuesdayMcpServer, type TuesdayMcpDeps } from "./server.ts";
import type { Execute } from "./types.ts";

/** Sends `notifications/resources/updated` to open subscriptions for every resource an event changes. */
export function bridgeEvents(bus: EventBus, notify: { resourceUpdated(uri: string): void }, resources: ResourceDef[] = defaultResources): () => void {
  return bus.on((event) => {
    for (const uri of resourceUrisForEvent(event, resources)) notify.resourceUpdated(uri);
  });
}

/**
 * Checks the caller can read every URI it wants to subscribe to, by running the resource's read
 * under the caller. Throws TuesdayError("not_found") for unknown or inaccessible resources.
 */
export async function checkSubscriptions(uris: string[], execute: Execute, resources: ResourceDef[] = defaultResources): Promise<void> {
  for (const uri of uris) {
    const match = /^tuesday:\/\/([a-z_-]+)\/([^/]+)$/.exec(uri);
    const def = match ? resources.find((r) => r.name === match[1]) : undefined;
    if (!match || !def) throw new TuesdayError("not_found", `Resource ${uri} not found`);
    try {
      await def.read(match[2]!, execute);
    } catch (err) {
      // A malformed id is "invalid" in core; for a subscription both mean "no such resource".
      if (err instanceof TuesdayError && err.code === "invalid") throw new TuesdayError("not_found", `Resource ${uri} not found`);
      throw err;
    }
  }
}

type ListenMessage = { id?: unknown; method?: unknown; params?: { notifications?: { resourceSubscriptions?: unknown } } };

const isListen = (message: unknown): message is ListenMessage =>
  typeof message === "object" && message !== null && (message as ListenMessage).method === "subscriptions/listen";

/**
 * The resource URIs a `subscriptions/listen` request asks for, null for any other request, or "batch" for a JSON-RPC
 * batch (array body) that contains one. Batches are refused rather than checked, so a listen can't slip past
 * checkSubscriptions inside one, whatever the SDK does with batches.
 */
async function listenUris(request: Request): Promise<{ id: unknown; uris: string[] } | "batch" | null> {
  if (request.method !== "POST") return null;
  const body: unknown = await request.clone().json().catch(() => null);
  if (Array.isArray(body)) return body.some(isListen) ? "batch" : null;
  if (!isListen(body)) return null;
  const uris = body.params?.notifications?.resourceSubscriptions;
  return { id: body.id, uris: Array.isArray(uris) ? uris.filter((u): u is string => typeof u === "string") : [] };
}

export interface TuesdayMcpHttpOptions<C> {
  bus: EventBus;
  depsFor(caller: C): TuesdayMcpDeps;
  resources?: ResourceDef[];
}

/**
 * The MCP Streamable HTTP endpoint as a web-standard handler. Authenticate first, then pass the caller:
 * each request gets a fresh server bound to that caller. Serves the 2026-07-28 protocol and, statelessly,
 * 2025-era clients.
 */
export function createTuesdayMcpHttp<C>(opts: TuesdayMcpHttpOptions<C>) {
  const resources = opts.resources ?? defaultResources;
  const handler = createMcpHandler(async ({ authInfo }) => {
    const caller = authInfo?.extra?.caller as C | undefined;
    if (caller === undefined) throw new Error("createTuesdayMcpHttp: fetch() needs a caller");
    return createTuesdayMcpServer({ resources, ...opts.depsFor(caller) });
  });
  const stopBridge = bridgeEvents(opts.bus, handler.notify, resources);
  return {
    async fetch(request: Request, caller: C): Promise<Response> {
      // The SDK's listen router filters events by URI only, so subscriptions are checked here, under the caller.
      const listen = await listenUris(request);
      if (listen === "batch") {
        const message = "invalid: send subscriptions/listen on its own, not in a JSON-RPC batch";
        return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message } }, { status: 400 });
      }
      if (listen && listen.uris.length > 0) {
        try {
          await checkSubscriptions(listen.uris, opts.depsFor(caller).execute, resources);
        } catch (err) {
          const message = err instanceof TuesdayError ? fixItMessage(err) : "internal: could not check the subscription";
          return Response.json({ jsonrpc: "2.0", id: listen.id ?? null, error: { code: -32602, message } });
        }
      }
      const authInfo: AuthInfo = { token: "", clientId: "tuesday", scopes: [], extra: { caller } };
      return handler.fetch(request, { authInfo });
    },
    async close(): Promise<void> {
      stopBridge();
      await handler.close();
    },
  };
}
