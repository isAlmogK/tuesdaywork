import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { member } from "../src/db/schema/auth.ts";
import { formSubmissions } from "../src/db/schema/forms.ts";
import { DEFAULT_AFTER_SUBMIT, DEFAULT_FORM_DESIGN, FORM_CREATOR_LEFT, NEW_QUESTION_TYPES } from "../src/form-text.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Demo Request" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Email" });
  const col = (title: string) => board.columns.find((c) => c.title === title && c.scope === "item")!;
  const name = { columnId: "name", label: "Company", required: true };
  const create = (over: Record<string, unknown> = {}) => a.call("forms.create", {
    boardId: board.id, title: "Demo Request", questions: [name, { columnId: email.id, label: "Work email", help: "We reply here", required: true }], ...over,
  });
  return { a, ws, board, email, col, name, create };
}

test("create keeps a draft and a closed live copy; list shows the board's forms in order", async () => {
  const { a, board, email, create } = await setup();
  const form = await create();
  const questions = [{ columnId: "name", label: "Company", required: true }, { columnId: email.id, label: "Work email", help: "We reply here", required: true }];
  expect(form).toMatchObject({
    boardId: board.id, title: "Demo Request", intro: "", groupId: null, afterSubmit: DEFAULT_AFTER_SUBMIT, access: "public", enabled: false,
    design: DEFAULT_FORM_DESIGN, publishedAt: null, hasUnpublishedChanges: true,
    createdBy: a.userId, createdByName: "Owner", canEdit: true, submissions: 0, problems: [], questions,
    draft: { title: "Demo Request", intro: "", groupId: null, afterSubmit: DEFAULT_AFTER_SUBMIT, access: "public", design: DEFAULT_FORM_DESIGN, questions },
  });
  expect(form.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
  // The old { type: "redirect" } shape still works and comes back converted.
  const second = await create({ title: "Partners", access: "team", afterSubmit: { type: "redirect", url: "https://example.com/thanks" } });
  expect(second).toMatchObject({ access: "team", afterSubmit: { text: "Thanks! Your answers were sent.", redirectUrl: "https://example.com/thanks" } });
  expect(second.token).not.toBe(form.token);
  expect((await a.call("forms.list", { boardId: board.id })).forms.map((f) => f.title)).toEqual(["Demo Request", "Partners"]);
  const { entries } = await a.call("activity.list", { targetId: form.id });
  expect(entries.map((e) => e.action)).toEqual(["forms.create"]);
});

test("a new form starts with the board name and only the Name question; its first publish turns answers on", async () => {
  const { a, board } = await setup();
  const form = await a.call("forms.create", { boardId: board.id });
  expect(form).toMatchObject({
    title: "Demo Request", enabled: false, publishedAt: null, hasUnpublishedChanges: true,
    draft: { title: "Demo Request", questions: [{ columnId: "name", label: "Name", required: true }] },
  });
  const live = await a.call("forms.publish", { formId: form.id });
  expect(live).toMatchObject({ enabled: true, hasUnpublishedChanges: false, publishedAt: expect.any(String) });
  await a.call("forms.update", { formId: form.id, enabled: false });
  // A later publish leaves Accepting answers as it is.
  expect((await a.call("forms.publish", { formId: form.id })).enabled).toBe(false);
  const { entries } = await a.call("activity.list", { targetId: form.id });
  expect(entries.map((e) => e.action)).toEqual(expect.arrayContaining(["forms.create", "forms.publish", "forms.update"]));
});

test("every question, the group and the redirect are checked against the board, with field details", async () => {
  const { a, board, email, col, name } = await setup();
  const other = await setup();
  await expect(a.call("forms.create", {
    boardId: board.id, title: "Bad",
    questions: [
      { columnId: email.id, label: "Email", required: true },
      { columnId: col("Owner").id, label: "Owner", required: false },
      { columnId: other.email.id, label: "Elsewhere", required: false },
      { columnId: email.id, label: "Again", required: false },
    ],
    groupId: other.board.groups[0]!.id,
    afterSubmit: { type: "redirect", url: "http://example.com" },
  })).rejects.toMatchObject({ code: "invalid", details: { fields: {
    "questions.0.columnId": expect.stringContaining("always the item name"),
    "questions.1.columnId": expect.stringContaining("People columns can't be on a form"),
    "questions.2.columnId": expect.stringContaining("No column"),
    "questions.3.columnId": "This column is already a question on the form.",
    groupId: expect.stringContaining("No group"),
    "afterSubmit.redirectUrl": "Redirects must use https://",
  } } });
  await expect(a.call("forms.create", { boardId: board.id, title: "Optional name", questions: [{ ...name, required: false }] }))
    .rejects.toMatchObject({ details: { fields: { "questions.0.required": "The name question is always required." } } });
  const ok = await a.call("forms.create", { boardId: board.id, title: "Grouped", questions: [name, { columnId: col("Priority").id, label: "Urgency", required: false }], groupId: board.groups[0]!.id });
  expect(ok.groupId).toBe(board.groups[0]!.id);
});

test("only a Text question can be hidden, never required, and needs the URL parameter it reads", async () => {
  const { a, board, name } = await setup();
  const source = await a.call("columns.create", { boardId: board.id, type: "text", title: "Source" });
  const pick = await a.call("columns.create", { boardId: board.id, type: "dropdown", title: "Pick" });
  await expect(a.call("forms.create", {
    boardId: board.id, title: "Hidden", access: "public",
    questions: [name, { columnId: pick.id, label: "Pick", required: false, hidden: true, hiddenValue: { fromParam: "pick" } }],
  })).rejects.toMatchObject({ code: "invalid", details: { fields: { "questions.1.hidden": "Only Text questions can be hidden." } } });
  await expect(a.call("forms.create", {
    boardId: board.id, title: "Hidden", access: "public",
    questions: [name, { columnId: source.id, label: "Source", required: true, hidden: true }],
  })).rejects.toMatchObject({ code: "invalid", details: { fields: {
    "questions.1.hiddenValue": "A hidden question needs the URL parameter it reads.",
    "questions.1.required": "A hidden question can't be required.",
  } } });
  const ok = await a.call("forms.create", {
    boardId: board.id, title: "Hidden ok", access: "public",
    questions: [name, { columnId: source.id, label: "Source", required: false, hidden: true, hiddenValue: { fromParam: "source", fallback: "site" } }],
  });
  expect(ok.questions[1]).toMatchObject({ hidden: true, hiddenValue: { fromParam: "source", fallback: "site" } });
  expect(ok.draft.questions[1]).toMatchObject({ hidden: true, hiddenValue: { fromParam: "source", fallback: "site" } });
});

test("any member creates and reads; only the creator or an admin edits, publishes, regenerates or deletes", async () => {
  const { a, board, name } = await setup();
  const mate = await addMember(a.accountId, "member");
  const other = await addMember(a.accountId, "member");
  const form = await mate.call("forms.create", { boardId: board.id, title: "Mate's", questions: [name] });
  expect(await other.call("forms.get", { formId: form.id })).toMatchObject({ canEdit: false, createdByName: "Teammate" });
  const refused = { code: "forbidden", message: "Only the person who made this form, or an admin, can change it" };
  await expect(other.call("forms.update", { formId: form.id, title: "Mine now" })).rejects.toMatchObject(refused);
  await expect(other.call("forms.publish", { formId: form.id })).rejects.toMatchObject(refused);
  await expect(other.call("forms.regenerateToken", { formId: form.id })).rejects.toMatchObject(refused);
  await expect(other.call("forms.delete", { formId: form.id })).rejects.toMatchObject(refused);
  expect(await mate.call("forms.update", { formId: form.id, title: "Renamed", enabled: false })).toMatchObject({ draft: { title: "Renamed" }, enabled: false });
  expect(await a.call("forms.update", { formId: form.id, intro: "**Hi**" })).toMatchObject({ draft: { intro: "**Hi**" }, canEdit: true });
});

test("regenerateToken changes the link; delete keeps the items and the counted submissions go with it", async () => {
  const { a, board, create } = await setup();
  const form = await create();
  const fresh = await a.call("forms.regenerateToken", { formId: form.id });
  expect(fresh.token).not.toBe(form.token);
  expect(fresh.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
  const item = await a.call("items.create", { boardId: board.id, name: "Acme" });
  await db.insert(formSubmissions).values({ accountId: a.accountId, formId: form.id, ipHash: "h", accepted: true, itemId: item.id });
  await db.insert(formSubmissions).values({ accountId: a.accountId, formId: form.id, ipHash: "h", accepted: false });
  expect((await a.call("forms.get", { formId: form.id })).submissions).toBe(1);
  expect(await a.call("forms.delete", { formId: form.id })).toEqual({ deleted: true });
  await expect(a.call("forms.get", { formId: form.id })).rejects.toMatchObject({ code: "not_found" });
  expect(await a.call("items.get", { itemId: item.id })).toMatchObject({ name: "Acme" });
  expect(await db.select().from(formSubmissions).where(eq(formSubmissions.formId, form.id))).toEqual([]);
});

test("update writes the draft; publish makes it live; enabled applies at once", async () => {
  const { a, email, name, create } = await setup();
  const form = await create();
  await a.call("forms.publish", { formId: form.id });
  const edited = await a.call("forms.update", {
    formId: form.id, title: "Book a demo", intro: "Tell us about you", design: { accent: "green", band: false }, questions: [name],
    afterSubmit: { text: "Thanks!", redirectUrl: "https://example.com/book", redirectDelaySeconds: 3 },
  });
  expect(edited).toMatchObject({
    title: "Demo Request", intro: "", design: DEFAULT_FORM_DESIGN, afterSubmit: DEFAULT_AFTER_SUBMIT, hasUnpublishedChanges: true,
    draft: {
      title: "Book a demo", intro: "Tell us about you", design: { accent: "green", band: false }, questions: [name],
      afterSubmit: { text: "Thanks!", redirectUrl: "https://example.com/book", redirectDelaySeconds: 3 },
    },
  });
  expect(edited.questions.map((q) => q.columnId)).toEqual(["name", email.id]);
  expect(await a.call("forms.update", { formId: form.id, enabled: false })).toMatchObject({ enabled: false, hasUnpublishedChanges: true, draft: { title: "Book a demo" } });
  const live = await a.call("forms.publish", { formId: form.id });
  expect(live).toMatchObject({ title: "Book a demo", intro: "Tell us about you", design: { accent: "green", band: false }, enabled: false, hasUnpublishedChanges: false });
  expect(live.questions).toEqual([name]);
});

test("publish: true on create or update makes the draft live in the same call; a draft that can't publish saves nothing", async () => {
  const { a, create } = await setup();
  const form = await create({ publish: true });
  expect(form).toMatchObject({ enabled: true, publishedAt: expect.any(String), hasUnpublishedChanges: false });
  const { entries } = await a.call("activity.list", { targetId: form.id });
  expect(entries.map((e) => e.action)).toEqual(expect.arrayContaining(["forms.create", "forms.publish"]));

  const edited = await a.call("forms.update", { formId: form.id, title: "Book a demo", publish: true });
  expect(edited).toMatchObject({ title: "Book a demo", hasUnpublishedChanges: false, draft: { title: "Book a demo" } });

  await expect(a.call("forms.update", { formId: form.id, title: "", publish: true }))
    .rejects.toMatchObject({ code: "invalid", details: { fields: { title: "Give the form a title." } } });
  // The whole call rolls back: the draft keeps its last good title.
  expect((await a.call("forms.get", { formId: form.id })).draft.title).toBe("Book a demo");
  // Without publish, update still only writes the draft.
  expect(await a.call("forms.update", { formId: form.id, title: "Later" })).toMatchObject({ title: "Book a demo", hasUnpublishedChanges: true });
});

test("an unfinished draft saves; publish lists each problem by path; Accepting answers waits for the first publish", async () => {
  const { a, email, create } = await setup();
  const other = await setup();
  const form = await create();
  const draft = await a.call("forms.update", {
    formId: form.id, title: "", groupId: other.board.groups[0]!.id, afterSubmit: { text: "", redirectUrl: "http://example.com" },
    questions: [{ columnId: "name", label: "Company", required: true }, { columnId: email.id, label: "", required: false }, { columnId: other.email.id, label: "Elsewhere", required: false }],
  });
  expect(draft.draft).toMatchObject({ title: "", afterSubmit: { text: "", redirectUrl: "http://example.com" } });
  await expect(a.call("forms.update", { formId: form.id, enabled: true }))
    .rejects.toMatchObject({ code: "invalid", details: { fields: { enabled: expect.stringContaining("Publish") } } });
  await expect(a.call("forms.publish", { formId: form.id })).rejects.toMatchObject({
    code: "invalid", message: expect.stringContaining("can't be published"),
    details: { fields: {
      title: "Give the form a title.",
      "questions.1.label": "Each question needs a label.",
      "questions.2.columnId": expect.stringContaining("No column"),
      groupId: expect.stringContaining("No group"),
      "afterSubmit.text": "Write the message people see after they submit.",
      "afterSubmit.redirectUrl": "Redirects must use https://",
    } },
  });
  expect((await a.call("forms.get", { formId: form.id })).publishedAt).toBeNull();
});

test("a deleted column leaves the draft at once and stays in the live form, Needs fixing, until the next publish", async () => {
  const { a, board, email, name } = await setup();
  const mate = await addMember(a.accountId, "member");
  const form = await mate.call("forms.create", { boardId: board.id, title: "Mate's", questions: [name, { columnId: email.id, label: "Email", required: false }] });
  await mate.call("forms.publish", { formId: form.id });
  await a.call("columns.delete", { columnId: email.id });
  const after = await a.call("forms.get", { formId: form.id });
  expect(after.draft.questions.map((q) => q.columnId)).toEqual(["name"]);
  expect(after.questions.map((q) => q.columnId)).toEqual(["name", email.id]);
  expect(after).toMatchObject({ problems: ["Question 2: the column was deleted"], hasUnpublishedChanges: true });
  // It can still be renamed or switched off without fixing it first.
  expect(await a.call("forms.update", { formId: form.id, title: "Renamed", enabled: false })).toMatchObject({ draft: { title: "Renamed" }, enabled: false });
  expect(await a.call("forms.publish", { formId: form.id })).toMatchObject({ title: "Renamed", problems: [], questions: [name] });
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId)));
  expect((await a.call("forms.get", { formId: form.id })).problems).toEqual([FORM_CREATOR_LEFT]);
});

