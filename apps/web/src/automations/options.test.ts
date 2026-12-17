import type { BoardColumnShape, BoardShape } from "@tuesday/core/automation-text";
import { expect, test } from "vitest";
import {
  ACTION_LABELS, boardShapeOf, carryPreview, columnOptions, decodeMailValue, decodeValue, encodeMailValue, encodeValue, formOptions, INTEREST_OPTIONS, isComparable,
  isMailTrigger, isSettable, LOOKUP_FIELD_OPTIONS, lookupFieldValue, lookupOpsFor, lookupSourceOptions, mailConditionFieldOptions, mailValueOptions, offsetOptions, opsFor,
  otherBoardOptions, personOptions, recipientOptions, REPLY_OP_OPTIONS, REPLY_VALUE_OPTIONS, summaryPersonOptions, takesReplyVariables, targetGroupOptions,
  TRIGGER_OPTIONS, valueColumns, valueOptions, VARIABLE_HINT,
} from "./options";

const board: BoardShape = {
  name: "Launch",
  columns: [
    { id: "c-owner", title: "Owner", type: "people", scope: "item", settings: {} },
    { id: "c-status", title: "Status", type: "status", scope: "item", settings: { labels: [{ id: "l-done", name: "Done", color: "green" }] } },
    { id: "c-tags", title: "Tags", type: "tags", scope: "item", settings: {} },
    { id: "c-due", title: "Due date", type: "date", scope: "item", settings: {} },
    { id: "c-files", title: "Files", type: "files", scope: "item", settings: {} },
    { id: "s-status", title: "Status", type: "status", scope: "subitem", settings: { labels: [] } },
  ],
  groups: [{ id: "g-tasks", name: "Tasks" }],
  members: [{ userId: "u-ana", name: "Ana" }],
};
const col = (id: string) => board.columns.find((c) => c.id === id)!;

test("pickers list item columns, people and the operators each type allows", () => {
  expect(columnOptions(board).map((o) => o.label)).toEqual(["Owner", "Status", "Tags", "Due date", "Files"]);
  expect(columnOptions(board, isSettable).map((o) => o.value)).toEqual(["c-owner", "c-status", "c-tags", "c-due"]);
  expect(personOptions(board, { creator: true, columns: true })).toEqual([
    { value: "creator", label: "the item's creator", group: "Item" },
    { value: "c-owner", label: "the people in Owner", group: "Columns" },
    { value: "u-ana", label: "Ana", group: "Members" },
  ]);
  expect(personOptions(board, { creator: false, columns: false })).toEqual([{ value: "u-ana", label: "Ana", group: "Members" }]);
  expect(opsFor("status")).toEqual(["is", "is_not", "is_empty", "is_not_empty"]);
  expect(opsFor("people")).toContain("contains");
  expect(opsFor("date")).toEqual(["is", "is_not", "is_empty", "is_not_empty", "before", "after"]);
  expect(valueOptions(col("c-status"), board)).toEqual([{ value: "l-done", label: "Done", color: "green" }]);
  expect(valueOptions(col("c-due"), board)).toBeNull();
  expect(offsetOptions()).toHaveLength(61);
  expect(offsetOptions().find((o) => o.value === "-2")?.label).toBe("2 days before");
  expect(offsetOptions().find((o) => o.value === "0")?.label).toBe("on the day");
  expect(offsetOptions().find((o) => o.value === "1")?.label).toBe("1 day after");
});

test("column pickers head each column type only in long, mixed lists", () => {
  const col = (id: string, type: string) => ({ id, title: id, type, scope: "item" as const, settings: {} });
  const short: BoardShape = { ...board, columns: [col("Status", "status"), col("Owner", "people"), col("Due", "date"), col("Stage", "status")] };
  // Under 8 columns: a flat list in the board's order.
  expect(columnOptions(short)).toEqual([
    { value: "Status", label: "Status" }, { value: "Owner", label: "Owner" }, { value: "Due", label: "Due" }, { value: "Stage", label: "Stage" },
  ]);
  const long: BoardShape = {
    ...board,
    columns: [
      col("Status", "status"), col("Owner", "people"), col("Due", "date"), col("Stage", "status"), col("Start", "date"),
      col("Notes", "text"), col("Budget", "numbers"), col("Reviewer", "people"),
      { id: "s-status", title: "Sub status", type: "status", scope: "subitem", settings: {} },
    ],
  };
  // 8 or more with mixed types: same-type columns sit together (the list heads each run), types in first-seen order.
  expect(columnOptions(long).map((o) => `${o.group}/${o.label}`)).toEqual([
    "Status/Status", "Status/Stage", "People/Owner", "People/Reviewer", "Date/Due", "Date/Start", "Text/Notes", "Numbers/Budget",
  ]);
  // One type left: no headings.
  expect(columnOptions(long, (c) => c.type === "date")).toEqual([{ value: "Due", label: "Due" }, { value: "Start", label: "Start" }]);
});

