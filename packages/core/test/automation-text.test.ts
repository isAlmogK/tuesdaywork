import { readFileSync } from "node:fs";
import { describe, expect, it, test } from "vitest";
import { z } from "zod";
import {
  allowedActionTypes, type BoardShape, carryPlan, describeCondition, describeRule, describeTrigger, describeValue, displayValue, fillTemplate,
  isEmailAddress, isMailVariable, mailVariables, matchLabel, ruleProblems, SCHEDULE_ACTION_TYPES, type TeamBoardShape, variablesIn,
} from "../src/automation-text.ts";

const board: BoardShape = {
  name: "Launch",
  columns: [
    { id: "c-status", title: "Status", type: "status", scope: "item", settings: { labels: [{ id: "l-done", name: "Done", color: "green" }, { id: "l-stuck", name: "Stuck", color: "red" }], doneLabelId: "l-done" } },
    { id: "c-prio", title: "Priority", type: "priority", scope: "item", settings: { labels: [{ id: "p-high", name: "High", color: "orange" }] } },
    { id: "c-owner", title: "Owner", type: "people", scope: "item", settings: { multiple: true } },
    { id: "c-due", title: "Due date", type: "date", scope: "item", settings: { includeTime: false, highlightOverdue: true } },
    { id: "c-notes", title: "Notes", type: "text", scope: "item", settings: {} },
    { id: "s-status", title: "Status", type: "status", scope: "subitem", settings: { labels: [] } },
  ],
  groups: [{ id: "g-tasks", name: "Tasks" }, { id: "g-done", name: "Done" }],
  members: [{ userId: "u-ana", name: "Ana" }, { userId: "u-bo", name: "Bo" }],
};

test("the e2e rule reads as one sentence", () => {
  expect(describeRule({
    trigger: { type: "column_changed", columnId: "c-status", to: "l-done" },
    conditions: [],
    actions: [{ type: "move_to_group", groupId: "g-done" }],
  }, board)).toBe("When Status changes to Done, move the item to Done");
});

test("conditions read 'and only if', and several actions are joined with and", () => {
  expect(describeRule({
    trigger: { type: "item_created" },
    conditions: [{ columnId: "c-prio", op: "is", value: "p-high" }, { columnId: "c-owner", op: "is_not_empty" }, { columnId: "c-due", op: "before", value: "today" }],
    actions: [{ type: "assign_person", columnId: "c-owner", person: "creator" }, { type: "post_comment", body: "Hi" }, { type: "notify", person: "c-owner", message: "x" }],
  }, board)).toBe("When an item is created, and only if Priority is High, Owner is not empty and Due date is before today, then assign the item's creator in Owner, post a comment and notify the people in Owner");
});

test("every trigger and action has a sentence", () => {
  const one = (trigger: Parameters<typeof describeRule>[0]["trigger"], action: Parameters<typeof describeRule>[0]["actions"][number]) =>
    describeRule({ trigger, conditions: [], actions: [action] }, board);
  expect(one({ type: "column_changed", columnId: "c-notes" }, { type: "set_column", columnId: "c-notes", value: "ok" })).toBe("When Notes changes, set Notes to “ok”");
  expect(one({ type: "moved_to_group", groupId: "g-done" }, { type: "set_column", columnId: "c-status", value: "l-done" })).toBe("When an item moves to Done, set Status to Done");
  expect(one({ type: "subitems_done" }, { type: "create_subitem", name: "Review {item}" })).toBe("When all subitems are done, add the subitem “Review {item}”");
  expect(one({ type: "comment_added" }, { type: "notify", person: "u-ana", message: "x" })).toBe("When a comment is added, notify Ana");
  expect(one({ type: "date_arrives", columnId: "c-due", offsetDays: 0, time: "09:00" }, { type: "notify", person: "u-bo", message: "x" })).toBe("When Due date arrives at 09:00, notify Bo");
  expect(one({ type: "date_arrives", columnId: "c-due", offsetDays: -2, time: "08:30" }, { type: "post_comment", body: "x" })).toBe("When it's 2 days before Due date, at 08:30, post a comment");
  expect(one({ type: "date_arrives", columnId: "c-due", offsetDays: 1, time: "17:00" }, { type: "post_comment", body: "x" })).toBe("When it's 1 day after Due date, at 17:00, post a comment");
  expect(one({ type: "schedule", every: "week", days: [5, 1], time: "09:00" }, { type: "create_item", groupId: "g-tasks", name: "Weekly check-in" })).toBe("Every Monday and Friday at 09:00, create the item “Weekly check-in” in Tasks");
  expect(one({ type: "schedule", every: "day", time: "07:15" }, { type: "webhook", url: "https://hooks.example.com/t" })).toBe("Every day at 07:15, call a webhook at hooks.example.com");
  expect(one({ type: "schedule", every: "hours", hours: 1 }, { type: "webhook", url: "https://a.example" })).toBe("Every hour, call a webhook at a.example");
  expect(one({ type: "schedule", every: "hours", hours: 3 }, { type: "webhook", url: "https://a.example" })).toBe("Every 3 hours, call a webhook at a.example");
});

