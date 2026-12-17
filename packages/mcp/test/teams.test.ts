import { describeActions } from "@tuesday/core";
import { TuesdayError } from "@tuesday/core/errors";
import { expect, test } from "vitest";
import { type ExecuteIn, hasRecordId, routeExecute, TEAMS_LIST, type TeamRef } from "../src/teams.ts";
import { addTeam, connect, createAccount, routed, seedBoard, text } from "./helpers.ts";

const A: TeamRef = { id: "team-a", name: "Harbor", role: "admin" };
const B: TeamRef = { id: "team-b", name: "Cedar Dev", role: "member" };

/**
 * Each team owns some ids; anything else is not_found there. `fails` makes a team throw that code first. A `locked`
 * team (trial or plan ended) throws plan_required for everything, workspaces.list included.
 */
function fake(owned: Record<string, string[]>, fails: Record<string, "forbidden" | "conflict"> = {}, locked: string[] = []) {
  const calls: { teamId: string; name: string; input: unknown }[] = [];
  const executeIn: ExecuteIn = async (teamId, name, input) => {
    calls.push({ teamId, name, input });
    if (locked.includes(teamId)) throw new TuesdayError("plan_required", `trial ended in ${teamId}`);
    if (name === "workspaces.list") return { workspaces: [{ id: `${teamId}-ws`, name: "Ops" }] };
    const code = fails[teamId];
    if (code) throw new TuesdayError(code, `${code} in ${teamId}`);
    const ids = Object.values(input as Record<string, unknown>).flat().filter((v): v is string => typeof v === "string");
    if (ids.some((id) => !owned[teamId]?.includes(id))) throw new TuesdayError("not_found", `Board not found in ${teamId}`);
    return { ranIn: teamId };
  };
  return { calls, executeIn };
}

test("teamId picks the team by id or name, and is stripped from the input", async () => {
  const { calls, executeIn } = fake({ "team-b": [] });
  const execute = routeExecute([A, B], executeIn);
  expect(await execute("members.list", { teamId: "team-b" })).toEqual({ ranIn: "team-b" });
  expect(await execute("members.list", { teamId: "cedar dev" })).toEqual({ ranIn: "team-b" });
  expect(calls.map((c) => c.input)).toEqual([{}, {}]);
});

test("a team name two teams share must be passed as an id", async () => {
  const twin: TeamRef = { id: "team-c", name: "harbor", role: "member" };
  const execute = routeExecute([A, B, twin], fake({}).executeIn);
  await expect(execute("members.list", { teamId: "Harbor" })).rejects.toMatchObject({
    code: "invalid", message: "Two or more teams are named Harbor. Pass the team's id from teams_list.",
  });
  expect(await execute("members.list", { teamId: "team-c" })).toEqual({ ranIn: "team-c" });
});

test("an unknown teamId is not found", async () => {
  const execute = routeExecute([A, B], fake({}).executeIn);
  await expect(execute("members.list", { teamId: "nope" })).rejects.toMatchObject({ code: "not_found", message: "Team not found. Use teams_list." });
});

test("a record id is looked for in each team, home first", async () => {
  const { calls, executeIn } = fake({ "team-a": [], "team-b": ["board-1"] });
  expect(await routeExecute([A, B], executeIn)("boards.get", { boardId: "board-1" })).toEqual({ ranIn: "team-b" });
  expect(calls.map((c) => c.teamId)).toEqual(["team-a", "team-b"]);
});

test("an id no team has gives the first team's not_found", async () => {
  await expect(routeExecute([A, B], fake({}).executeIn)("boards.get", { boardId: "x" }))
    .rejects.toMatchObject({ code: "not_found", message: "Board not found in team-a" });
});

test("an error other than not_found or forbidden stops the search", async () => {
  const { calls, executeIn } = fake({ "team-a": ["u"], "team-b": ["u"] }, { "team-a": "conflict" });
  await expect(routeExecute([A, B], executeIn)("members.remove", { memberId: "u" })).rejects.toMatchObject({ code: "conflict" });
  expect(calls).toHaveLength(1);
});

