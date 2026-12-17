import { expect, test } from "vitest";
import {
  allowedActions, canAddCondition, type Draft, emptyDraft, fieldErrorsOf, fromRule, isDirty, missingBlanks, newCondition, opNeedsValue, setLookupSource, setTriggerType,
  toRuleInput,
} from "./draft";

test("an empty draft is missing the trigger and the first action", () => {
  expect(missingBlanks(emptyDraft())).toEqual(["trigger.type", "actions.0.type"]);
  expect(missingBlanks({ ...emptyDraft(), actions: [] })).toEqual(["trigger.type", "actions"]);
});

test("each trigger, condition and action lists its unfilled blanks", () => {
  const d: Draft = {
    name: "",
    trigger: { type: "column_changed" },
    conditions: [{ columnId: "c1", op: "is" }, { columnId: "c2", op: "is_empty" }],
    actions: [{ type: "move_to_group" }, { type: "notify", person: "u1" }, { type: "set_column", columnId: "c3", value: false }],
  };
  expect(missingBlanks(d)).toEqual(["trigger.columnId", "conditions.0.value", "actions.0.groupId", "actions.1.message"]);
  expect(missingBlanks({ ...d, trigger: { type: "schedule", every: "week", days: [], time: "09:00" }, conditions: [] }))
    .toEqual(["trigger.days", "actions.0.groupId", "actions.1.message"]);
  expect(missingBlanks({ ...d, trigger: { type: "date_arrives", columnId: "c-due", offsetDays: 0, time: "" }, conditions: [] }))
    .toEqual(["trigger.time", "actions.0.groupId", "actions.1.message"]);
});

test("switching to a schedule drops conditions and the actions a schedule can't run", () => {
  const d: Draft = {
    name: "", trigger: { type: "item_created" }, conditions: [{ columnId: "c1", op: "is_empty" }],
    actions: [{ type: "post_comment", body: "x" }, { type: "webhook", url: "https://a.example" }],
  };
  const s = setTriggerType(d, "schedule");
  expect(s.trigger).toEqual({ type: "schedule", every: "week", days: [1], time: "09:00" });
  expect(s.conditions).toEqual([]);
  expect(s.actions).toEqual([{ type: null }, { type: "webhook", url: "https://a.example" }]);
  expect(canAddCondition(s)).toBe(false);
  expect(allowedActions("schedule")).toEqual(["create_item", "notify", "webhook", "send_email", "reply_summary"]);
  expect(setTriggerType(d, "date_arrives").trigger).toEqual({ type: "date_arrives", offsetDays: 0, time: "09:00" });
  expect(opNeedsValue("is")).toBe(true);
  expect(opNeedsValue("is_not_empty")).toBe(false);
});

test("a complete draft becomes the action input, and a rule becomes a draft", () => {
  const d: Draft = {
    name: "Tidy", trigger: { type: "column_changed", columnId: "c-status", to: "l-done" },
    conditions: [{ columnId: "c-prio", op: "is_not_empty" }], actions: [{ type: "move_to_group", groupId: "g-done" }],
  };
  const input = toRuleInput(d);
  expect(input).toEqual({
    name: "Tidy", trigger: { type: "column_changed", columnId: "c-status", to: "l-done" },
    conditions: [{ columnId: "c-prio", op: "is_not_empty" }], actions: [{ type: "move_to_group", groupId: "g-done" }],
  });
  expect(fromRule(input)).toEqual(d);
  const hourly = toRuleInput({ ...d, trigger: { type: "schedule", every: "hours", hours: 4, days: [1], time: "09:00" }, conditions: [], actions: [{ type: "webhook", url: "https://a.example" }] });
  expect(hourly.trigger).toEqual({ type: "schedule", every: "hours", hours: 4 });
  expect(() => toRuleInput(emptyDraft())).toThrow("The rule has unfilled blanks");
});

test("fieldErrorsOf reads core's details.fields", () => {
  expect(fieldErrorsOf({ fields: { "actions.0.groupId": "No group" } })).toEqual({ "actions.0.groupId": "No group" });
  expect(fieldErrorsOf({ fields: { x: 1 } })).toEqual({});
  expect(fieldErrorsOf(undefined)).toEqual({});
});

