import { beforeEach, expect, test } from "vitest";
import { fakeLookup, GOOD_KEY } from "./fake-lookup.ts";
import { fakeMail } from "./fake-mailbox.ts";
import { createTestAccount } from "./helpers.ts";

beforeEach(() => {
  fakeLookup.reset();
  fakeMail.reset();
});

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const group = (await a.call("boards.get", { boardId: board.id })).groups[0]!;
  const col = (type: string, title: string, scope: "item" | "subitem" = "item") => a.call("columns.create", { boardId: board.id, type, title, scope } as never);
  const companyEmail = await col("email", "Company Email");
  const website = await col("link", "Website");
  const followUp = await col("date", "Follow Up");
  const assigned = await col("people", "Assigned");
  const campaign = await col("text", "Campaign");
  const contactEmail = await col("email", "Email", "subitem");
  const contactTitle = await col("text", "Title", "subitem");
  const { source } = await a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  /** The recipe's first rule, with overrides. */
  const rule = (over: Record<string, unknown> = {}) => ({
    boardId: board.id, name: "New lead from a cold email reply",
    trigger: { type: "email_from_unknown", lookup: { sourceId: source.id } },
    conditions: [{ field: "lookup.interest", op: "is_not", value: "not_interested" }],
    actions: [
      { type: "create_item", groupId: group.id, name: "{lookup.company | sender.name | sender.email}",
        values: { [website.id]: { url: "{lookup.website}" }, [followUp.id]: "today", [assigned.id]: "creator", [campaign.id]: "{lookup.campaign}" } },
      { type: "create_subitem", name: "{lookup.name | sender.name}", values: { [contactEmail.id]: "{sender.email}", [contactTitle.id]: "{lookup.title}" } },
      { type: "notify", person: a.userId, message: "New lead: {item} replied" },
    ],
    ...over,
  });
  return { a, board, group, companyEmail, website, followUp, assigned, campaign, contactEmail, contactTitle, source, rule };
}

const fieldsOf = async (p: Promise<unknown>): Promise<Record<string, string>> => {
  const err = (await p.then(() => { throw new Error("saved"); }, (e: unknown) => e)) as { code: string; details: { fields: Record<string, string> } };
  expect(err.code).toBe("invalid");
  return err.details.fields;
};

test("saves an email rule with a lookup, lookup conditions and variables, and reads it back as a sentence", async () => {
  const s = await setup();
  const saved = await s.a.call("automations.create", s.rule() as never);
  expect(saved.sentence).toBe(
    "When an email arrives from someone not on this board, looked up in Instantly, and only if the lookup's interest is not “not interested”, "
    + "then create the item “{lookup.company | sender.name | sender.email}” in " + s.group.name + ", add the subitem “{lookup.name | sender.name}” and notify Owner",
  );
  expect(saved.problems).toEqual([]);
});

test("refuses a rule that never puts {sender.email} in an Email column", async () => {
  const s = await setup();
  const actions = [{ type: "create_item", groupId: s.group.id, name: "{sender.name}", values: { [s.campaign.id]: "{sender.email}" } }];
  expect(await fieldsOf(s.a.call("automations.create", s.rule({ actions }) as never)))
    .toEqual({ actions: "Put {sender.email} in an Email column, so the sender's emails land on the item." });
  // On the item itself is as good as on a subitem.
  const onItem = [{ type: "create_item", groupId: s.group.id, name: "{sender.name}", values: { [s.companyEmail.id]: "{sender.email}" } }];
  await expect(s.a.call("automations.create", s.rule({ actions: onItem }) as never)).resolves.toMatchObject({ enabled: true });
});

