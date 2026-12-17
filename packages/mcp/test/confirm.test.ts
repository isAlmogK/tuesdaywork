import type { ActionOutput } from "@tuesday/core";
import { expect, test } from "vitest";
import { connect, createAccount, seedBoard, text } from "./helpers.ts";

test("destructive tools ask the user through elicitation", async () => {
  const { execute } = await createAccount();
  const { item } = await seedBoard(execute);
  const { client, elicited } = await connect(execute, { elicit: "accept" });
  const result = await client.callTool({ name: "items_delete", arguments: { itemId: item.id } });
  expect(result.structuredContent).toEqual({ deleted: true });
  expect(elicited).toEqual([expect.stringMatching(/^items\.delete is destructive .* Go ahead\?$/)]);
});

test("when the user declines, nothing changes", async () => {
  const { execute } = await createAccount();
  const { item } = await seedBoard(execute);
  const { client } = await connect(execute, { elicit: "decline" });
  const result = await client.callTool({ name: "items_delete", arguments: { itemId: item.id } });
  expect(result.isError).toBe(true);
  expect(text(result)).toContain("Cancelled: the user did not confirm. Nothing changed.");
  expect(await execute("items.get", { itemId: item.id })).toMatchObject({ id: item.id });
});

test("clients without elicitation get a dry run and must call again with confirm: true", async () => {
  const { execute } = await createAccount();
  const { item } = await seedBoard(execute);
  const { client } = await connect(execute);
  const dryRun = await client.callTool({ name: "items_delete", arguments: { itemId: item.id } });
  expect(dryRun.isError).toBe(true);
  expect(text(dryRun)).toContain("Needs confirmation (dry run, nothing changed)");
  expect(text(dryRun)).toContain('\\"confirm\\": true');
  expect(await execute("items.get", { itemId: item.id })).toMatchObject({ id: item.id });
  const confirmed = await client.callTool({ name: "items_delete", arguments: { itemId: item.id, confirm: true } });
  expect(confirmed.structuredContent).toEqual({ deleted: true });
});

test("bulk updates over 20 items need confirmation; 20 or fewer don't", async () => {
  const { execute } = await createAccount();
  const { board } = await seedBoard(execute);
  const notes = (await execute("columns.create", { boardId: board.id, type: "text", title: "Notes" })) as ActionOutput<"columns.create">;
  const ids: string[] = [];
  for (let i = 0; i < 21; i++) ids.push(((await execute("items.create", { boardId: board.id, name: `Task ${i}` })) as { id: string }).id);
  const { client } = await connect(execute);

  const twenty = await client.callTool({ name: "items_bulkUpdate", arguments: { itemIds: ids.slice(0, 20), values: { [notes.id]: "x" } } });
  expect(twenty.isError).toBeFalsy();
  const many = await client.callTool({ name: "items_bulkUpdate", arguments: { itemIds: ids, values: { [notes.id]: "y" } } });
  expect(text(many)).toContain("items.bulkUpdate will change 21 items.");
  const confirmed = await client.callTool({ name: "items_bulkUpdate", arguments: { itemIds: ids, values: { [notes.id]: "y" }, confirm: true } });
  expect((confirmed.structuredContent as { items: unknown[] }).items).toHaveLength(21);
});

test("bulk moves over 20 items need confirmation; 20 or fewer don't", async () => {
  const { execute } = await createAccount();
  const { board } = await seedBoard(execute);
  const later = (await execute("groups.create", { boardId: board.id, name: "Later" })) as { id: string };
  const ids: string[] = [];
  for (let i = 0; i < 21; i++) ids.push(((await execute("items.create", { boardId: board.id, name: `Task ${i}` })) as { id: string }).id);
  const { client } = await connect(execute);

  const twenty = await client.callTool({ name: "items_bulkMove", arguments: { itemIds: ids.slice(0, 20), groupId: later.id } });
  expect(twenty.isError).toBeFalsy();
  const many = await client.callTool({ name: "items_bulkMove", arguments: { itemIds: ids, groupId: later.id } });
  expect(text(many)).toContain("items.bulkMove will change 21 items.");
  expect(((await execute("items.get", { itemId: ids[20]! })) as { groupId: string }).groupId).not.toBe(later.id);
  const confirmed = await client.callTool({ name: "items_bulkMove", arguments: { itemIds: ids, groupId: later.id, confirm: true } });
  expect((confirmed.structuredContent as { items: unknown[] }).items).toHaveLength(21);
});

test("bulk delete is destructive, so it always asks", async () => {
  const { execute } = await createAccount();
  const { item } = await seedBoard(execute);
  const { client } = await connect(execute);
  const dryRun = await client.callTool({ name: "items_bulkDelete", arguments: { itemIds: [item.id] } });
  expect(text(dryRun)).toContain("Needs confirmation (dry run, nothing changed): items.bulkDelete is destructive");
  expect(await execute("items.get", { itemId: item.id })).toMatchObject({ id: item.id });
  const confirmed = await client.callTool({ name: "items_bulkDelete", arguments: { itemIds: [item.id], confirm: true } });
  expect(confirmed.structuredContent).toEqual({ deleted: 1 });
});

test("only tools that may need confirmation advertise the confirm flag", async () => {
  const { execute } = await createAccount();
  const { client } = await connect(execute);
  const { tools } = await client.listTools();
  const props = (name: string) => (tools.find((t) => t.name === name)!.inputSchema.properties ?? {}) as Record<string, unknown>;
  expect(props("items_delete").confirm).toMatchObject({ type: "boolean" });
  expect(props("items_bulkUpdate").confirm).toMatchObject({ type: "boolean" });
  expect(props("items_bulkMove").confirm).toMatchObject({ type: "boolean" });
  expect(props("items_bulkDelete").confirm).toMatchObject({ type: "boolean" });
  expect(props("items_get").confirm).toBeUndefined();
});
