import { expect, test } from "vitest";
import { activitySentence, actorName } from "./activity-sentence";

const item = { id: "i1", name: "Hero copy" };
const entry = (action: string, extra: Partial<Parameters<typeof activitySentence>[0]> = {}) =>
  ({ action, before: null, after: null, item, columnTitles: {}, ...extra });

test("item entries name the item", () => {
  expect(activitySentence(entry("items.create"))).toBe("created Hero copy");
  expect(activitySentence(entry("comments.create"))).toBe("posted an update on Hero copy");
  expect(activitySentence(entry("items.moveToBoard", { before: { boardName: "Inbox" } }))).toBe("moved Hero copy here from Inbox");
});

test("an update names the one column it changed, or counts them, or says it renamed", () => {
  const titles = { c1: "Status", c2: "Due date" };
  expect(activitySentence(entry("items.update", { before: { values: { c1: "a" } }, after: { values: { c1: "b" } }, columnTitles: titles })))
    .toBe("changed Status on Hero copy");
  expect(activitySentence(entry("items.update", { before: { values: { c1: "a" } }, after: { values: { c1: "b", c2: { date: "2026-12-01" } } }, columnTitles: titles })))
    .toBe("changed 2 values on Hero copy");
  expect(activitySentence(entry("items.update", { before: { name: "Draft" }, after: { name: "Hero copy" } }))).toBe("renamed Draft to “Hero copy”");
});

test("board entries", () => {
  expect(activitySentence(entry("boards.create", { item: null }))).toBe("created the board");
  expect(activitySentence(entry("import.board", { item: null }))).toBe("imported the board");
  expect(activitySentence(entry("import.append", { item: null, after: { items: 300 } }))).toBe("imported 300 more items");
  expect(activitySentence(entry("import.append", { item: null, after: { items: 1 } }))).toBe("imported 1 more item");
});

test("the actor: a member, an automation, or someone", () => {
  const names = new Map([["u1", "Dana"]]);
  expect(actorName({ actorId: "u1", via: "ui" }, names)).toBe("Dana");
  expect(actorName({ actorId: null, via: "automation" }, names)).toBe("An automation");
  expect(actorName({ actorId: "gone", via: "api" }, names)).toBe("Someone");
});

test("an automation's entry is named by its rule, never by the person who made the rule", () => {
  const names = new Map([["u1", "Maya Okafor"]]);
  expect(actorName({ actorId: "u1", via: "automation", automationLabel: "Finished work moves to Done" }, names)).toBe("“Finished work moves to Done”");
  expect(actorName({ actorId: "u1", via: "automation", automationLabel: null }, names)).toBe("An automation");
  expect(actorName({ actorId: "u1", via: "ui", automationLabel: null }, names)).toBe("Maya Okafor");
});

// Every action core logs (grep -rhoE 'action: "[a-zA-Z.]+"' packages/core/src, plus import.*), a few the plan named and an unknown one.
const LOGGED = [
  "activity.undo", "automations.create", "automations.delete", "automations.setEnabled", "automations.update",
  "boards.create", "boards.delete", "boards.update", "columns.convertToPriority", "columns.create", "columns.delete", "columns.update",
  "comments.create", "docs.create", "docs.delete", "docs.update", "files.create", "files.upload", "files.updateText", "files.delete",
  "folders.create", "folders.delete", "folders.update", "forms.addQuestion", "forms.create", "forms.delete", "forms.publish",
  "forms.regenerateToken", "forms.update", "groups.create", "groups.delete", "groups.update", "import.board", "import.append",
  "items.create", "items.delete", "items.move", "items.moveToBoard", "items.update", "items.bulkUpdate",
  "tokens.create", "tokens.revoke", "tokens.remove", "workspaces.create", "workspaces.delete", "workspaces.update", "email.received", "email.sent",
  "things.frobnicate",
];

test("every action reads as a plain sentence, never as an action id", () => {
  for (const action of LOGGED) {
    for (const extra of [{}, { item: null }]) {
      const s = activitySentence(entry(action, extra));
      expect(s, action).not.toBe("");
      expect(s, action).not.toMatch(/\b[a-z]+\.[a-zA-Z]+\b/);
    }
  }
});

test("settings, groups, columns, files, docs, forms and automations", () => {
  const board = { item: null };
  expect(activitySentence(entry("boards.update", { ...board, before: { name: "Plan" }, after: { name: "Plan" } }))).toBe("changed the board's settings");
  expect(activitySentence(entry("boards.update", { ...board, before: { name: "Plan" }, after: { name: "Launch plan" } }))).toBe("renamed the board to “Launch plan”");
  expect(activitySentence(entry("boards.delete", board))).toBe("deleted the board");
  expect(activitySentence(entry("tokens.remove", board))).toBe("removed a token");
  expect(activitySentence(entry("groups.create", { ...board, after: { name: "Next up" } }))).toBe("added the group Next up");
  expect(activitySentence(entry("groups.create", { ...board, after: { name: 42 } }))).toBe("added a group");
  expect(activitySentence(entry("columns.update", { ...board, before: { title: "Owner" }, after: { title: "Owner" } }))).toBe("changed the column Owner");
  expect(activitySentence(entry("columns.update", { ...board, before: { title: "Owner" }, after: { title: "Lead" } }))).toBe("renamed the column Owner to “Lead”");
  expect(activitySentence(entry("files.create"))).toBe("added a file to Hero copy");
  expect(activitySentence(entry("files.create", board))).toBe("added a file");
  expect(activitySentence(entry("files.updateText", { ...board, after: { name: "plan.md" } }))).toBe("edited the file plan.md");
  expect(activitySentence(entry("files.updateText", board))).toBe("edited a file");
  expect(activitySentence(entry("forms.publish", { ...board, after: { title: "Event sign-up" } }))).toBe("published the form Event sign-up");
  expect(activitySentence(entry("forms.publish", board))).toBe("published a form");
  expect(activitySentence(entry("automations.update", { ...board, after: { name: "Finished work moves to Done" } }))).toBe("changed the automation “Finished work moves to Done”");
  expect(activitySentence(entry("automations.update", board))).toBe("changed an automation");
  expect(activitySentence(entry("automations.setEnabled", { ...board, after: { enabled: false } }))).toBe("turned off an automation");
});

test("an action Tuesday has no sentence for yet still reads as a change", () => {
  expect(activitySentence(entry("things.frobnicate"))).toBe("made a change to Hero copy");
  expect(activitySentence(entry("things.frobnicate", { item: null }))).toBe("made a change to the board");
});

test("emails in the workspace feed", () => {
  const after = { subject: "Re: K9 records", address: "dana@acme.test", mailbox: "sales@x.test" };
  const acme = { id: "i2", name: "Acme" };
  expect(activitySentence(entry("email.received", { item: acme, after }))).toBe("emailed about Acme");
  expect(activitySentence(entry("email.sent", { item: acme, after }))).toBe("emailed dana@acme.test about Acme");
  expect(actorName({ actorId: null, via: "email", action: "email.received", after }, new Map())).toBe("dana@acme.test");
  expect(actorName({ actorId: null, via: "email", action: "email.sent", after }, new Map())).toBe("sales@x.test");
  expect(actorName({ actorId: null, via: "ui" }, new Map())).toBe("Someone");
});
