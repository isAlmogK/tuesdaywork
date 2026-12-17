import { expect, test } from "vitest";
import {
  setupWaitlist, WAITLIST_AFTER_SUBMIT, WAITLIST_BOARD, WAITLIST_DAY10_SUBJECT, WAITLIST_DAY3_SUBJECT, WAITLIST_SOURCE_PARAM, WAITLIST_SUBJECT,
} from "../src/index.ts";
import { asTestAccount, insertAccount, insertUser } from "./helpers.ts";

async function owner() {
  const userId = await insertUser("Owner");
  const accountId = await insertAccount(userId);
  return asTestAccount(accountId, userId, "owner");
}

test("setup builds the board, a published public form, the confirmation rule and the welcome emails", async () => {
  const a = await owner();
  const s = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  expect(s.created).toEqual({ board: true, form: true, rules: 4 });
  const board = await a.call("boards.get", { boardId: s.boardId });
  expect(board.name).toBe(WAITLIST_BOARD);
  expect(board.groups.map((g) => g.name)).toEqual(["Signed up"]);
  expect(board.columns.filter((c) => c.scope === "item").map((c) => [c.title, c.type])).toEqual([
    ["Email", "email"], ["Role", "dropdown"], ["Team size", "dropdown"], ["Today we use", "dropdown"],
    ["Hosting", "dropdown"], ["Interested in", "dropdown"], ["Move first", "long_text"], ["Company", "text"],
    ["Source", "text"], ["Joined", "date"],
  ]);
  const interested = board.columns.find((c) => c.title === "Interested in")!;
  expect(interested.settings).toMatchObject({ multiple: true });
  expect(board.columns.find((c) => c.title === "Role")!.settings).toMatchObject({ multiple: false });
  const form = await a.call("forms.get", { formId: s.formId });
  expect(form).toMatchObject({ enabled: true, access: "public", token: s.token, afterSubmit: { text: WAITLIST_AFTER_SUBMIT } });
  expect(form.questions.map((q) => [q.label, q.required])).toEqual([
    ["Your name", true], ["Email", true], ["Company", false], ["Role", true], ["Team size", true],
    ["Today we use", true], ["Hosting", true], ["Interested in", false], ["What would you move first?", false], ["Source", false],
  ]);
  expect(form.questions.filter((q) => q.display === "buttons").map((q) => q.label)).toEqual(["Role", "Team size", "Today we use", "Hosting", "Interested in"]);
  const sourceCol = board.columns.find((c) => c.title === "Source")!;
  expect(form.questions.at(-1)).toEqual({
    columnId: sourceCol.id, label: "Source", required: false, hidden: true, hiddenValue: { fromParam: WAITLIST_SOURCE_PARAM, fallback: "site" },
  });
  const rule = await a.call("automations.get", { automationId: s.rules.confirmation });
  const emailCol = board.columns.find((c) => c.title === "Email")!;
  const joinedCol = board.columns.find((c) => c.title === "Joined")!;
  expect(rule.trigger).toEqual({ type: "item_created", formId: s.formId });
  expect(rule.actions).toMatchObject([{ type: "send_email", to: emailCol.id, subject: WAITLIST_SUBJECT }]);
  expect((rule.actions[0] as { body: string }).body).toContain("hello@tuesday.test");
  const joined = await a.call("automations.get", { automationId: s.rules.joined });
  expect(joined.trigger).toEqual({ type: "item_created", formId: s.formId });
  expect(joined.actions).toEqual([{ type: "set_column", columnId: joinedCol.id, value: "today" }]);
  for (const [id, offsetDays, subject] of [[s.rules.day3, 3, WAITLIST_DAY3_SUBJECT], [s.rules.day10, 10, WAITLIST_DAY10_SUBJECT]] as const) {
    const r = await a.call("automations.get", { automationId: id });
    expect(r.trigger).toEqual({ type: "date_arrives", columnId: joinedCol.id, offsetDays, time: "10:00" });
    expect(r.actions).toMatchObject([{ type: "send_email", to: emailCol.id, subject }]);
    const body = (r.actions[0] as { body: string }).body;
    expect(body).toMatch(/^Hi \{item\},/);
    expect(body).toContain("To be removed from the list, write to hello@tuesday.test.");
  }
});

