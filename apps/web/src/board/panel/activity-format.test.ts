import { expect, test } from "vitest";
import { activityLine, canUndo, describeActivity, viaLabel } from "./activity-format";

const titles = (id: string): string | undefined => ({ c1: "Status", c2: "Owner" } as Record<string, string>)[id];

test("only undoable actions that were not undone get an Undo button", () => {
  expect(canUndo({ action: "items.update", undoneAt: null })).toBe(true);
  expect(canUndo({ action: "items.update", undoneAt: "2026-11-14T10:00:00.000Z" })).toBe(false);
  expect(canUndo({ action: "items.create", undoneAt: null })).toBe(false);
});

test("updates name the change", () => {
  expect(describeActivity({ action: "items.update", before: { name: "A", values: {} }, after: { name: "B", values: {} } }, titles)).toBe("renamed this item to “B”");
  expect(describeActivity({ action: "items.update", before: { name: "A", values: { c1: "x" } }, after: { name: "A", values: { c1: "y" } } }, titles)).toBe("changed Status");
  expect(describeActivity({ action: "items.update", before: { name: "A", values: {} }, after: { name: "A", values: { c1: "y", c2: ["u"] } } }, titles)).toBe("changed 2 values");
});

test("other actions have short descriptions", () => {
  expect(describeActivity({ action: "items.create", before: null, after: { name: "A" } }, titles)).toBe("created this item");
  expect(describeActivity({ action: "activity.undo", before: null, after: null }, titles)).toBe("undid a change");
  expect(describeActivity({ action: "custom.thing", before: null, after: null }, titles)).toBe("made a change to this item");
  expect(viaLabel("mcp")).toBe("through an AI agent");
  expect(viaLabel("ui")).toBe("in Tuesday");
  expect(viaLabel("automation")).toBe("by an automation");
  expect(viaLabel("automation", "When Status changes to Done, move the item to Done")).toBe("by the automation “When Status changes to Done, move the item to Done”");
  expect(viaLabel("ui", "ignored")).toBe("in Tuesday");
  expect(viaLabel("form")).toBe("through a form");
  expect(describeActivity({ action: "items.moveToBoard", before: { boardName: "Leads" }, after: { boardName: "Sales Pipeline" } }, titles)).toBe("moved this item from Leads");
  expect(describeActivity({ action: "items.moveToBoard", before: null, after: null }, titles)).toBe("moved this item from another board");
});

test("an automation's line leads with its rule, not the person who made the rule", () => {
  const names = new Map([["u1", "Maya Okafor"]]);
  const base = { actorId: "u1", action: "items.move", before: null, after: null };
  const rule = activityLine({ ...base, via: "automation", automationLabel: "Finished work moves to Done" }, names, titles);
  expect(rule).toEqual({ actor: "“Finished work moves to Done”", automation: true, sentence: "moved this item", via: null });
  const gone = activityLine({ ...base, via: "automation", automationLabel: null }, names, titles);
  expect(gone).toEqual({ actor: "An automation", automation: true, sentence: "moved this item", via: null });
  const person = activityLine({ ...base, via: "api", automationLabel: null }, names, titles);
  expect(person).toEqual({ actor: "Maya Okafor", automation: false, sentence: "moved this item", via: "through the API" });
});

test("email lines lead with who wrote, and say nothing about where the change came from", () => {
  const titles = () => undefined;
  const names = new Map([["u1", "Ada Lovelace"]]);
  const after = { subject: "Re: K9 records", address: "dana@acme.test", mailbox: "sales@x.test", emailId: "e1" };
  expect(activityLine({ actorId: null, via: "email", automationLabel: null, action: "email.received", before: null, after }, names, titles))
    .toEqual({ actor: "dana@acme.test", automation: false, sentence: "sent an email: “Re: K9 records”", via: null });
  expect(activityLine({ actorId: "u1", via: "email", automationLabel: null, action: "email.sent", before: null, after }, names, titles))
    .toEqual({ actor: "Ada Lovelace", automation: false, sentence: "emailed dana@acme.test: “Re: K9 records”", via: null });
  // Sent from Gmail or a sending tool, seen by the check: the mailbox is the actor.
  expect(activityLine({ actorId: null, via: "email", automationLabel: null, action: "email.sent", before: null, after: { ...after, subject: "" } }, names, titles))
    .toEqual({ actor: "sales@x.test", automation: false, sentence: "emailed dana@acme.test: “(no subject)”", via: null });
});
