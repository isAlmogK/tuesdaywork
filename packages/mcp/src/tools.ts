import type { CallToolResult, McpServer, ServerContext, ToolAnnotations } from "@modelcontextprotocol/server";
import { confirmGate, confirmationReason, mayNeedConfirmation, withConfirmProperty } from "./confirm.ts";
import { toolError } from "./errors.ts";
import { jsonSchemaOnly } from "./schema.ts";
import { summarize } from "./summary.ts";
import { TEAMS_LIST, TEAMS_LIST_TOOL, type TeamRef, withTeamProperty, withWorkspaceTeams } from "./teams.ts";
import type { ActionInfo, Execute, ExecuteOptions } from "./types.ts";

/** MCP tool name for an action: "items.update" becomes "items_update". */
export const toolName = (action: string) => action.replaceAll(".", "_");

export function annotationsFor(kind: ActionInfo["kind"]): ToolAnnotations {
  if (kind === "read") return { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  if (kind === "destructive") return { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
  return { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
}

export function toolResult(action: string, output: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: summarize(action, output) }, { type: "text", text: JSON.stringify(output) }],
    structuredContent: output as Record<string, unknown>,
  };
}

export function progressReporter(ctx: ServerContext): ExecuteOptions["onProgress"] {
  const progressToken = ctx.mcpReq._meta?.progressToken;
  if (progressToken === undefined) return undefined;
  return (p) => ctx.mcpReq.notify({ method: "notifications/progress", params: { progressToken, ...p } });
}

export function registerTools(server: McpServer, infos: ActionInfo[], execute: Execute, teams?: TeamRef[]): void {
  for (const info of infos) {
    // describeActions already leaves these out; skip them here too, whatever describe() a server is given.
    if (info.uiOnly) continue;
    const name = toolName(info.name);
    const confirmable = mayNeedConfirmation(info);
    const base = confirmable ? withConfirmProperty(info.inputSchema) : info.inputSchema;
    const output = teams && info.name === "workspaces.list" ? withWorkspaceTeams(info.outputSchema) : info.outputSchema;
    server.registerTool(
      name,
      {
        description: info.description,
        inputSchema: jsonSchemaOnly(teams ? withTeamProperty(base) : base),
        outputSchema: jsonSchemaOnly(output),
        annotations: annotationsFor(info.kind),
      },
      async (args, ctx) => {
        const { confirm, ...input } = args;
        try {
          const reason = confirmable ? confirmationReason(info, input) : null;
          if (reason && confirm !== true) {
            const gate = confirmGate(server, ctx, name, reason);
            if (gate) return gate;
          }
          const output = await execute(info.name, input, { onProgress: progressReporter(ctx), signal: ctx.mcpReq.signal });
          return toolResult(info.name, output);
        } catch (err) {
          return toolError(err);
        }
      },
    );
  }
  if (teams) {
    server.registerTool(
      "teams_list",
      { description: TEAMS_LIST_TOOL.description, inputSchema: jsonSchemaOnly(TEAMS_LIST_TOOL.inputSchema), outputSchema: jsonSchemaOnly(TEAMS_LIST_TOOL.outputSchema), annotations: annotationsFor("read") },
      async () => {
        try {
          return toolResult(TEAMS_LIST, await execute(TEAMS_LIST, {}));
        } catch (err) {
          return toolError(err);
        }
      },
    );
  }
}