test("form, email and cross-board blanks, and their rule input", () => {
  const d: Draft = {
    name: "", trigger: { type: "item_created", formId: "f-1" }, conditions: [],
    actions: [{ type: "send_email", to: "u-1" }, { type: "move_to_board", boardId: "b-2" }, { type: "create_item", boardId: "b-2", groupId: "g-9", name: "Copy", copyValues: true }],
  };
  expect(missingBlanks(d)).toEqual(["actions.0.subject", "actions.0.body", "actions.1.groupId"]);
  const filled: Draft = { ...d, actions: [{ type: "send_email", to: "u-1", subject: "New {item}", body: "Hi" }, { type: "move_to_board", boardId: "b-2", groupId: "g-2" }, d.actions[2]!] };
  const input = toRuleInput(filled);
  expect(input).toEqual({
    name: "", trigger: { type: "item_created", formId: "f-1" }, conditions: [],
    actions: [
      { type: "send_email", to: "u-1", subject: "New {item}", body: "Hi" },
      { type: "move_to_board", boardId: "b-2", groupId: "g-2" },
      { type: "create_item", groupId: "g-9", name: "Copy", boardId: "b-2", copyValues: true },
    ],
  });
  expect(fromRule(input)).toEqual(filled);
  expect(toRuleInput({ ...filled, trigger: { type: "item_created" } }).trigger).toEqual({ type: "item_created" });
  expect(toRuleInput({ ...filled, trigger: { type: "moved_to_board", fromBoardId: "b-1" } }).trigger).toEqual({ type: "moved_to_board", fromBoardId: "b-1" });
  expect(toRuleInput({ ...filled, trigger: { type: "moved_to_board" } }).trigger).toEqual({ type: "moved_to_board" });
  const s = setTriggerType(filled, "schedule");
  expect(s.actions).toEqual([{ type: "send_email", to: "u-1", subject: "New {item}", body: "Hi" }, { type: null }, { type: "create_item", groupId: "g-9", name: "Copy", boardId: "b-2" }]);
  expect(setTriggerType(d, "moved_to_board").trigger).toEqual({ type: "moved_to_board" });
});

test("isDirty ignores key order and undefined fields, and sees real changes", () => {
  const base: Draft = { name: "", trigger: { type: "column_changed", columnId: "c1" }, conditions: [], actions: [{ type: "notify" }] };
  expect(isDirty(base, { ...base })).toBe(false);
  expect(isDirty(base, { ...base, trigger: { columnId: "c1", type: "column_changed", to: undefined } })).toBe(false);
  expect(isDirty(base, { ...base, name: "Ping" })).toBe(true);
  expect(isDirty(base, { ...base, actions: [{ type: "notify", person: "u1" }] })).toBe(true);
  expect(isDirty(base, { ...base, conditions: [{}] })).toBe(true);
});

test("an email rule saves its lookup, lookup conditions and the values it fills", () => {
  const d: Draft = {
    name: "",
    trigger: { type: "email_from_unknown", lookupSourceId: "s1" },
    conditions: [{ field: "lookup.interest", op: "is_not", value: "not_interested" }, { field: "lookup.company", op: "is_not_empty" }, {}],
    actions: [
      { type: "create_item", groupId: "g1", name: "{lookup.company | sender.email}", values: { web: { url: "{lookup.website}" }, emptyText: "", emptyLink: { url: "" } } },
      { type: "create_subitem", name: "{sender.name}", values: { email: "{sender.email}" } },
    ],
  };
  expect(missingBlanks(d)).toEqual(["conditions.2.field", "conditions.2.op"]);
  const full = { ...d, conditions: d.conditions.slice(0, 2) };
  const rule = toRuleInput(full);
  expect(rule).toEqual({
    name: "",
    trigger: { type: "email_from_unknown", lookup: { sourceId: "s1" } },
    conditions: [{ field: "lookup.interest", op: "is_not", value: "not_interested" }, { field: "lookup.company", op: "is_not_empty" }],
    actions: [
      // A value left empty is not saved.
      { type: "create_item", groupId: "g1", name: "{lookup.company | sender.email}", values: { web: { url: "{lookup.website}" } } },
      { type: "create_subitem", name: "{sender.name}", values: { email: "{sender.email}" } },
    ],
  });
  expect(fromRule(rule).trigger).toEqual({ type: "email_from_unknown", lookupSourceId: "s1" });
  expect(fromRule(rule).conditions).toEqual(rule.conditions);
  expect(toRuleInput({ ...full, trigger: { type: "email_from_unknown" }, conditions: [] }).trigger).toEqual({ type: "email_from_unknown" });
});

