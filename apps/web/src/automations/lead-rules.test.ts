import { type BoardColumnShape, type BoardShape, describeRule } from "@tuesday/core/automation-text";
import { expect, test } from "vitest";
import { CONTACT_NAME, ITEM_NAME, LEAD_RULE_NAME, leadBoard, leadRules, SUMMARY_RULE_NAME } from "./lead-rules";

const col = (id: string, title: string, type: string, scope: "item" | "subitem" = "item", settings: Record<string, unknown> = {}): BoardColumnShape => ({ id, title, type, scope, settings });

/** The owner's Sales Pipeline, in short. */
const sales: BoardShape = {
  id: "b1", name: "Sales Pipeline",
  columns: [
    col("status", "Status", "status", "item", { labels: [{ id: "l-new", name: "In Discussion" }, { id: "l-passed", name: "Passed" }, { id: "l-won", name: "Won" }] }),
    col("from", "Lead From", "dropdown", "item", { options: [{ id: "o-ref", name: "Referral" }, { id: "o-cold", name: "Cold Email" }] }),
    col("web", "Website", "link"), col("close", "Close Date", "date"), col("follow", "Follow Up", "date"), col("assigned", "Assigned", "people"),
    col("s-title", "Title", "text", "subitem"), col("s-email", "Email", "email", "subitem"),
    col("s-direct", "Direct Contact", "status", "subitem", { labels: [{ id: "d-primary", name: "Primary" }, { id: "d-other", name: "Other" }] }),
  ],
  groups: [{ id: "g-leads", name: "Leads" }], members: [{ userId: "u-alex", name: "Alex" }],
  lookupSources: [{ id: "s1", name: "Instantly", kind: "instantly", status: "active" }],
};

test("the recipe finds what the board has, and what it would add", () => {
  const found = leadBoard(sales);
  expect(found.status?.id).toBe("status");
  expect(found.statusLabels.map((l) => l.name)).toEqual(["In Discussion", "Passed", "Won"]);
  expect(found.contactEmail?.id).toBe("s-email");
  expect(found.followUp?.id).toBe("follow");
  expect(found.linkedin).toBeUndefined();
  expect(found.campaign).toBeUndefined();
  const withBoth = leadBoard({ ...sales, columns: [...sales.columns, col("s-li", "LinkedIn", "link", "subitem"), col("camp", "Campaign", "text")] });
  expect([withBoth.linkedin?.id, withBoth.campaign?.id]).toEqual(["s-li", "camp"]);
  // Close Date is a Date column but not a follow-up.
  expect(leadBoard({ ...sales, columns: sales.columns.filter((c) => c.id !== "follow") }).followUp).toBeUndefined();
  expect(leadBoard({ ...sales, columns: [] })).toMatchObject({ status: undefined, statusLabels: [], contactEmail: undefined, followUp: undefined });
});

test("on the Sales Pipeline the recipe makes the new-lead rule and the daily summary", () => {
  const rules = leadRules(sales, {
    sourceId: "s1", groupId: "g-leads", notify: "u-alex", leadLabel: "l-new", contactEmailId: "s-email", linkedinId: "s-li", campaignId: "camp", followUpId: "follow",
  });
  expect(rules.map((r) => r.name)).toEqual([LEAD_RULE_NAME, SUMMARY_RULE_NAME]);
  const [lead, summary] = rules;
  expect(lead).toEqual({
    name: "New lead from a cold email reply",
    trigger: { type: "email_from_unknown", lookup: { sourceId: "s1" } },
    // The AI's reading decides, not the lookup's interest.
    conditions: [{ field: "reply.label", op: "is", value: "engaged" }],
    actions: [
      { type: "create_item", groupId: "g-leads", name: ITEM_NAME,
        values: { web: { url: "{lookup.website}" }, from: ["o-cold"], status: "l-new", follow: "{reply.follow_up}", assigned: "creator", camp: "{lookup.campaign}" } },
      { type: "create_subitem", name: CONTACT_NAME,
        values: { "s-email": "{sender.email}", "s-title": "{lookup.title}", "s-li": { url: "{lookup.linkedin}" }, "s-direct": "d-primary" } },
      { type: "notify", person: "u-alex", message: "New lead: {item} replied. {reply.reason}" },
    ],
  });
  expect(summary).toEqual({
    name: "Daily replies summary",
    trigger: { type: "schedule", every: "day", time: "08:00" },
    conditions: [],
    // A schedule rule whose only step is the summary: no item is created first.
    actions: [{ type: "reply_summary", person: "u-alex" }],
  });
  expect(describeRule(lead!, sales)).toBe(
    "When an email arrives from someone not on this board, looked up in Instantly, and only if AI reads it as Engaged, then create the item “{lookup.company | sender.name | sender.email}” in Leads, add the subitem “{lookup.name | sender.name}” and notify Alex",
  );
  expect(describeRule(summary!, sales)).toBe("Every day at 08:00, send the replies summary to Alex");
  expect(leadRules(sales, { groupId: "g-leads", notify: "u-alex", contactEmailId: "s-email", summaryTime: "07:30" })[1]!.trigger)
    .toEqual({ type: "schedule", every: "day", time: "07:30" });
});

test("without a lookup the rule has no lookup and fills nothing from one", () => {
  const [lead] = leadRules(sales, { groupId: "g-leads", notify: "u-alex", contactEmailId: "s-email", linkedinId: "s-li", campaignId: "camp", followUpId: "follow" });
  expect(lead!.trigger).toEqual({ type: "email_from_unknown" });
  expect(lead!.conditions).toEqual([{ field: "reply.label", op: "is", value: "engaged" }]);
  expect(lead!.actions.slice(0, 2)).toEqual([
    { type: "create_item", groupId: "g-leads", name: ITEM_NAME, values: { from: ["o-cold"], follow: "{reply.follow_up}", assigned: "creator" } },
    { type: "create_subitem", name: CONTACT_NAME, values: { "s-email": "{sender.email}", "s-direct": "d-primary" } },
  ]);
});

test("a plain board gets both rules, with only the sender's address filled", () => {
  const plain: BoardShape = { id: "b2", name: "Leads", columns: [], groups: [{ id: "g1", name: "New" }], members: [{ userId: "u1", name: "Ana" }] };
  const rules = leadRules(plain, { sourceId: "s1", groupId: "g1", notify: "u1", contactEmailId: "new-email" });
  expect(rules).toHaveLength(2);
  expect(rules[0]!.actions).toEqual([
    { type: "create_item", groupId: "g1", name: ITEM_NAME },
    { type: "create_subitem", name: CONTACT_NAME, values: { "new-email": "{sender.email}" } },
    { type: "notify", person: "u1", message: "New lead: {item} replied. {reply.reason}" },
  ]);
  expect(rules[1]!.actions).toEqual([{ type: "reply_summary", person: "u1" }]);
});
