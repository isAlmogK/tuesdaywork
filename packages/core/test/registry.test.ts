import { expect, test } from "vitest";
import * as core from "../src/index.ts";

const EXPECTED = [
  "workspaces.create", "workspaces.list", "workspaces.update", "workspaces.delete", "workspaces.get", "workspaces.overview",
  "boards.create", "boards.list", "boards.get", "boards.update", "boards.delete", "boards.export",
  "groups.create", "groups.update", "groups.delete",
  "columns.create", "columns.update", "columns.convertToPriority", "columns.delete",
  "items.create", "items.get", "items.list", "items.search", "items.update", "items.bulkUpdate", "items.bulkMove", "items.bulkDelete", "items.move", "items.moveToBoard", "items.delete",
  "comments.create", "comments.list", "activity.list", "activity.undo", "members.list",
  "tokens.create", "tokens.list", "tokens.revoke", "tokens.remove", "connections.list", "connections.disconnect",
  "settings.getAi", "settings.setAiKey", "settings.getTimeZone", "settings.setTimeZone", "team.get", "team.rename", "plan.get",
  "profile.get", "profile.rename",
  "replies.list", "replies.get", "replies.markDone", "replies.addAsLead", "replies.setLabel",
  "prefs.get", "prefs.update",
  "myWork.get", "myWork.snooze", "myWork.hideBoard", "myWork.refresh", "myWork.planDay", "myWork.acceptPlan", "myWork.shutdown", "myWork.standup", "myWork.quickAdd",
  "inbox.list", "inbox.count", "inbox.markRead", "inbox.clear", "inbox.snooze",
  "folders.create", "folders.update", "folders.delete", "folders.list",
  "docs.create", "docs.get", "docs.list", "docs.update", "docs.delete", "docs.links",
  "locations.search",
  "files.create", "files.updateText", "files.upload", "files.list", "files.get", "files.getText", "files.delete", "folders.get",
  "import.upload", "import.start", "import.status", "import.step", "import.run",
  "automations.list", "automations.get", "automations.create", "automations.update", "automations.setEnabled", "automations.delete", "automations.runs", "automations.createSenderItem", "automations.checkMail",
  "forms.list", "forms.get", "forms.create", "forms.update", "forms.publish", "forms.addQuestion", "forms.delete", "forms.regenerateToken",
  "calendar.connect", "calendar.status", "calendar.setCalendars", "calendar.events", "calendar.setEventDone", "calendar.disconnect",
  "calendarSync.get", "calendarSync.enable", "calendarSync.disable",
  "mailboxes.list", "mailboxes.connect", "mailboxes.update", "mailboxes.disconnect", "mailboxes.setBoardDefault", "mailboxes.readWarmupTag",
  "lookupSources.list", "lookupSources.connect", "lookupSources.update", "lookupSources.disconnect", "lookupSources.test",
  "emails.list", "emails.send", "emails.retry",
  "goals.progress", "goals.preview", "goals.forBoard",
  "export.manifest", "export.records",
];

test("the registry has every v1 foundation action", () => {
  expect(Object.keys(core.actions).sort()).toEqual([...EXPECTED].sort());
});

test("every action is well described for AI clients", () => {
  for (const [name, action] of Object.entries(core.actions)) {
    expect(action.name).toBe(name);
    expect(action.description.length, name).toBeGreaterThan(15);
    expect(["read", "write", "destructive"]).toContain(action.kind);
    expect(["admin", "member"]).toContain(action.role);
  }
});

test("destructive actions say to confirm first", () => {
  for (const action of Object.values(core.actions)) {
    if (action.kind === "destructive") expect(action.description, action.name).toMatch(/confirm/i);
  }
});