test("forbidden in one team moves on: the role is checked before the record is looked up", async () => {
  const { calls, executeIn } = fake({ "team-b": ["board-1"] }, { "team-a": "forbidden" });
  expect(await routeExecute([A, B], executeIn)("boards.delete", { boardId: "board-1" })).toEqual({ ranIn: "team-b" });
  expect(calls.map((c) => c.teamId)).toEqual(["team-a", "team-b"]);
});

test("forbidden in one team and not_found in the rest gives the forbidden", async () => {
  await expect(routeExecute([A, B], fake({}, { "team-a": "forbidden" }).executeIn)("boards.delete", { boardId: "x" }))
    .rejects.toMatchObject({ code: "forbidden", message: "forbidden in team-a" });
  await expect(routeExecute([A, B], fake({}, { "team-b": "forbidden" }).executeIn)("boards.delete", { boardId: "x" }))
    .rejects.toMatchObject({ code: "forbidden", message: "forbidden in team-b" });
});

test("without an id: one team just runs; several need teamId", async () => {
  expect(await routeExecute([A], fake({}).executeIn)("members.list", {})).toEqual({ ranIn: "team-a" });
  await expect(routeExecute([A, B], fake({}).executeIn)("members.list", {})).rejects.toMatchObject({
    code: "invalid", message: "Pass teamId. Your teams: Harbor (id team-a), Cedar Dev (id team-b).",
  });
});

test("workspaces.list without teamId lists every team's workspaces, tagged", async () => {
  expect(await routeExecute([A, B], fake({}).executeIn)("workspaces.list", {})).toEqual({
    workspaces: [
      { id: "team-a-ws", name: "Ops", teamId: "team-a", teamName: "Harbor" },
      { id: "team-b-ws", name: "Ops", teamId: "team-b", teamName: "Cedar Dev" },
    ],
  });
});

test("workspaces.list leaves out a locked team; when every team is locked its error is returned", async () => {
  expect(await routeExecute([A, B], fake({}, {}, ["team-a"]).executeIn)("workspaces.list", {})).toEqual({
    workspaces: [{ id: "team-b-ws", name: "Ops", teamId: "team-b", teamName: "Cedar Dev" }],
  });
  await expect(routeExecute([A, B], fake({}, {}, ["team-a", "team-b"]).executeIn)("workspaces.list", {}))
    .rejects.toMatchObject({ code: "plan_required", message: "trial ended in team-a" });
});

test("a record search moves past a locked team; found nowhere else, the lock is the answer", async () => {
  const { calls, executeIn } = fake({ "team-b": ["board-1"] }, {}, ["team-a"]);
  expect(await routeExecute([A, B], executeIn)("boards.get", { boardId: "board-1" })).toEqual({ ranIn: "team-b" });
  expect(calls.map((c) => c.teamId)).toEqual(["team-a", "team-b"]);
  await expect(routeExecute([A, B], fake({}, {}, ["team-b"]).executeIn)("boards.get", { boardId: "x" }))
    .rejects.toMatchObject({ code: "plan_required", message: "trial ended in team-b" });
  // A locked team named by teamId, or a connection's only team, gives its error as it is.
  await expect(routeExecute([A, B], fake({}, {}, ["team-a"]).executeIn)("members.list", { teamId: "team-a" })).rejects.toMatchObject({ code: "plan_required" });
  await expect(routeExecute([A], fake({}, {}, ["team-a"]).executeIn)("members.list", {})).rejects.toMatchObject({ code: "plan_required" });
});

test("teams.list answers from the connection's teams", async () => {
  expect(await routeExecute([A, B], fake({}).executeIn)(TEAMS_LIST, {})).toEqual({ teams: [A, B] });
});

test("record ids: non-empty values under *Id / *Ids or id / ids, never calendarIds", () => {
  expect(hasRecordId({ boardId: "b" })).toBe(true);
  expect(hasRecordId({ itemIds: ["i"] })).toBe(true);
  expect(hasRecordId({ itemIds: [] })).toBe(false);
  expect(hasRecordId({ calendarIds: ["primary"] })).toBe(false);
  expect(hasRecordId({ id: "n" })).toBe(true);
  expect(hasRecordId({ ids: ["n"] })).toBe(true);
  expect(hasRecordId({ ids: [] })).toBe(false);
  expect(hasRecordId({ id: "" })).toBe(false);
  expect(hasRecordId({ name: "x" })).toBe(false);
});