test("addQuestion makes a column of each type and adds its question to the draft, titled by its label; titles are unique", async () => {
  const { a, board, create } = await setup();
  const form = await create();
  for (const t of NEW_QUESTION_TYPES) {
    const { form: f, column } = await a.call("forms.addQuestion", { formId: form.id, type: t.type });
    // setup made an Email column already.
    const title = t.type === "email" ? "Email 2" : t.name;
    expect(column).toMatchObject({ boardId: board.id, scope: "item", type: t.column, title });
    // A new question's column is named after the question: syncTitle starts on.
    expect(f.draft.questions.at(-1)).toEqual({ columnId: column.id, label: title, required: false, syncTitle: true });
  }
  const cols = (await a.call("boards.get", { boardId: board.id })).columns;
  const single = cols.find((c) => c.title === "Single choice")!;
  expect((single.settings.labels as { name: string }[]).map((l) => l.name)).toEqual(["Option 1", "Option 2"]);
  expect(single.settings.doneLabelId).toBeUndefined();
  expect(cols.find((c) => c.title === "Multiple choice")!.settings).toMatchObject({ multiple: true, options: [{ name: "Option 1" }, { name: "Option 2" }] });
  const again = await a.call("forms.addQuestion", { formId: form.id, type: "short_text", position: 1 });
  expect(again.column.title).toBe("Short text 2");
  expect(again.form.draft.questions[1]).toEqual({ columnId: again.column.id, label: "Short text 2", required: false, syncTitle: true });
  const named = await a.call("forms.addQuestion", { formId: form.id, type: "email", label: "Work email" });
  expect(named.column.title).toBe("Work email");
  expect(named.form.draft.questions.at(-1)!.label).toBe("Work email");
  // The live form changes only on publish.
  expect(named.form.questions).toHaveLength(2);
  const { entries } = await a.call("activity.list", { targetId: named.column.id });
  expect(entries.map((e) => e.action)).toEqual(["columns.create"]);
  // Relabelling the new question renames its column.
  const relabelled = named.form.draft.questions.map((q) => (q.columnId === named.column.id ? { ...q, label: "Your email" } : q));
  await a.call("forms.update", { formId: form.id, questions: relabelled });
  expect((await a.call("boards.get", { boardId: board.id })).columns.find((c) => c.id === named.column.id)!.title).toBe("Your email");
});