test("running it again makes nothing and returns the same ids", async () => {
  const a = await owner();
  const first = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  const second = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  expect(second).toEqual({ ...first, created: { board: false, form: false, rules: 0 } });
  const { workspaces } = await a.call("workspaces.list", {});
  expect(workspaces.filter((w) => w.name === "Tuesday")).toHaveLength(1);
  const { boards } = await a.call("boards.list", { workspaceId: first.workspaceId });
  expect(boards.filter((b) => b.name === WAITLIST_BOARD)).toHaveLength(1);
  const board = await a.call("boards.get", { boardId: first.boardId });
  const titles = board.columns.filter((c) => c.scope === "item").map((c) => c.title);
  expect(titles.filter((t) => t === "Source" || t === "Joined")).toEqual(["Source", "Joined"]);
  const { forms } = await a.call("forms.list", { boardId: first.boardId });
  expect(forms).toHaveLength(1);
  expect(forms[0]!.questions.filter((q) => q.hidden)).toHaveLength(1);
  const { automations } = await a.call("automations.list", { boardId: first.boardId });
  expect(automations).toHaveLength(4);
  const day3 = automations.find((r) => r.id === first.rules.day3)!;
  expect(day3.trigger).toMatchObject({ type: "date_arrives", offsetDays: 3, time: "10:00" });
});

test("setup upgrades a board made by the first version", async () => {
  // Simulate v1: run setup, then delete Source, Joined, the hidden question and the three new rules.
  const a = await owner();
  const first = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  for (const id of [first.rules.joined, first.rules.day3, first.rules.day10]) await a.call("automations.delete", { automationId: id });
  const form = await a.call("forms.get", { formId: first.formId });
  await a.call("forms.update", { formId: first.formId, questions: form.questions.filter((q) => !q.hidden), publish: true });
  const board = await a.call("boards.get", { boardId: first.boardId });
  for (const c of board.columns.filter((c) => c.title === "Source" || c.title === "Joined")) await a.call("columns.delete", { columnId: c.id });

  const upgraded = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  expect(upgraded.created).toEqual({ board: false, form: false, rules: 3 });
  expect(upgraded).toMatchObject({ boardId: first.boardId, formId: first.formId, token: first.token });
  expect(upgraded.rules.confirmation).toBe(first.rules.confirmation);
  const after = await a.call("boards.get", { boardId: first.boardId });
  const source = after.columns.find((c) => c.scope === "item" && c.title === "Source")!;
  expect(after.columns.some((c) => c.scope === "item" && c.title === "Joined")).toBe(true);
  const upgradedForm = await a.call("forms.get", { formId: first.formId });
  expect(upgradedForm.hasUnpublishedChanges).toBe(false);
  expect(upgradedForm.questions.at(-1)).toMatchObject({ columnId: source.id, hidden: true, hiddenValue: { fromParam: "source", fallback: "site" } });
  expect((await a.call("automations.list", { boardId: first.boardId })).automations).toHaveLength(4);

  const again = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  expect(again).toEqual({ ...upgraded, created: { board: false, form: false, rules: 0 } });
});

test("a rerun after the email text changed restores the current text on the reused rules", async () => {
  const a = await owner();
  const first = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  for (const id of [first.rules.confirmation, first.rules.day3, first.rules.day10]) {
    const r = await a.call("automations.get", { automationId: id });
    const email = r.actions[0] as { type: "send_email"; to: string; subject: string; body: string };
    await a.call("automations.update", { automationId: id, actions: [{ ...email, subject: "Old subject", body: "locked in while the subscription stays active" }] });
  }
  const again = await setupWaitlist(a.call, { contactEmail: "hello@tuesday.test" });
  expect(again.created.rules).toBe(0);
  for (const [id, subject] of [[first.rules.confirmation, WAITLIST_SUBJECT], [first.rules.day3, WAITLIST_DAY3_SUBJECT], [first.rules.day10, WAITLIST_DAY10_SUBJECT]] as const) {
    const r = await a.call("automations.get", { automationId: id });
    const email = r.actions[0] as { subject: string; body: string };
    expect(email.subject).toBe(subject);
    expect(email.body).toContain("hello@tuesday.test");
    expect(email.body).not.toContain("stays active");
  }
  const conf = (await a.call("automations.get", { automationId: first.rules.confirmation })).actions[0] as { body: string };
  expect(conf.body).toContain("two short notes on how Tuesday works");
});