test("email recipients: People and Email columns, then members; no columns on a schedule", () => {
  const withEmail: BoardShape = {
    ...board,
    columns: [...board.columns, { id: "c-email", title: "Email", type: "email", scope: "item", settings: {} }, { id: "s-email", title: "Contact", type: "email", scope: "subitem", settings: {} }],
  };
  expect(recipientOptions(withEmail, { columns: true })).toEqual([
    { value: "c-owner", label: "the people in Owner", group: "Columns" },
    { value: "c-email", label: "the address in Email", group: "Columns" },
    { value: "u-ana", label: "Ana", group: "Members" },
  ]);
  expect(recipientOptions(withEmail, { columns: false })).toEqual([{ value: "u-ana", label: "Ana", group: "Members" }]);
});

test("status and priority values carry their label colour; dropdowns and people don't", () => {
  const priority = { id: "c-pri", title: "Priority", type: "priority", scope: "item" as const, settings: { labels: [{ id: "p-high", name: "High", color: "red" }] } };
  expect(valueOptions(priority, board)).toEqual([{ value: "p-high", label: "High", color: "red" }]);
  const dropdown = { id: "c-dd", title: "Plan", type: "dropdown", scope: "item" as const, settings: { options: [{ id: "o-1", name: "Pro", color: "blue" }] } };
  expect(valueOptions(dropdown, board)).toEqual([{ value: "o-1", label: "Pro" }]);
  expect(valueOptions(col("c-owner"), board)).toEqual([{ value: "u-ana", label: "Ana" }]);
});

test("picker strings become column values and back", () => {
  expect(decodeValue(col("c-owner"), "u-ana", "value")).toEqual(["u-ana"]);
  expect(decodeValue(col("c-owner"), "u-ana", "condition", "contains")).toBe("u-ana");
  expect(decodeValue(col("c-tags"), "urgent, later", "value")).toEqual(["urgent", "later"]);
  expect(decodeValue(col("c-due"), "2026-01-31", "value")).toEqual({ date: "2026-01-31" });
  expect(decodeValue(col("c-due"), "today", "condition", "before")).toBe("today");
  expect(decodeValue({ id: "n", title: "N", type: "numbers", scope: "item", settings: {} }, "3", "value")).toBe(3);
  expect(decodeValue({ id: "b", title: "B", type: "checkbox", scope: "item", settings: {} }, "true", "value")).toBe(true);
  expect(encodeValue(col("c-owner"), ["u-ana"])).toBe("u-ana");
  expect(encodeValue(col("c-due"), { date: "2026-01-31" })).toBe("2026-01-31");
  expect(encodeValue(col("c-tags"), ["a", "b"])).toBe("a, b");
  expect(encodeValue(col("c-status"), undefined)).toBe("");
});

test("boardShapeOf keeps what describeRule needs", () => {
  const shape = boardShapeOf(
    {
      id: "b", workspaceId: "w", name: "Launch", description: "", icon: "layout-grid", color: "blue", createdAt: "2026-01-01T00:00:00.000Z", folderId: null, position: 1, views: [],
      groups: [{ id: "g", boardId: "b", name: "Tasks", color: "blue", position: 1 }],
      columns: [{ id: "c", boardId: "b", scope: "item", type: "text", title: "Notes", settings: {}, position: 1 }],
    },
    [{ userId: "u", name: "Ana", email: "a@test.local", role: "member" }],
  );
  expect(boardShapeOf(
    { id: "b", workspaceId: "w", name: "Launch", description: "", icon: "layout-grid", color: "blue", createdAt: "", folderId: null, position: 1, views: [], groups: [], columns: [] },
    [{ userId: "u", name: "", email: "new@test.local", role: "member" }],
  ).members).toEqual([{ userId: "u", name: "new@test.local" }]);
  expect(shape).toEqual({
    id: "b",
    name: "Launch", groups: [{ id: "g", name: "Tasks" }], members: [{ userId: "u", name: "Ana" }],
    columns: [{ id: "c", title: "Notes", type: "text", scope: "item", settings: {} }],
  });
});

