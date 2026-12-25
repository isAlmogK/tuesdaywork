import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { actions } from "../src/actions/index.ts";
import { describeActions } from "../src/runtime/describe.ts";
import { TuesdayError } from "../src/runtime/errors.ts";

test("every agent-facing action is described with JSON schemas for its input and output", () => {
  const infos = describeActions();
  const agentFacing = Object.values(actions).filter((a) => !("uiOnly" in a && a.uiOnly)).map((a) => a.name);
  expect(infos.map((i) => i.name).sort()).toEqual(agentFacing.sort());
  for (const info of infos) {
    expect(info.inputSchema.type, info.name).toBe("object");
    expect(info.outputSchema.type, info.name).toBe("object");
    expect(JSON.parse(JSON.stringify(info)), info.name).toEqual(info);
  }
});

test("schemas carry Zod's constraints and the action's kind and role", () => {
  const update = describeActions().find((i) => i.name === "items.update")!;
  expect(update).toMatchObject({
    kind: "write",
    role: "member",
    inputSchema: { required: ["itemId"], properties: { itemId: { type: "string", format: "uuid" } } },
  });
  const list = describeActions().find((i) => i.name === "activity.list")!;
  expect(list.inputSchema).toMatchObject({ properties: { limit: { type: "integer", default: 50, maximum: 200 } } });
});

test("@tuesday/core/errors exposes TuesdayError without the rest of core", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { exports: Record<string, string> };
  expect(pkg.exports["./errors"]).toBe("./src/runtime/errors.ts");
  const entry = (await import(new URL(`../${pkg.exports["./errors"]}`, import.meta.url).href)) as { TuesdayError: unknown };
  expect(entry.TuesdayError).toBe(TuesdayError);
});

test("UI-only actions (tokens.*, connections.*, settings.*) are hidden from agents: MCP tools, REST's action list and llms.txt", () => {
  const uiOnly: string[] = Object.values(actions).filter((a) => "uiOnly" in a && a.uiOnly).map((a) => a.name).sort();
  expect(uiOnly).toEqual([
    "automations.createSenderItem", "calendar.connect", "calendar.disconnect", "calendarSync.enable", "connections.disconnect",
    "connections.list", "export.manifest", "export.records", "files.create", "import.upload", "lookupSources.connect", "lookupSources.disconnect", "lookupSources.list",
    "lookupSources.test", "lookupSources.update", "mailboxes.connect", "mailboxes.disconnect", "mailboxes.setBoardDefault",
    "mailboxes.update", "settings.getAi", "settings.setAiKey", "tokens.create", "tokens.list", "tokens.remove", "tokens.revoke",
  ]);
  expect(describeActions().filter((i) => uiOnly.includes(i.name))).toEqual([]);
});