test("with teams, every tool takes teamId and teams_list is a tool", async () => {
  const execute = routeExecute([A, B], fake({}).executeIn);
  const { client } = await connect(execute, { deps: { teams: [A, B] } });
  const { tools } = await client.listTools();
  expect(tools).toHaveLength(describeActions().length + 1);
  const byName = new Map(tools.map((t) => [t.name, t]));
  expect(byName.get("boards_get")?.inputSchema.properties).toHaveProperty("teamId");
  expect(byName.get("workspaces_list")?.outputSchema).toMatchObject({
    properties: { workspaces: { items: { properties: { teamId: { type: "string" }, teamName: { type: "string" } } } } },
  });
  const result = await client.callTool({ name: "teams_list", arguments: {} });
  expect(result.structuredContent).toEqual({ teams: [A, B] });
});

async function twoTeams() {
  const home = await createAccount("Dana Tester");
  const side = await addTeam(home.userId, "Side Co");
  const { board, item } = await seedBoard(side.execute);
  const { teams, execute } = routed({ account: home, name: "MCP Co" }, { account: side, name: "Side Co" });
  const { client } = await connect(execute, { deps: { teams } });
  return { home, side, board, item, client };
}

test("one connection sees both teams' workspaces and works on the second team's board by id", async () => {
  const { home, side, board, client } = await twoTeams();
  await seedBoard(home.execute);
  const listed = (await client.callTool({ name: "workspaces_list", arguments: {} })).structuredContent as { workspaces: { teamId: string }[] };
  expect(new Set(listed.workspaces.map((w) => w.teamId))).toEqual(new Set([home.accountId, side.accountId]));
  const got = await client.callTool({ name: "boards_get", arguments: { boardId: board.id } });
  expect(got.isError, text(got)).toBeFalsy();
  const created = await client.callTool({ name: "items_create", arguments: { boardId: board.id, name: "From MCP" } });
  expect(created.isError, text(created)).toBeFalsy();
  const { items } = (await side.execute("items.list", { boardId: board.id })) as { items: { name: string }[] };
  expect(items.map((i) => i.name)).toContain("From MCP");
});

test("a tool without an id asks for teamId, and works with it", async () => {
  const { side, client } = await twoTeams();
  const bare = await client.callTool({ name: "members_list", arguments: {} });
  expect(bare.isError).toBe(true);
  expect(text(bare)).toMatch(/Pass teamId/);
  const scoped = await client.callTool({ name: "members_list", arguments: { teamId: side.accountId } });
  expect(scoped.isError, text(scoped)).toBeFalsy();
});

test("a board in a team the user isn't in stays not found (cross-account)", async () => {
  const { client } = await twoTeams();
  const stranger = await createAccount("Stranger");
  const { board } = await seedBoard(stranger.execute);
  const result = await client.callTool({ name: "boards_get", arguments: { boardId: board.id } });
  expect(result.isError).toBe(true);
  expect(text(result)).toMatch(/not found/i);
});

test("prompts and resources work across teams", async () => {
  const { board, client } = await twoTeams();
  const triage = await client.getPrompt({ name: "triage_board", arguments: { board: board.name } });
  expect((triage.messages[0]!.content as { text: string }).text).toMatch(/Members: \[/);
  const plan = await client.getPrompt({ name: "plan_my_day", arguments: { team: "Side Co" } });
  expect((plan.messages[0]!.content as { text: string }).text).toMatch(/^Help me plan my day in Tuesday\./);
  const { resources } = await client.listResources();
  expect(resources.some((r) => r.uri === `tuesday://board/${board.id}`)).toBe(true);
  expect(resources.some((r) => r.uri.startsWith("tuesday://my-work/"))).toBe(false);
});
