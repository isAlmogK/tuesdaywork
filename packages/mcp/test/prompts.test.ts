import { expect, test } from "vitest";
import { createCompleters } from "../src/completions.ts";
import { connect, createAccount, seedBoard } from "./helpers.ts";

const promptText = (result: { messages: { content: unknown }[] }) => (result.messages[0]!.content as { text: string }).text;

test("triage_board and standup are listed with their arguments", async () => {
  const { execute } = await createAccount();
  const { client } = await connect(execute);
  const { prompts } = await client.listPrompts();
  expect(prompts.map((p) => [p.name, p.arguments?.map((a) => `${a.name}${a.required ? "!" : ""}`)])).toEqual([
    ["triage_board", ["board!", "group", "status", "owner"]],
    ["standup", ["hours", "team"]],
    ["plan_my_day", ["team"]],
    ["shutdown", ["team"]],
    ["copy_from_monday", ["board", "workspace"]],
    ["copy_board", ["source", "workspace"]],
    ["create_automation", ["board!", "rule"]],
  ]);
});

test("plan_my_day and shutdown build from My Work", async () => {
  const { execute } = await createAccount("Dana Tester");
  const { client } = await connect(execute);
  expect(promptText(await client.getPrompt({ name: "plan_my_day", arguments: {} }))).toMatch(/^Help me plan my day in Tuesday\./);
  expect(promptText(await client.getPrompt({ name: "shutdown", arguments: {} }))).toMatch(/^Help me shut down my day in Tuesday\./);
});

test("triage_board builds a request from the board's data", async () => {
  const { execute } = await createAccount();
  await seedBoard(execute);
  const { client } = await connect(execute);
  const body = promptText(await client.getPrompt({ name: "triage_board", arguments: { board: "Launch", status: "Stuck" } }));
  expect(body).toMatch(/^Triage the Tuesday board "Launch" \(id [0-9a-f-]{36}\)\./);
  expect(body).toContain('Only look at items whose status is "Stuck".');
  expect(body).toContain("Write spec");
  await expect(client.getPrompt({ name: "triage_board", arguments: { board: "Nope" } })).rejects.toThrow(/Board "Nope" not found/);
});

test("standup lists recent activity with people's names", async () => {
  const { execute } = await createAccount("Dana Tester");
  await seedBoard(execute);
  const { client } = await connect(execute);
  const body = promptText(await client.getPrompt({ name: "standup", arguments: {} }));
  expect(body).toMatch(/^Write a standup from the Tuesday activity of the last 24 hours\./);
  expect(body).toMatch(/Dana Tester \(via mcp\): items\.create item "Write spec"/);
});

test("prompt arguments complete board, group, status label and person names", async () => {
  const { execute } = await createAccount("Dana Tester");
  await seedBoard(execute);
  const { client } = await connect(execute);
  const values = async (name: string, value: string) =>
    (await client.complete({ ref: { type: "ref/prompt", name: "triage_board" }, argument: { name, value }, context: { arguments: { board: "Launch" } } })).completion.values;
  expect(await values("board", "lau")).toEqual(["Launch"]);
  expect(await values("group", "")).toEqual(["Tasks"]);
  expect(await values("status", "")).toEqual(["To Do", "In Progress", "Stuck", "Backlog", "Done"]);
  expect(await values("owner", "dana")).toEqual(["Dana Tester"]);
});

test("column names complete too, for later prompts", async () => {
  const { execute } = await createAccount();
  await seedBoard(execute);
  const complete = createCompleters(execute);
  expect(await complete.column("d", "Launch")).toEqual(["Due date"]);
  expect(await complete.group("", "No such board")).toEqual([]);
});

test("copy_from_monday and copy_board explain the description, the value rules and the import tools", async () => {
  const { execute } = await createAccount();
  const { workspace } = await seedBoard(execute);
  const { client } = await connect(execute);
  const monday = promptText(await client.getPrompt({ name: "copy_from_monday", arguments: { board: "Q4 Roadmap", workspace: "ops" } }));
  expect(monday).toMatch(/^Copy a board from monday\.com into Tuesday\./);
  expect(monday).toContain('Read the monday board "Q4 Roadmap" with monday\'s MCP tools');
  expect(monday).toContain(`Import into the Tuesday workspace "Ops" (id ${workspace.id}).`);
  for (const phrase of ["people by email", "YYYY-MM-DD", "import_start", "import_run", "items[12].values.Status", "20,000 rows", "100 KB", "boardId"]) expect(monday).toContain(phrase);
  expect(monday).not.toContain("Imports always create a new board");
  expect(monday).toContain("location → location");
  expect(monday).toContain("give a column titled Priority");

  const other = promptText(await client.getPrompt({ name: "copy_board", arguments: { source: "the attached spreadsheet" } }));
  expect(other).toMatch(/^Copy a board into Tuesday from the attached spreadsheet\./);
  expect(other).toContain("Ask me which Tuesday workspace to import into.");
  expect(other).toContain(`"Ops" (id ${workspace.id})`);
  expect(await createCompleters(execute).workspace("op")).toEqual(["Ops"]);
});

test("create_automation gives the board, its people and its rules, and asks to confirm before saving", async () => {
  const { execute } = await createAccount("Dana Tester");
  await seedBoard(execute);
  const { client } = await connect(execute);
  const body = promptText(await client.getPrompt({ name: "create_automation", arguments: { board: "launch", rule: "when Status is Stuck, notify the owner" } }));
  expect(body).toMatch(/^Set up an automation rule on the Tuesday board "Launch" \(id [0-9a-f-]{36}\)\./);
  expect(body).toContain('The rule I want: "when Status is Stuck, notify the owner".');
  for (const phrase of ["automations_create", "confirm", "Dana Tester", "Stuck", "Existing rules: none"]) expect(body).toContain(phrase);
  expect(body).toContain("Sender lookups: []");
  expect(body).toContain("email_from_unknown");
  expect(body).toContain("none is connected");
  // Replies: the team's AI labels each reply; the agent reads them with replies_list and can use the label in a rule.
  for (const phrase of ["replies_list", "labelled by the team's AI", "reply.label", "email_received", "reply_summary"]) expect(body).toContain(phrase);

  const open = promptText(await client.getPrompt({ name: "create_automation", arguments: { board: "Launch" } }));
  expect(open).toContain("Ask me what the rule should do");
  await expect(client.getPrompt({ name: "create_automation", arguments: { board: "Nope" } })).rejects.toThrow(/Board "Nope" not found/);
});
