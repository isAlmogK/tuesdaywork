import { type ActionName, describeActions, noteOAuthUse, type RunOptions } from "@tuesday/core";
import { TuesdayError } from "@tuesday/core/errors";
import { createTuesdayMcpHttp, type ExecuteIn, routeExecute } from "@tuesday/mcp";
import { createLlmsTxtHandler, createRestHandler } from "@tuesday/rest";
import { llmsAbout } from "@/components/site/llms-about";
import { getCallerFromBearer, type McpCaller } from "@/lib/bearer";
import { bus, type Caller, call, db } from "@/lib/core";

const run = (caller: Caller, name: string, input: unknown, opts?: RunOptions) =>
  call(caller, name as ActionName, input as never, opts) as Promise<unknown>;

/** Each MCP call runs as one team's caller; the app's last use is recorded for the team that served it. */
function mcpDeps(caller: McpCaller) {
  const executeIn: ExecuteIn = async (teamId, name, input, opts) => {
    const team = caller.teams.find((t) => t.id === teamId);
    if (!team) throw new TuesdayError("not_found", "Team not found. Use teams_list.");
    const result = await run({ accountId: team.id, actor: { userId: caller.userId, role: team.role, via: caller.via } }, name, input, { onProgress: opts?.onProgress });
    if (caller.clientId) await noteOAuthUse(db, { clientId: caller.clientId, userId: caller.userId, accountId: team.id });
    return result;
  };
  // One team (and every personal token) keeps the old tool surface: no teamId, no teams_list, no teams instructions.
  const teams = caller.teams.length > 1 ? caller.teams : undefined;
  return { execute: routeExecute(caller.teams, executeIn), teams, describe: describeActions };
}

function build() {
  return {
    mcpHttp: createTuesdayMcpHttp<McpCaller>({ bus, depsFor: mcpDeps }),
    restHandler: createRestHandler<Caller>({
      authenticate: (request) => getCallerFromBearer(request.headers, "api"),
      call: run,
      describe: describeActions,
    }),
    llmsTxtHandler: createLlmsTxtHandler({ describe: describeActions, about: llmsAbout() }),
  };
}

// One set per server process: dev hot reloads must not stack event-bus listeners.
const cache = globalThis as typeof globalThis & { __tuesdayAgentSurfaces?: ReturnType<typeof build> };
export const { mcpHttp, restHandler, llmsTxtHandler } = (cache.__tuesdayAgentSurfaces ??= build());