test("addQuestion with a label another column already has keeps the label, titles the column uniquely and leaves syncTitle off", async () => {
  const { a, board, email, create } = await setup();
  const form = await create();
  const { form: f, column } = await a.call("forms.addQuestion", { formId: form.id, type: "email", label: "Email" });
  expect(column.title).toBe("Email 2");
  // The label and the column title differ, so syncing would rename the column back to "Email".
  expect(f.draft.questions.at(-1)).toEqual({ columnId: column.id, label: "Email", required: false });
  await a.call("forms.update", { formId: form.id, questions: f.draft.questions });
  const titles = (await a.call("boards.get", { boardId: board.id })).columns.filter((c) => c.id === email.id || c.id === column.id).map((c) => c.title);
  expect(titles.sort()).toEqual(["Email", "Email 2"]);
});

test("addQuestion adds an existing board column once, never a People column or another board's", async () => {
  const { a, col, create } = await setup();
  const other = await setup();
  const form = await create();
  const priority = col("Priority");
  const { form: f } = await a.call("forms.addQuestion", { formId: form.id, columnId: priority.id, position: 1 });
  expect(f.draft.questions.map((q) => q.columnId)).toEqual(["name", priority.id, expect.any(String)]);
  expect(f.draft.questions[1]).toEqual({ columnId: priority.id, label: "Priority", required: false });
  await expect(a.call("forms.addQuestion", { formId: form.id, columnId: priority.id }))
    .rejects.toMatchObject({ code: "invalid", message: "This column is already a question on the form." });
  await expect(a.call("forms.addQuestion", { formId: form.id, columnId: col("Owner").id }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("people column") });
  await expect(a.call("forms.addQuestion", { formId: form.id, columnId: other.email.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("forms.addQuestion", { formId: form.id })).rejects.toMatchObject({ code: "invalid" });
  const mate = await addMember(a.accountId, "member");
  await expect(mate.call("forms.addQuestion", { formId: form.id, type: "short_text" })).rejects.toMatchObject({ code: "forbidden" });
});

test("with syncTitle on, the label renames the column, and renaming the column changes the label", async () => {
  const { a, board, email, name, create } = await setup();
  const form = await create();
  const other = await create({ title: "Partners" });
  const updated = await a.call("forms.update", { formId: form.id, questions: [name, { columnId: email.id, label: "Work email", required: true, syncTitle: true }] });
  expect(updated.draft.questions[1]).toMatchObject({ label: "Work email", syncTitle: true });
  const titleOf = async () => (await a.call("boards.get", { boardId: board.id })).columns.find((c) => c.id === email.id)!.title;
  expect(await titleOf()).toBe("Work email");
  await a.call("columns.update", { columnId: email.id, title: "Contact email" });
  expect((await a.call("forms.get", { formId: form.id })).draft.questions[1]!.label).toBe("Contact email");
  // Without syncTitle a label stays as written.
  expect((await a.call("forms.get", { formId: other.id })).draft.questions[1]!.label).toBe("Work email");
  const { entries } = await a.call("activity.list", { targetId: email.id });
  expect(entries.map((e) => e.action)).toEqual(expect.arrayContaining(["columns.create", "columns.update"]));
});

test("another team's forms and boards are not_found", async () => {
  const { a, board, create, name } = await setup();
  const form = await create();
  const other = await createTestAccount();
  await expect(other.call("forms.get", { formId: form.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("forms.list", { boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("forms.create", { boardId: board.id, title: "x", questions: [name] })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("forms.update", { formId: form.id, title: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("forms.publish", { formId: form.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("forms.addQuestion", { formId: form.id, type: "short_text" })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("forms.regenerateToken", { formId: form.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("forms.delete", { formId: form.id })).rejects.toMatchObject({ code: "not_found" });
  expect(a.accountId).not.toBe(other.accountId);
});
