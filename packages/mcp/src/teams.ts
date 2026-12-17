import { TuesdayError } from "@tuesday/core/errors";
import type { Execute, ExecuteOptions } from "./types.ts";

/** A team an MCP connection may act in. */
export interface TeamRef { id: string; name: string; role: string }

/** Runs one action in one team. */
export type ExecuteIn = (teamId: string, name: string, input: unknown, opts?: ExecuteOptions) => Promise<unknown>;

/** Not a core action: routeExecute answers it from the connection's teams (the teams_list tool). */
export const TEAMS_LIST = "teams.list";

/** Keys ending in Id/Ids that aren't Tuesday records. */
const NOT_RECORD_IDS = new Set(["calendarIds"]);

/** True when the input names a Tuesday record: a non-empty value under id, ids or a key ending in Id or Ids. */
export function hasRecordId(input: unknown): boolean {
  if (!input || typeof input !== "object") return false;
  return Object.entries(input).some(([key, value]) =>
    /^ids?$|Ids?$/.test(key) && !NOT_RECORD_IDS.has(key) && (Array.isArray(value) ? value.length > 0 : typeof value === "string" && value !== ""));
}

const codeOf = (err: unknown) => (err instanceof TuesdayError ? err.code : undefined);

/**
 * One Execute over several teams: teamId (an id, or a name only
 * one team has) picks the team; a record id is looked for in each team in order, moving on after not_found or
 * forbidden (runAction checks the role before the record is looked up; failed attempts roll back and emit nothing) or
 * plan_required (a team whose trial or plan ended), and if no team succeeds the first forbidden is thrown, else the
 * first plan_required, else the first not_found; any other error stops the search. workspaces.list lists every team's,
 * leaving out a team whose plan ended (its error is thrown when every team's has); anything else needs teamId when there
 * are several teams. One lapsed team never breaks the others.
 */
export function routeExecute(teams: TeamRef[], executeIn: ExecuteIn): Execute {
  const find = (ref: string) => {
    const byId = teams.find((t) => t.id === ref);
    if (byId) return byId;
    const named = teams.filter((t) => t.name.toLowerCase() === ref.toLowerCase());
    if (named.length > 1) throw new TuesdayError("invalid", `Two or more teams are named ${ref}. Pass the team's id from teams_list.`);
    return named[0];
  };
  return async (name, raw, opts) => {
    if (name === TEAMS_LIST) return { teams: teams.map(({ id, name: teamName, role }) => ({ id, name: teamName, role })) };
    const { teamId, ...input } = (raw ?? {}) as Record<string, unknown>;
    if (typeof teamId === "string" && teamId !== "") {
      const team = find(teamId);
      if (!team) throw new TuesdayError("not_found", "Team not found. Use teams_list.");
      return executeIn(team.id, name, input, opts);
    }
    if (teams.length === 1) return executeIn(teams[0]!.id, name, input, opts);
    if (name === "workspaces.list") {
      const locked: unknown[] = [];
      const parts = await Promise.all(teams.map(async (team, i) => {
        try {
          return [{ team, out: (await executeIn(team.id, name, input, opts)) as { workspaces: object[] } }];
        } catch (err) {
          if (codeOf(err) !== "plan_required") throw err;
          locked[i] = err;
          return [];
        }
      }));
      const open = parts.flat();
      // Every team's plan ended: the first team's error.
      if (open.length === 0) throw locked.find((e) => e !== undefined);
      return { workspaces: open.flatMap(({ team, out }) => out.workspaces.map((w) => ({ ...w, teamId: team.id, teamName: team.name }))) };
    }
    if (hasRecordId(input)) {
      let forbidden: unknown;
      let planRequired: unknown;
      let notFound: unknown;
      for (const team of teams) {
        try {
          return await executeIn(team.id, name, input, opts);
        } catch (err) {
          const code = codeOf(err);
          if (code === "forbidden") forbidden ??= err;
          else if (code === "plan_required") planRequired ??= err;
          else if (code === "not_found") notFound ??= err;
          else throw err;
        }
      }
      throw forbidden ?? planRequired ?? notFound;
    }
    throw new TuesdayError("invalid", `Pass teamId. Your teams: ${teams.map((t) => `${t.name} (id ${t.id})`).join(", ")}.`);
  };
}

type Json = Record<string, unknown>;

const TEAM_ID = {
  type: "string",
  description: "The team to act in: an id (or name) from teams_list or workspaces_list. Needed for tools without a record id when you're in several teams.",
};

/** The tool's input schema with an optional teamId. */
export function withTeamProperty(schema: Json): Json {
  return { ...schema, properties: { ...((schema.properties as Json | undefined) ?? {}), teamId: TEAM_ID } };
}

/** workspaces.list's output schema with each workspace's teamId and teamName. */
export function withWorkspaceTeams(schema: Json): Json {
  const copy = structuredClone(schema) as { properties?: { workspaces?: { items?: { properties?: Json } } } };
  const item = copy.properties?.workspaces?.items;
  if (item) item.properties = { ...item.properties, teamId: { type: "string" }, teamName: { type: "string" } };
  return copy as Json;
}

export const TEAMS_LIST_TOOL = {
  description: "The Tuesday teams this connection can act in: id, name and your role. Pass a team's id as teamId to tools that don't take a record id.",
  inputSchema: { type: "object", properties: {} },
  outputSchema: {
    type: "object",
    properties: { teams: { type: "array", items: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, role: { type: "string" } }, required: ["id", "name", "role"] } } },
    required: ["teams"],
  },
};
