import { expect, test } from "vitest";
import { resourceUrisForEvent } from "../src/resources.ts";
import { connect, createAccount, seedBoard } from "./helpers.ts";

const body = (result: { contents: unknown[] }) => JSON.parse((result.contents[0] as { text: string }).text);

test("workspace, board and item resources are templates; workspaces and boards are listed", async () => {
  const { execute } = await createAccount();
  const { workspace, board } = await seedBoard(execute);
  const { client } = await connect(execute);
  const { resourceTemplates } = await client.listResourceTemplates();
  expect(resourceTemplates.map((t) => t.uriTemplate)).toEqual([
    "tuesday://workspace/{id}", "tuesday://board/{id}", "tuesday://item/{id}", "tuesday://my-work/{id}", "tuesday://doc/{id}",
  ]);
  const { resources } = await client.listResources();
  expect(resources).toEqual(expect.arrayContaining([
    expect.objectContaining({ uri: `tuesday://workspace/${workspace.id}`, name: "Ops" }),
    expect.objectContaining({ uri: `tuesday://board/${board.id}`, name: "Launch" }),
  ]));
});

test("reading a board returns its groups, columns and items", async () => {
  const { execute } = await createAccount();
  const { board } = await seedBoard(execute);
  const { client } = await connect(execute);
  const result = await client.readResource({ uri: `tuesday://board/${board.id}` });
  expect(result.contents[0]).toMatchObject({ uri: `tuesday://board/${board.id}`, mimeType: "application/json" });
  expect(body(result)).toMatchObject({ name: "Launch", groups: [{ name: "Tasks" }], items: [{ name: "Write spec" }] });
});

test("reading an item returns its comments; reading a workspace returns its boards", async () => {
  const { execute } = await createAccount();
  const { workspace, item } = await seedBoard(execute);
  await execute("comments.create", { itemId: item.id, body: "First!" });
  const { client } = await connect(execute);
  expect(body(await client.readResource({ uri: `tuesday://item/${item.id}` }))).toMatchObject({ name: "Write spec", comments: [{ body: "First!" }] });
  expect(body(await client.readResource({ uri: `tuesday://workspace/${workspace.id}` }))).toMatchObject({ name: "Ops", boards: [{ name: "Launch" }] });
});

test("unknown ids and other accounts' resources are not found", async () => {
  const a = await createAccount();
  const b = await createAccount();
  const { board } = await seedBoard(a.execute);
  const { client } = await connect(b.execute);
  await expect(client.readResource({ uri: `tuesday://board/${board.id}` })).rejects.toMatchObject({ code: -32602 });
  await expect(client.readResource({ uri: "tuesday://item/not-a-uuid" })).rejects.toMatchObject({ code: -32602 });
});

test("my-work is listed for the caller and another user's id is not found", async () => {
  const { execute } = await createAccount();
  const { client } = await connect(execute);
  const { resources } = await client.listResources();
  const mine = resources.find((r) => r.uri.startsWith("tuesday://my-work/"))!;
  expect(mine.name).toBe("My Work");
  const read = await client.readResource({ uri: mine.uri });
  expect(JSON.parse((read.contents[0] as { text: string }).text)).toMatchObject({ focus: [], items: [] });
  await expect(client.readResource({ uri: "tuesday://my-work/someone-else" })).rejects.toThrow();
});

test("my_work.changed events notify the my-work resource", () => {
  expect(resourceUrisForEvent({ payload: { myWorkUserId: "u1" } })).toContain("tuesday://my-work/u1");
});

test("events map to the resources they change", () => {
  expect(resourceUrisForEvent({ payload: { itemId: "i1", boardId: "b1" } })).toEqual(["tuesday://board/b1", "tuesday://item/i1"]);
  expect(resourceUrisForEvent({ payload: { boardId: "b2", workspaceId: "w1" } })).toEqual(["tuesday://workspace/w1", "tuesday://board/b2"]);
  expect(resourceUrisForEvent({ payload: { activityId: "x" } })).toEqual([]);
});

test("reading a doc returns its body and links; docs are listed; doc events notify the doc", async () => {
  const { execute } = await createAccount();
  const { workspace, item } = await seedBoard(execute);
  const doc = (await execute("docs.create", { workspaceId: workspace.id, title: "Plan", body: `See tuesday://item/${item.id}` })) as { id: string };
  const { client } = await connect(execute);
  const result = await client.readResource({ uri: `tuesday://doc/${doc.id}` });
  expect(body(result)).toMatchObject({ title: "Plan", body: `See tuesday://item/${item.id}`, links: [{ itemId: item.id, name: "Write spec" }] });
  const { resources } = await client.listResources();
  expect(resources).toEqual(expect.arrayContaining([expect.objectContaining({ uri: `tuesday://doc/${doc.id}`, name: "Plan" })]));
  expect(resourceUrisForEvent({ payload: { docId: "d1", workspaceId: "w1" } })).toEqual(["tuesday://workspace/w1", "tuesday://doc/d1"]);

  const other = await createAccount();
  const { client: theirs } = await connect(other.execute);
  await expect(theirs.readResource({ uri: `tuesday://doc/${doc.id}` })).rejects.toThrow();
});
