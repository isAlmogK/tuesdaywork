import type { ActionInfo } from "@tuesday/core";

function inputSummary(schema: Record<string, unknown>): string {
  const props = Object.keys((schema.properties as Record<string, unknown> | undefined) ?? {});
  const required = new Set((schema.required as string[] | undefined) ?? []);
  return props.length ? props.map((p) => (required.has(p) ? p : `${p}?`)).join(", ") : "none";
}

/** The llms.txt document (https://llmstxt.org) describing how agents use Tuesday. */
export function llmsTxt(baseUrl: string, actions: ActionInfo[], opts?: { about?: string }): string {
  const groups = new Map<string, ActionInfo[]>();
  for (const a of actions) {
    const group = a.name.split(".")[0]!;
    groups.set(group, [...(groups.get(group) ?? []), a]);
  }
  const lines = [
    "# Tuesday",
    "",
    "> Open-source, AI-first work management. Everything the UI can do, an AI can do through MCP, REST or the `tuesday` CLI. Every operation is one action, listed below.",
    "",
    ...(opts?.about ? ["## What Tuesday is", "", opts.about, ""] : []),
    "## Connect",
    "",
    `- MCP (Streamable HTTP): ${baseUrl}/mcp. Connect with OAuth, or send \`Authorization: Bearer tue_...\` (a personal token). People connect apps and create personal tokens in Tuesday's Settings → Connected apps; agents can't create them.`,
    `- REST: \`POST ${baseUrl}/api/v1/actions/{name}\` with a JSON body returns the action's output. \`GET ${baseUrl}/api/v1/actions\` lists every action with its JSON schemas.`,
    `- CLI: \`tuesday login --url ${baseUrl} --token tue_...\`, then \`tuesday <action> --json '{...}'\`. \`tuesday mcp\` runs a stdio MCP server.`,
    "- Errors: `{ \"error\": { \"code\", \"message\", \"details\" } }` with HTTP 404 not_found, 403 forbidden, 422 invalid, 409 conflict, 400 ai_key_missing, 502 ai_failed, 502 unavailable, 429 rate_limited, 402 plan_required (the team's trial or plan has ended: tell the user, an admin can choose a plan; don't retry).",
    "- Destructive actions and bulk changes over 20 items need the user's confirmation first. Over MCP, pass `confirm: true` after the user agrees.",
    "",
    "## Actions",
  ];
  for (const [group, list] of groups) {
    lines.push("", `### ${group}`, "");
    for (const a of list) {
      lines.push(`- \`${a.name}\` (${a.kind}${a.role === "admin" ? ", admin only" : ""}): ${a.description} Input: ${inputSummary(a.inputSchema)}.`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Serves `GET /llms.txt`, using the request's origin as the base URL. */
export function createLlmsTxtHandler(deps: { describe(): ActionInfo[]; about?: string }): (request: Request) => Promise<Response> {
  return async (request) =>
    new Response(llmsTxt(new URL(request.url).origin, deps.describe(), { about: deps.about }), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