test("choosing the email trigger keeps only what it can do, and leaving it drops what only it can do", () => {
  const d: Draft = {
    name: "", trigger: { type: "item_created" }, conditions: [{ columnId: "c1", op: "is_empty" }],
    actions: [{ type: "post_comment", body: "hi" }, { type: "create_item", groupId: "g-other", name: "x", boardId: "b2", copyValues: true }, { type: "notify", person: "u1", message: "m" }],
  };
  const mail = setTriggerType(d, "email_from_unknown");
  expect(mail.trigger).toEqual({ type: "email_from_unknown" });
  expect(mail.conditions).toEqual([]);
  // The item is created on this board: the other board, its group and "with this item's values" go.
  expect(mail.actions).toEqual([{ type: null }, { type: "create_item", name: "x" }, { type: "notify", person: "u1", message: "m" }]);

  const filled: Draft = {
    ...mail, trigger: { type: "email_from_unknown", lookupSourceId: "s1" }, conditions: [{ field: "lookup.interest", op: "is_empty" }],
    actions: [{ type: "create_item", groupId: "g1", name: "{sender.name}", values: { email: "{sender.email}" } }],
  };
  const back = setTriggerType(filled, "item_created");
  expect(back.conditions).toEqual([]);
  expect(back.actions).toEqual([{ type: "create_item", groupId: "g1", name: "{sender.name}" }]);
});

test("lookup conditions need a lookup: without one only the AI's reading can be asked, and clearing it keeps that", () => {
  const d: Draft = { name: "", trigger: { type: "email_from_unknown" }, conditions: [], actions: [{ type: null }] };
  expect(canAddCondition(d)).toBe(true);
  // Without a lookup the new line is already "AI reads it as is ▢".
  expect(newCondition(d)).toEqual({ field: "reply.label", op: "is" });
  const withLookup = setLookupSource(d, "s1");
  expect(withLookup.trigger).toEqual({ type: "email_from_unknown", lookupSourceId: "s1" });
  expect(canAddCondition(withLookup)).toBe(true);
  expect(newCondition(withLookup)).toEqual({});
  const cleared = setLookupSource({ ...withLookup, conditions: [{ field: "lookup.interest", op: "is_empty" }, { field: "reply.label", op: "is", value: "engaged" }] }, "");
  expect(cleared.trigger).toEqual({ type: "email_from_unknown" });
  expect(cleared.conditions).toEqual([{ field: "reply.label", op: "is", value: "engaged" }]);
  expect(canAddCondition(emptyDraft())).toBe(false);
  expect(newCondition({ ...d, trigger: { type: "email_received" } })).toEqual({});
});

