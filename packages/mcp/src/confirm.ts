import {
  CLIENT_CAPABILITIES_META_KEY,
  type CallToolResult,
  type InputRequiredResult,
  inputRequired,
  inputResponse,
  type McpServer,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ActionInfo } from "./types.ts";

/** Bulk changes above this many items need the user's confirmation. */
export const BULK_CONFIRM_OVER = 20;

/** Counts the items a bulk action changes. Later plans add their bulk actions here. */
const itemCount = (input: Record<string, unknown>) => (Array.isArray(input.itemIds) ? input.itemIds.length : 0);
const bulkCounters: Record<string, (input: Record<string, unknown>) => number> = {
  "items.bulkUpdate": itemCount,
  "items.bulkMove": itemCount,
};

export const ConfirmSchema = z.object({ confirm: z.boolean().describe("Yes, go ahead") });

export const mayNeedConfirmation = (info: ActionInfo) => info.kind === "destructive" || Object.hasOwn(bulkCounters, info.name);

/** Why this call needs the user's OK, or null when it doesn't. */
export function confirmationReason(info: ActionInfo, input: Record<string, unknown>): string | null {
  if (info.kind === "destructive") return `${info.name} is destructive (${JSON.stringify(input)}).`;
  const count = Object.hasOwn(bulkCounters, info.name) ? bulkCounters[info.name]!(input) : 0;
  return count > BULK_CONFIRM_OVER ? `${info.name} will change ${count} items.` : null;
}

/** Adds the `confirm` flag that clients without elicitation send after the user agrees. */
export function withConfirmProperty(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = {
    ...(schema.properties as Record<string, unknown> | undefined),
    confirm: { type: "boolean", description: "Set to true only after the user has confirmed this change." },
  };
  return { ...schema, properties };
}

export function canElicit(server: McpServer, ctx: ServerContext): boolean {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const fromEnvelope = envelope?.[CLIENT_CAPABILITIES_META_KEY] as { elicitation?: unknown } | undefined;
  return Boolean((fromEnvelope ?? server.server.getClientCapabilities())?.elicitation);
}

/**
 * Returns null when the call may run. Otherwise returns what the tool should answer: an elicitation
 * request, a "cancelled" error after the user declined, or a dry-run error asking for `confirm: true`.
 */
export function confirmGate(server: McpServer, ctx: ServerContext, tool: string, reason: string): CallToolResult | InputRequiredResult | null {
  const answer = inputResponse(ctx.mcpReq.inputResponses, "confirm");
  if (answer.kind === "elicit") {
    if (answer.action === "accept" && answer.content?.confirm === true) return null;
    return { isError: true, content: [{ type: "text", text: "Cancelled: the user did not confirm. Nothing changed." }] };
  }
  if (canElicit(server, ctx)) {
    return inputRequired({ inputRequests: { confirm: inputRequired.elicit({ message: `${reason} Go ahead?`, requestedSchema: ConfirmSchema }) } });
  }
  return {
    isError: true,
    content: [{ type: "text", text: `Needs confirmation (dry run, nothing changed): ${reason}\nAsk the user, then call ${tool} again with "confirm": true.` }],
  };
}