test("deleted columns, groups, labels and people show in the sentence and in ruleProblems", () => {
  const rule = {
    name: "",
    trigger: { type: "column_changed" as const, columnId: "c-gone" },
    conditions: [{ columnId: "c-status", op: "is" as const, value: "l-gone" }],
    actions: [
      { type: "move_to_group" as const, groupId: "g-gone" },
      { type: "notify" as const, person: "u-left", message: "x" },
      { type: "set_column" as const, columnId: "c-owner", value: ["u-left"] },
    ],
  };
  expect(describeRule(rule, board)).toBe("When a deleted column changes, and only if Status is a deleted label, then move the item to a deleted group, notify a former member and set Owner to a former member");
  expect(ruleProblems(rule, board)).toEqual([
    "Trigger: the column was deleted",
    "Condition 1: the Status label was deleted",
    "Action 1: the group was deleted",
    "Action 2: the person left the team",
    "Action 3: a person in Owner left the team",
  ]);
  expect(ruleProblems({ trigger: { type: "item_created" }, conditions: [], actions: [{ type: "assign_person", columnId: "c-owner", person: "creator" }] }, board)).toEqual([]);
});

test("templates, schedule actions and no imports", () => {
  expect(fillTemplate("{item} on {board}: {item}", { item: "Ship", board: "Launch" })).toBe("Ship on Launch: Ship");
  expect(allowedActionTypes("schedule")).toEqual([...SCHEDULE_ACTION_TYPES]);
  expect(allowedActionTypes("schedule")).toEqual(["create_item", "notify", "webhook", "send_email", "reply_summary"]);
  expect(allowedActionTypes("item_created")).toHaveLength(10);
  expect(allowedActionTypes("item_created")).not.toContain("reply_summary");
  expect(allowedActionTypes("email_received")).toEqual(allowedActionTypes("item_created"));
  const source = readFileSync(new URL("../src/automation-text.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/^\s*import\s/m);
});

const sales: TeamBoardShape = {
  id: "b-sales", name: "Sales Pipeline", groups: [{ id: "g-new", name: "New" }],
  columns: [
    { id: "x-status", title: " status ", type: "status", scope: "item", settings: { labels: [{ id: "x-done", name: "DONE", color: "green" }, { id: "x-demo", name: "Demo/Meeting", color: "blue" }] } },
    { id: "x-notes", title: "Notes", type: "long_text", scope: "item", settings: {} },
  ],
};
const team: BoardShape = {
  ...board, id: "b-launch",
  boards: [{ id: "b-launch", name: "Launch", groups: board.groups, columns: board.columns }, sales, { id: "b-leads", name: "Leads", groups: [], columns: [] }],
  forms: [{ id: "f-demo", title: "Demo Request" }],
};
type RuleOf = Parameters<typeof describeRule>[0];
const sentence = (trigger: RuleOf["trigger"], action: RuleOf["actions"][number]) => describeRule({ trigger, conditions: [], actions: [action] }, team);

test("forms, other boards and email read as sentences", () => {
  expect(sentence({ type: "item_created", formId: "f-demo" }, { type: "send_email", to: "u-ana", subject: "New {item}", body: "x" }))
    .toBe("When the Demo Request form is submitted, email Ana");
  expect(sentence({ type: "item_created" }, { type: "send_email", to: "c-owner", subject: "s", body: "b" })).toBe("When an item is created, email the people in Owner");
  expect(sentence({ type: "column_changed", columnId: "c-status", to: "l-done" }, { type: "move_to_board", boardId: "b-sales", groupId: "g-new" }))
    .toBe("When Status changes to Done, move the item to New on Sales Pipeline");
  expect(sentence({ type: "moved_to_board" }, { type: "set_column", columnId: "c-status", value: "l-done" })).toBe("When an item is moved to this board, set Status to Done");
  expect(sentence({ type: "moved_to_board", fromBoardId: "b-leads" }, { type: "post_comment", body: "x" })).toBe("When an item is moved to this board from Leads, post a comment");
  expect(sentence({ type: "item_created" }, { type: "create_item", boardId: "b-sales", groupId: "g-new", name: "Follow up {item}", copyValues: true }))
    .toBe("When an item is created, create the item “Follow up {item}” in New on Sales Pipeline with this item's values");
  expect(sentence({ type: "item_created" }, { type: "create_item", boardId: "b-launch", groupId: "g-done", name: "Copy" })).toBe("When an item is created, create the item “Copy” in Done");
});

test("deleted forms, boards and groups elsewhere show in the sentence and in ruleProblems", () => {
  const rule = {
    trigger: { type: "item_created" as const, formId: "f-gone" },
    conditions: [],
    actions: [
      { type: "move_to_board" as const, boardId: "b-gone", groupId: "g-x" },
      { type: "move_to_board" as const, boardId: "b-sales", groupId: "g-gone" },
      { type: "create_item" as const, boardId: "b-sales", groupId: "g-new", name: "x", values: { "c-gone": "v" } },
      { type: "send_email" as const, to: "u-left", subject: "s", body: "b" },
    ],
  };
  expect(describeRule(rule, team)).toBe(
    "When a deleted form is submitted, move the item to a deleted group on a deleted board, move the item to a deleted group on Sales Pipeline, create the item “x” in New on Sales Pipeline and email a former member",
  );
  expect(ruleProblems(rule, team)).toEqual([
    "Trigger: the form was deleted",
    "Action 1: the board was deleted",
    "Action 2: the group was deleted",
    "Action 3: the column was deleted",
    "Action 4: the person left the team",
  ]);
  expect(ruleProblems({ trigger: { type: "moved_to_board", fromBoardId: "b-gone" }, conditions: [], actions: [{ type: "post_comment", body: "x" }] }, team))
    .toEqual(["Trigger: the board was deleted"]);
  // Without the team's boards and forms (an older caller), nothing elsewhere is judged.
  expect(describeRule(rule, board)).toBe(
    "When a form is submitted, move the item to a group on another board, move the item to a group on another board, create the item “x” in a group on another board and email a former member",
  );
  expect(ruleProblems(rule, board)).toEqual(["Action 4: the person left the team"]);
});

test("templates fill {Column title}, values read as plain text, and columns carry over by title and type", () => {
  expect(fillTemplate("New {item} on {board}: {email} ({Status}) {Unknown}", { item: "Acme", board: "Leads", columns: { email: "a@b.co", status: "Done" } }))
    .toBe("New Acme on Leads: a@b.co (Done) {Unknown}");
  const col = (id: string) => board.columns.find((c) => c.id === id)!;
  expect(displayValue(col("c-notes"), "Call back", board)).toBe("Call back");
  expect(displayValue(col("c-status"), "l-done", board)).toBe("Done");
  expect(displayValue(col("c-owner"), ["u-ana", "u-bo"], board)).toBe("Ana and Bo");
  expect(displayValue(col("c-due"), { date: "2026-11-20" }, board)).toBe("2026-11-20");
  expect(displayValue(col("c-notes"), undefined, board)).toBe("");
  expect(displayValue(col("c-owner"), [], board)).toBe("");
  const itemCols = board.columns.filter((c) => c.scope === "item");
  expect(carryPlan([...itemCols, { id: "c-id", title: "Item ID", type: "item_id", scope: "item", settings: {} }], sales.columns).map((p) => [p.from.title, p.to?.id ?? null]))
    .toEqual([["Status", "x-status"], ["Priority", null], ["Owner", null], ["Due date", null], ["Notes", null]]);
  expect(matchLabel(col("c-status"), sales.columns[0]!, "l-done")).toBe("x-done");
  expect(matchLabel(col("c-status"), sales.columns[0]!, "l-stuck")).toBeUndefined();
});

test("isEmailAddress needs an @ and agrees with z.email()", () => {
  const samples = [
    "client@acme.com", "Ana.Lopez+leads@mail.acme.co.uk", "o'brien@acme.io", "a@b.co", "ana@", "@acme.com", "ana@acme", "ana@@acme.com",
    "ana @acme.com", ".ana@acme.com", "ana..b@acme.com", "ana@-acme.com", "c-owner", "", "3f2b1c9e-0d2a-4c1e-9b7a-1f2e3d4c5b6a",
  ];
  for (const s of samples) expect([s, isEmailAddress(s)]).toEqual([s, s.includes("@") && z.email().safeParse(s).success]);
  expect(isEmailAddress("client@acme.com")).toBe(true);
  expect(isEmailAddress("ana@")).toBe(false);
});

test("emails read as an address or the address in an Email column; a deleted Email column needs fixing", () => {
  const emailCol = { id: "5a0c3d7e-8f61-4b2a-9c3d-2e1f0a9b8c7d", title: "Email", type: "email", scope: "item" as const, settings: {} };
  const withEmail: BoardShape = { ...team, columns: [...team.columns, emailCol] };
  const one = (to: string) => ({ trigger: { type: "item_created" as const }, conditions: [], actions: [{ type: "send_email" as const, to, subject: "s", body: "b" }] });
  expect(describeRule(one("client@acme.com"), withEmail)).toBe("When an item is created, email client@acme.com");
  expect(describeRule(one(emailCol.id), withEmail)).toBe("When an item is created, email the address in Email");
  expect(describeRule(one("c-owner"), withEmail)).toBe("When an item is created, email the people in Owner");
  expect(describeRule(one("u-ana"), withEmail)).toBe("When an item is created, email Ana");
  expect(ruleProblems(one("client@acme.com"), withEmail)).toEqual([]);
  expect(ruleProblems(one(emailCol.id), withEmail)).toEqual([]);
  // Column ids are UUIDs and user ids aren't, so a UUID that is neither a column nor a member was a column.
  expect(ruleProblems(one(emailCol.id), team)).toEqual(["Action 1: the column was deleted"]);
  expect(ruleProblems(one("u-left"), team)).toEqual(["Action 1: the person left the team"]);
});

test("Doc and Location values in words", () => {
  const docCol = { id: "d", type: "doc", title: "Docs", scope: "item" as const, settings: {} };
  const placeCol = { id: "l", type: "location", title: "Venue", scope: "item" as const, settings: {} };
  expect(displayValue(docCol, ["a", "b"], board)).toBe("2 docs");
  expect(displayValue(docCol, ["a"], board)).toBe("1 doc");
  expect(describeValue(placeCol, { address: "Lisbon, Portugal", lat: 1, lng: 2 }, board)).toBe("Lisbon, Portugal");
  expect(displayValue(placeCol, { address: "Lisbon" }, board)).toBe("Lisbon");
});

test("a Goal column reads as empty or not in rules", () => {
  const goalBoard: BoardShape = { ...board, columns: [...board.columns, { id: "c-goal", title: "Progress", type: "goal", scope: "item", settings: {} }] };
  expect(describeCondition({ columnId: "c-goal", op: "is_not_empty" }, goalBoard)).toBe("Progress is not empty");
  expect(describeValue(goalBoard.columns.at(-1)!, { measure: { kind: "subitems" } }, goalBoard)).toBe("a goal");
});

describe("email rules", () => {
  const board: BoardShape = {
    id: "b1", name: "Sales Pipeline", columns: [], groups: [], members: [],
    lookupSources: [{ id: "s1", name: "Instantly", kind: "instantly", status: "active" }],
  };

  it("allows only the actions that work without an item", () => {
    expect(allowedActionTypes("email_from_unknown")).toEqual(["create_item", "create_subitem", "notify", "webhook"]);
  });

  it("describes the trigger with and without a lookup", () => {
    expect(describeTrigger({ type: "email_from_unknown" }, board)).toBe("When an email arrives from someone not on this board");
    expect(describeTrigger({ type: "email_from_unknown", lookup: { sourceId: "s1" } }, board))
      .toBe("When an email arrives from someone not on this board, looked up in Instantly");
    expect(describeTrigger({ type: "email_from_unknown", lookup: { sourceId: "gone" } }, board))
      .toBe("When an email arrives from someone not on this board, looked up in a removed lookup");
  });

  it("describes a lookup condition in words", () => {
    expect(describeCondition({ field: "lookup.interest", op: "is_not", value: "not_interested" }, board)).toBe("the lookup's interest is not “not interested”");
    expect(describeCondition({ field: "lookup.company", op: "is_empty" }, board)).toBe("the lookup's company is empty");
    expect(describeCondition({ field: "lookup.Dogs Count", op: "contains", value: "12" }, board)).toBe("the lookup's Dogs Count contains “12”");
  });

  it("reports a removed lookup as a problem and leaves lookup conditions alone", () => {
    const rule = {
      trigger: { type: "email_from_unknown" as const, lookup: { sourceId: "gone" } },
      conditions: [{ field: "lookup.interest", op: "is" as const, value: "interested" }],
      actions: [],
    };
    expect(ruleProblems(rule, board)).toEqual(["Trigger: the lookup was removed"]);
    expect(ruleProblems({ ...rule, trigger: { type: "email_from_unknown", lookup: { sourceId: "s1" } } }, board)).toEqual([]);
  });

  it("builds the variables of an email, lower-cased", () => {
    const vars = mailVariables({
      sender: { address: "Dana@Acme.test", name: "Dana Smith" }, subject: "Re: K9 records", mailbox: "sales@studio.test",
      lookup: {
        firstName: "Dana", lastName: "Smith", name: "Dana Smith", company: "Acme Kennels", title: "Owner", website: "acme.test", phone: "",
        linkedin: "", campaign: "K9 Q4", interest: "interested", fields: { "Dogs Count": "14" },
      },
    });
    expect(vars["sender.email"]).toBe("dana@acme.test");
    expect(vars["sender.domain"]).toBe("acme.test");
    expect(vars["sender.name"]).toBe("Dana Smith");
    expect(vars["email.subject"]).toBe("Re: K9 records");
    expect(vars.mailbox).toBe("sales@studio.test");
    expect(vars["lookup.firstname"]).toBe("Dana");
    expect(vars["lookup.dogs count"]).toBe("14");
  });

  it("fills variables, falls back along a | b, and empties what the lookup lacks", () => {
    const mail = mailVariables({ sender: { address: "dana@acme.test", name: "" }, subject: "Hi", mailbox: "sales@studio.test", lookup: null });
    const vars = { item: "Acme", board: "Sales Pipeline", mail };
    expect(fillTemplate("{lookup.company | sender.name | sender.email}", vars)).toBe("dana@acme.test");
    expect(fillTemplate("{lookup.title}", vars)).toBe("");
    expect(fillTemplate("New lead: {item} replied", vars)).toBe("New lead: Acme replied");
    expect(fillTemplate("{Sender.Email}", vars)).toBe("dana@acme.test");
    // Outside an email rule the names are unknown and stay as written, as before.
    expect(fillTemplate("{sender.email} on {board}", { item: "", board: "Ops" })).toBe("{sender.email} on Ops");
    expect(fillTemplate("{nothing | here}", vars)).toBe("{nothing | here}");
  });

  it("describes the reply trigger, AI label conditions and the replies summary", () => {
    const team: BoardShape = { ...board, members: [{ userId: "u-ana", name: "Ana" }] };
    expect(describeRule({
      trigger: { type: "email_received" }, conditions: [{ field: "reply.label", op: "is", value: "hot" }], actions: [{ type: "post_comment", body: "x" }],
    }, team)).toBe("When a reply arrives on an item, and only if AI reads it as Hot, then post a comment");
    expect(describeCondition({ field: "reply.label", op: "is_not", value: "engaged" }, team)).toBe("AI does not read it as Engaged");
    expect(describeCondition({ field: "reply.label", op: "is", value: "not_interested" }, team)).toBe("AI reads it as Not interested");
    const daily = { type: "schedule" as const, every: "day" as const, time: "09:00" };
    expect(describeRule({ trigger: daily, conditions: [], actions: [{ type: "reply_summary", person: "u-ana" }] }, team)).toBe("Every day at 09:00, send the replies summary to Ana");
    expect(describeRule({ trigger: daily, conditions: [], actions: [{ type: "reply_summary", person: "creator" }] }, team))
      .toBe("Every day at 09:00, send the replies summary to the rule's creator");
    expect(ruleProblems({ trigger: daily, conditions: [], actions: [{ type: "reply_summary", person: "u-gone" }] }, team)).toEqual(["Action 1: the person left the team"]);
  });

  it("builds the reply's variables", () => {
    const vars = mailVariables({
      sender: { address: "dana@acme.test", name: "Dana" }, subject: "Re: K9", mailbox: "sales@studio.test",
      reply: { label: "not_now", reason: "Write in March", followUp: "2027-03-01" },
    });
    expect([vars["reply.label"], vars["reply.reason"], vars["reply.follow_up"]]).toEqual(["Not now", "Write in March", "2027-03-01"]);
    expect(mailVariables({ sender: { address: "d@a.test", name: "" }, subject: "", mailbox: "", reply: { label: "hot", reason: "", followUp: null } })["reply.follow_up"]).toBe("");
    expect(isMailVariable("reply.follow_up")).toBe(true);
    expect(isMailVariable("reply.nothing")).toBe(false);
  });

  it("lists the variables in a text and knows which exist", () => {
    expect(variablesIn("{lookup.company | sender.name} and {item}")).toEqual(["lookup.company", "sender.name", "item"]);
    expect(isMailVariable("lookup.Dogs Count")).toBe(true);
    expect(isMailVariable("sender.email")).toBe(true);
    expect(isMailVariable("sender.phone")).toBe(false);
    expect(isMailVariable("status")).toBe(false);
  });
});