test("the AI condition round-trips on both email triggers, beside lookup and column conditions", () => {
  const mail: Draft = {
    name: "", trigger: { type: "email_from_unknown" }, conditions: [{ field: "reply.label", op: "is", value: "engaged" }],
    actions: [{ type: "create_item", groupId: "g1", name: "{sender.name}", values: { email: "{sender.email}", follow: "{reply.follow_up}" } }],
  };
  expect(missingBlanks(mail)).toEqual([]);
  const rule = toRuleInput(mail);
  expect(rule.conditions).toEqual([{ field: "reply.label", op: "is", value: "engaged" }]);
  expect(rule.actions[0]).toEqual({ type: "create_item", groupId: "g1", name: "{sender.name}", values: { email: "{sender.email}", follow: "{reply.follow_up}" } });
  expect(fromRule(rule)).toEqual(mail);

  const reply: Draft = {
    name: "Replied", trigger: { type: "email_received" },
    conditions: [{ field: "reply.label", op: "is_not", value: "auto_reply" }, { columnId: "c-status", op: "is_not", value: "l-won" }, {}],
    actions: [{ type: "set_column", columnId: "c-follow", value: "{reply.follow_up}" }, { type: "post_comment", body: "{reply.label}: {reply.reason}" }],
  };
  // A new line under a reply on an item is a column condition until "AI reads it as" is picked.
  expect(missingBlanks(reply)).toEqual(["conditions.2.columnId", "conditions.2.op"]);
  expect(missingBlanks({ ...reply, conditions: [{ field: "reply.label", op: "is" }] })).toEqual(["conditions.0.value"]);
  const full = { ...reply, conditions: reply.conditions.slice(0, 2) };
  const input = toRuleInput(full);
  expect(input).toEqual({
    name: "Replied", trigger: { type: "email_received" },
    conditions: [{ field: "reply.label", op: "is_not", value: "auto_reply" }, { columnId: "c-status", op: "is_not", value: "l-won" }],
    actions: [{ type: "set_column", columnId: "c-follow", value: "{reply.follow_up}" }, { type: "post_comment", body: "{reply.label}: {reply.reason}" }],
  });
  expect(fromRule(input)).toEqual(full);
});

test("the AI condition leaves with the email triggers, and moves between them", () => {
  const reply: Draft = {
    name: "", trigger: { type: "email_received" },
    conditions: [{ field: "reply.label", op: "is", value: "hot" }, { columnId: "c-status", op: "is_empty" }],
    actions: [{ type: "move_to_group", groupId: "g-hot" }],
  };
  // An email from someone new has no item: the column condition goes, the AI's reading stays.
  const mail = setTriggerType(reply, "email_from_unknown");
  expect(mail.conditions).toEqual([{ field: "reply.label", op: "is", value: "hot" }]);
  expect(mail.actions).toEqual([{ type: null }]);
  expect(setTriggerType(mail, "email_received").conditions).toEqual([{ field: "reply.label", op: "is", value: "hot" }]);
  // Any other trigger has no reply to read: the AI's reading goes, the column condition stays.
  expect(setTriggerType(reply, "column_changed").conditions).toEqual([{ columnId: "c-status", op: "is_empty" }]);
  expect(setTriggerType(reply, "schedule").conditions).toEqual([]);
  // Lookup conditions need the lookup, which a reply on an item doesn't have.
  const looked: Draft = { ...mail, trigger: { type: "email_from_unknown", lookupSourceId: "s1" }, conditions: [{ field: "lookup.company", op: "is_not_empty" }, ...mail.conditions] };
  expect(setTriggerType(looked, "email_received").conditions).toEqual([{ field: "reply.label", op: "is", value: "hot" }]);
  expect(setTriggerType({ ...reply, trigger: { type: "item_created" }, conditions: [{ columnId: "c-status", op: "is_empty" }] }, "email_received").conditions)
    .toEqual([{ columnId: "c-status", op: "is_empty" }]);
});

test("the replies summary: a schedule action with a person, no item step before it, and gone from other triggers", () => {
  const d: Draft = { name: "", trigger: { type: "schedule", every: "day", time: "08:00" }, conditions: [], actions: [{ type: "reply_summary" }] };
  expect(missingBlanks(d)).toEqual(["actions.0.person"]);
  const full: Draft = { ...d, actions: [{ type: "reply_summary", person: "creator" }] };
  expect(missingBlanks(full)).toEqual([]);
  const input = toRuleInput(full);
  expect(input).toEqual({ name: "", trigger: { type: "schedule", every: "day", time: "08:00" }, conditions: [], actions: [{ type: "reply_summary", person: "creator" }] });
  expect(fromRule(input)).toEqual(full);
  expect(allowedActions("email_received")).not.toContain("reply_summary");
  expect(allowedActions("email_from_unknown")).not.toContain("reply_summary");
  expect(setTriggerType(full, "email_received").actions).toEqual([{ type: null }]);
});