test("refuses what an email rule can't do", async () => {
  const s = await setup();
  const item = { type: "create_item", groupId: s.group.id, name: "{sender.name}", values: { [s.companyEmail.id]: "{sender.email}" } };
  const other = await s.a.call("boards.create", { workspaceId: (await s.a.call("workspaces.list", {})).workspaces[0]!.id, name: "Other" });
  const otherGroup = (await s.a.call("boards.get", { boardId: other.id })).groups[0]!;
  const save = (over: Record<string, unknown>) => fieldsOf(s.a.call("automations.create", s.rule(over) as never));

  expect(await save({ actions: [item, { type: "post_comment", body: "hi" }] }))
    .toMatchObject({ "actions.1.type": "A rule that starts with an email can create an item, add a subitem to it, notify someone or call a webhook." });
  expect(await save({ actions: [{ ...item, boardId: other.id, groupId: otherGroup.id }] }))
    .toMatchObject({ "actions.0.boardId": "Create the item on this board: the mailbox is connected here." });
  expect(await save({ actions: [{ type: "create_subitem", name: "x", values: { [s.contactEmail.id]: "{sender.email}" } }] }))
    .toMatchObject({ "actions.0.type": "Add the subitem after a Create an item step: it goes on the item this rule creates." });
  expect(await save({ actions: [{ type: "notify", person: s.a.userId, message: "hi" }, item] }))
    .toMatchObject({ "actions.0.type": "Notify needs a Create an item step before it, so the Inbox entry has an item to open." });
  expect(await save({ actions: [{ ...item, values: { ...item.values, [s.campaign.id]: "{sender.phone}" } }] }))
    .toMatchObject({ "actions.0.values": "Campaign: {sender.phone} isn't a variable. Use {sender.email}, {sender.name}, {lookup.company} and the like." });
  expect(await save({ conditions: [{ columnId: s.campaign.id, op: "is_empty" }] }))
    .toMatchObject({ "conditions.0.columnId": "A rule that starts with an email has no item yet. Use lookup conditions." });
  expect(await save({ conditions: [{ field: "lookup.interest", op: "is", value: "keen" }] }))
    .toMatchObject({ "conditions.0.value": "Interest is one of: interested, not_interested, out_of_office, wrong_person, unsubscribed, meeting_booked, other." });
  expect(await save({ trigger: { type: "email_from_unknown" } }))
    .toMatchObject({ "conditions.0.field": "Add a lookup to the trigger first: without one there is nothing to check." });
});

test("a lookup that isn't this team's is refused, and other rules can't use lookup conditions", async () => {
  const s = await setup();
  const other = (await createTestAccount()).via("ui");
  const theirs = (await other.call("lookupSources.connect", { kind: "instantly", name: "Theirs", apiKey: GOOD_KEY })).source;
  expect(await fieldsOf(s.a.call("automations.create", s.rule({ trigger: { type: "email_from_unknown", lookup: { sourceId: theirs.id } } }) as never)))
    .toMatchObject({ "trigger.lookup.sourceId": `No lookup ${theirs.id} in this team. Add one in Settings → Email.` });
  expect(await fieldsOf(s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "item_created" }, conditions: [{ field: "lookup.interest", op: "is", value: "interested" }],
    actions: [{ type: "post_comment", body: "hi" }],
  } as never))).toMatchObject({ "conditions.0.field": "Lookup conditions work only on rules that start with an email from someone not on this board." });
});

test("the rule list says which lookups exist and whether the board has a mailbox", async () => {
  const s = await setup();
  const before = await s.a.call("automations.list", { boardId: s.board.id });
  expect(before.lookupSources).toEqual([{ id: s.source.id, name: "Instantly", kind: "instantly", status: "active" }]);
  expect(before.mailboxConnected).toBe(false);
  await s.a.call("mailboxes.connect", { address: "sales@x.test", name: "Alex", password: "abcd efgh ijkl mnop", boardId: s.board.id } as never);
  expect((await s.a.call("automations.list", { boardId: s.board.id })).mailboxConnected).toBe(true);
  // Settings → Email names the rules that use a lookup, before it is removed. A rule without a name is named by its board.
  await s.a.call("automations.create", s.rule() as never);
  await s.a.call("automations.create", s.rule({ name: "" }) as never);
  await s.a.call("automations.create", s.rule({ trigger: { type: "email_from_unknown" }, conditions: [] }) as never);
  expect((await s.a.call("lookupSources.list", {})).sources).toMatchObject([{ id: s.source.id, rules: ["New lead from a cold email reply", "A rule on Pipeline"] }]);
});