test("other boards, their groups, forms and the columns that carry over", () => {
  const team: BoardShape = {
    ...board, id: "b-launch",
    boards: [
      { id: "b-launch", name: "Launch", groups: board.groups, columns: board.columns },
      { id: "b-sales", name: "Sales Pipeline", groups: [{ id: "g-new", name: "New" }], columns: [
        { id: "x-status", title: "status", type: "status", scope: "item", settings: {} },
        { id: "x-files", title: "Files", type: "files", scope: "item", settings: {} },
      ] },
    ],
    forms: [{ id: "f-demo", title: "Demo Request" }],
  };
  expect(otherBoardOptions(team)).toEqual([{ value: "b-sales", label: "Sales Pipeline" }]);
  expect(targetGroupOptions(team, "b-sales")).toEqual([{ value: "g-new", label: "New" }]);
  expect(targetGroupOptions(team, undefined)).toEqual([]);
  expect(formOptions(team)).toEqual([{ value: "f-demo", label: "through the Demo Request form" }]);
  expect(carryPreview(team, "b-sales", "move")).toEqual({ carried: ["Status", "Files"], notCarried: ["Owner", "Tags", "Due date"] });
  expect(carryPreview(team, "b-sales", "copy")).toEqual({ carried: ["Status"], notCarried: ["Owner", "Tags", "Due date"] });
  expect(carryPreview(board, "b-sales", "move")).toBeNull();
  const shape = boardShapeOf(
    { id: "b", workspaceId: "w", name: "Launch", description: "", icon: "layout-grid", color: "blue", createdAt: "", folderId: null, position: 1, views: [], groups: [], columns: [] },
    [], { boards: team.boards, forms: team.forms },
  );
  expect(shape).toMatchObject({ id: "b", boards: team.boards, forms: team.forms });
});

test("Doc can't be set by a rule; Location is set from an address; both only check empty", () => {
  const docCol = { id: "c-doc", title: "Docs", type: "doc", scope: "item" as const, settings: {} };
  const placeCol = { id: "c-venue", title: "Venue", type: "location", scope: "item" as const, settings: {} };
  expect(isSettable(docCol)).toBe(false);
  expect(isComparable(docCol)).toBe(true);
  expect(isSettable(placeCol)).toBe(true);
  expect(decodeValue(placeCol, " Lisbon ", "value")).toEqual({ address: "Lisbon" });
  expect(encodeValue(placeCol, { address: "Lisbon", lat: 1, lng: 2 })).toBe("Lisbon");
  expect(opsFor("doc")).toEqual(["is_empty", "is_not_empty"]);
  expect(opsFor("location")).toEqual(["is_empty", "is_not_empty"]);
});

const mailBoard: BoardShape = {
  ...board,
  columns: [
    ...board.columns,
    { id: "c-web", title: "Website", type: "link", scope: "item", settings: {} },
    { id: "s-email", title: "Email", type: "email", scope: "subitem", settings: {} },
  ],
  lookupSources: [{ id: "s1", name: "Instantly", kind: "instantly", status: "active" }],
};

test("the email trigger offers the team's lookups, or none", () => {
  expect(TRIGGER_OPTIONS.slice(-2)).toEqual([
    { value: "email_from_unknown", label: "an email arrives from someone not on this board" },
    { value: "email_received", label: "a reply arrives on an item" },
  ]);
  expect(lookupSourceOptions(mailBoard)).toEqual([{ value: "", label: "without a lookup" }, { value: "s1", label: "and look them up in Instantly" }]);
  expect(lookupSourceOptions(board)).toEqual([{ value: "", label: "without a lookup" }]);
});

test("lookup conditions pick a field the lookup answers, or one typed in", () => {
  expect(LOOKUP_FIELD_OPTIONS.map((o) => o.value)).toEqual([
    "lookup.firstName", "lookup.lastName", "lookup.name", "lookup.company", "lookup.title", "lookup.website", "lookup.phone", "lookup.linkedin", "lookup.campaign", "lookup.interest",
  ]);
  expect(LOOKUP_FIELD_OPTIONS.at(-1)!.label).toBe("the lookup's interest");
  expect(lookupFieldValue("Dogs Count")).toBe("lookup.Dogs Count");
  expect(lookupFieldValue("lookup.company")).toBe("lookup.company");
  expect(lookupOpsFor("lookup.interest")).toEqual(["is", "is_not", "is_empty", "is_not_empty"]);
  expect(lookupOpsFor("lookup.company")).toEqual(["is", "is_not", "is_empty", "is_not_empty", "contains"]);
  expect(INTEREST_OPTIONS[1]).toEqual({ value: "not_interested", label: "not interested" });
});

test("an email rule fills the settable columns of the item or the subitem", () => {
  // Files can't be filled by a rule.
  expect(valueColumns(mailBoard, "item").map((c) => c.id)).toEqual(["c-owner", "c-status", "c-tags", "c-due", "c-web"]);
  expect(valueColumns(mailBoard, "subitem").map((c) => c.id)).toEqual(["s-status", "s-email"]);
});

