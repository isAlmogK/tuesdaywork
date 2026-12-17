import type { CallToolResult } from "@modelcontextprotocol/server";
import { type ErrorCode, TuesdayError } from "@tuesday/core/errors";

const HINTS: Record<ErrorCode, string> = {
  not_found: "Check the id. Use a list or search tool (for example items_search or boards_list) to find the right one.",
  forbidden: "This needs an admin. Ask an account admin to do it.",
  invalid: "Fix the input and call the tool again.",
  conflict: "Read the current state again (for example with a get tool), then retry.",
  ai_key_missing: "An admin must add an AI key in Tuesday's settings.",
  ai_failed: "The AI provider failed. Try again in a moment.",
  unavailable: "An outside service Tuesday uses is down. Try again later.",
  rate_limited: "A daily limit was reached. Tell the user and try again tomorrow.",
  plan_required: "This team's trial or plan has ended. Tell the user; an admin can choose or renew a plan. Don't retry.",
};

/** Flattens z.treeifyError() output into "path: message" lines. */
export function describeIssues(details: unknown, path: string[] = []): string[] {
  if (!details || typeof details !== "object") return [];
  const node = details as { errors?: unknown; properties?: Record<string, unknown>; items?: unknown[] };
  const where = path.length ? path.join(".") : "input";
  const here = Array.isArray(node.errors) ? node.errors.map((e) => `${where}: ${String(e)}`) : [];
  const props = Object.entries(node.properties ?? {}).flatMap(([key, child]) => describeIssues(child, [...path, key]));
  const items = (node.items ?? []).flatMap((child, i) => describeIssues(child, [...path, String(i)]));
  return [...here, ...props, ...items];
}

export function fixItMessage(err: TuesdayError): string {
  return [`${err.code}: ${err.message}`, ...describeIssues(err.details).map((line) => `- ${line}`), HINTS[err.code]].join("\n");
}

export function toolError(err: unknown): CallToolResult {
  if (err instanceof TuesdayError) return { isError: true, content: [{ type: "text", text: fixItMessage(err) }] };
  console.error("[tuesday] MCP tool failed", err);
  return { isError: true, content: [{ type: "text", text: "internal: Something went wrong on the Tuesday server. Try again; if it keeps failing, report it." }] };
}
