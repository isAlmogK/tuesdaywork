import { expect, test } from "vitest";
import type { AutomationRun } from "@/lib/types";
import { checkMailText, enabledCount, filterRuns, lastRunText, runContext, runFailureText, runStatusText } from "./run-format";

const run = (over: Partial<AutomationRun>): AutomationRun => ({
  id: "r", itemId: "i", itemName: "Ship", status: "succeeded", reason: null, steps: [], failedStep: null, error: null, depth: 1, summary: null, lookup: null,
  startedAt: "2026-11-15T10:00:00.000Z", finishedAt: "2026-11-15T10:00:01.000Z", ...over,
});

test("the status says why a run was skipped", () => {
  expect(runStatusText(run({}))).toBe("Succeeded");
  expect(runStatusText(run({ status: "failed" }))).toBe("Failed");
  expect(runStatusText(run({ status: "skipped", reason: "conditions_not_met" }))).toBe("Skipped: conditions not met");
  expect(runStatusText(run({ status: "skipped", reason: "chain_limit" }))).toBe("Skipped: too many automations in a row");
  expect(runStatusText(run({ status: "skipped", reason: "rule_off" }))).toBe("Skipped: the rule was off");
  expect(runStatusText(run({ status: "skipped", reason: "item_gone" }))).toBe("Skipped: the item was deleted");
  expect(runStatusText(run({ status: "skipped", reason: "item_moved" }))).toBe("Skipped: the item moved to another board");
});

test("failures name the step and the error", () => {
  expect(runFailureText(run({}))).toBeNull();
  expect(runFailureText(run({
    status: "failed", failedStep: 1,
    steps: [{ type: "move_to_group", ok: true }, { type: "webhook", ok: false, error: { code: "webhook", message: "hooks.example.com answered 500" } }],
  }))).toBe("Step 2 (call a webhook): hooks.example.com answered 500");
  expect(runFailureText(run({ status: "failed", error: "Needs fixing: Action 1: the column was deleted" }))).toBe("Needs fixing: Action 1: the column was deleted");
});

test("the last run and the number of rules that are on", () => {
  const now = Date.parse("2026-11-15T10:05:00.000Z");
  expect(lastRunText(null, now)).toBe("Never ran");
  expect(lastRunText({ status: "succeeded", at: "2026-11-15T10:00:00.000Z" }, now)).toBe("Last run succeeded 5m ago");
  expect(lastRunText({ status: "failed", at: "2026-11-15T10:04:30.000Z" }, now)).toBe("Last run failed just now");
  expect(enabledCount([{ enabled: true }, { enabled: false }, { enabled: true }])).toBe(2);
});

test("filterRuns keeps what each tab shows", () => {
  const runs = [run({ id: "a" }), run({ id: "b", status: "failed" }), run({ id: "c", status: "skipped", reason: "rule_off" })];
  expect(filterRuns(runs, "all").map((r) => r.id)).toEqual(["a", "b"]);
  expect(filterRuns(runs, "failed").map((r) => r.id)).toEqual(["b"]);
  expect(filterRuns(runs, "skipped").map((r) => r.id)).toEqual(["c"]);
});

test("an email rule's run says which email started it and what the lookup answered", () => {
  expect(runStatusText(run({ status: "skipped", reason: "already_on_board" }))).toBe("Skipped: already on the board");
  expect(runContext(run({}))).toEqual([]);
  expect(runContext(run({ summary: "Email from dana@acme.test: Re: K9 records", lookup: "Instantly: Dana Smith, Acme Kennels, interested" })))
    .toEqual(["Email from dana@acme.test: Re: K9 records", "Instantly: Dana Smith, Acme Kennels, interested"]);
  expect(runContext(run({ summary: "Email from pat@newco.test: (no subject)" }))).toEqual(["Email from pat@newco.test: (no subject)"]);
});

test("the replies summary's skip, a reply on an item's run line, and a failed summary step", () => {
  expect(runStatusText(run({ status: "skipped", reason: "no_replies" }))).toBe("Skipped: no replies");
  expect(runContext(run({ summary: "Reply from dana@acme.test: Re: K9 records" }))).toEqual(["Reply from dana@acme.test: Re: K9 records"]);
  expect(runFailureText(run({
    status: "failed", failedStep: 0, steps: [{ type: "reply_summary", ok: false, error: { code: "x", message: "the person left the team" } }],
  }))).toBe("Step 1 (send the replies summary): the person left the team");
});

test("checking the last 30 days says how many senders it found", () => {
  expect(checkMailText({ queued: 0, senders: 0, mailboxes: 1 })).toBe("No new senders in the last 30 days");
  expect(checkMailText({ queued: 0, senders: 3, mailboxes: 1 })).toBe("No new senders in the last 30 days: the rule already ran for all 3");
  expect(checkMailText({ queued: 1, senders: 1, mailboxes: 1 })).toBe("Running the rule for 1 sender from the last 30 days");
  expect(checkMailText({ queued: 4, senders: 6, mailboxes: 2 })).toBe("Running the rule for 4 senders from the last 30 days");
});