test("People takes the rule's creator and Date takes today; other values keep the column's own format", () => {
  const owner = mailBoard.columns.find((c) => c.id === "c-owner")!;
  const due = mailBoard.columns.find((c) => c.id === "c-due")!;
  const web = mailBoard.columns.find((c) => c.id === "c-web")!;
  expect(mailValueOptions(owner, mailBoard)![0]).toEqual({ value: "creator", label: "the rule's creator" });
  expect(decodeMailValue(owner, "creator")).toBe("creator");
  expect(encodeMailValue(owner, "creator")).toBe("creator");
  expect(decodeMailValue(owner, "u-ana")).toEqual(["u-ana"]);
  expect(decodeMailValue(due, " Today ")).toBe("today");
  expect(encodeMailValue(due, "today")).toBe("today");
  expect(decodeMailValue(due, "2026-12-20")).toEqual({ date: "2026-12-20" });
  expect(decodeMailValue(web, "{lookup.website}")).toEqual({ url: "{lookup.website}" });
  expect(encodeMailValue(web, { url: "{lookup.website}" })).toBe("{lookup.website}");
  expect(decodeMailValue(web, "")).toBeUndefined();
  const count: BoardColumnShape = { id: "c-count", title: "Dogs", type: "numbers", scope: "item", settings: {} };
  expect(decodeMailValue(count, "12")).toBe(12);
  expect(decodeMailValue(count, "{lookup.dogs}")).toBeUndefined();
});

test("the AI condition: offered first under both email triggers, with is / is not and Engaged then the eleven labels", () => {
  expect(isMailTrigger("email_from_unknown")).toBe(true);
  expect(isMailTrigger("email_received")).toBe(true);
  expect(isMailTrigger("item_created")).toBe(false);
  expect(isMailTrigger(null)).toBe(false);
  const ai = { value: "reply.label", label: "AI reads it as", group: "Reply" };
  // An email from someone new: without a lookup only the AI; with one, the lookup's fields follow.
  expect(mailConditionFieldOptions(mailBoard, "email_from_unknown", false)).toEqual([ai]);
  const withLookup = mailConditionFieldOptions(mailBoard, "email_from_unknown", true);
  expect(withLookup[0]).toEqual(ai);
  expect(withLookup.slice(1).map((o) => o.value)).toEqual(LOOKUP_FIELD_OPTIONS.map((o) => o.value));
  expect(withLookup.slice(1).every((o) => o.group === "Lookup")).toBe(true);
  // A reply on an item: the AI, then the item's columns.
  expect(mailConditionFieldOptions(mailBoard, "email_received", false)).toEqual([
    ai,
    ...["Owner", "Status", "Tags", "Due date", "Website"].map((label) => ({ value: mailBoard.columns.find((c) => c.title === label && c.scope === "item")!.id, label, group: "Columns" })),
  ]);
  expect(REPLY_OP_OPTIONS).toEqual([{ value: "is", label: "is" }, { value: "is_not", label: "is not" }]);
  expect(REPLY_VALUE_OPTIONS.map((o) => o.label)).toEqual([
    "Engaged", "Hot", "Interested", "Question", "Not now", "Referral", "Needs a look", "Not interested", "Asked to be removed", "Out of office", "Auto-reply", "Not relevant",
  ]);
  expect(REPLY_VALUE_OPTIONS[0]!.value).toBe("engaged");
});

test("the replies summary goes to the rule's creator or a member, and its step reads as a sentence", () => {
  expect(ACTION_LABELS.reply_summary).toBe("send the replies summary to");
  expect(summaryPersonOptions(board)).toEqual([
    { value: "creator", label: "the rule's creator", group: "Rule" },
    { value: "u-ana", label: "Ana", group: "Members" },
  ]);
});

test("the reply's variables: named in the hint, and a Date column takes {reply.follow_up}", () => {
  for (const name of ["{reply.label}", "{reply.reason}", "{reply.follow_up}"]) expect(VARIABLE_HINT).toContain(name);
  const due = mailBoard.columns.find((c) => c.id === "c-due")!;
  expect(decodeMailValue(due, " {reply.follow_up} ")).toBe("{reply.follow_up}");
  expect(encodeMailValue(due, "{reply.follow_up}")).toBe("{reply.follow_up}");
  expect(takesReplyVariables(due)).toBe(true);
  expect(takesReplyVariables(mailBoard.columns.find((c) => c.id === "c-web")!)).toBe(true);
  expect(takesReplyVariables(mailBoard.columns.find((c) => c.id === "c-status")!)).toBe(false);
  expect(takesReplyVariables(mailBoard.columns.find((c) => c.id === "c-owner")!)).toBe(false);
});
