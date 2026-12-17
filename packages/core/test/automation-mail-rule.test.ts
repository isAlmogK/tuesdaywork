import { describe, expect, it } from "vitest";
import { mailVariables } from "../src/automation-text.ts";
import { lookupConditionsMet, lookupSummary, mailSummary, replyNotSeen } from "../src/automations/mail-rule.ts";
import { NOT_FOUND, type LookupResult } from "../src/lookup/types.ts";

const dana: LookupResult = {
  found: true, firstName: "Dana", lastName: "Smith", name: "Dana Smith", company: "Acme Kennels", title: "", website: "", phone: "", linkedin: "",
  campaign: "K9 Q4", interest: "not_interested", fields: { Plan: "Pro" }, repliedAt: "2026-12-15T10:00:20.000Z",
};
const vars = mailVariables({ sender: { address: "dana@acme.test", name: "Dana" }, subject: "Re: K9", mailbox: "sales@studio.test", lookup: dana });

describe("lookup conditions", () => {
  it("compares without case, and reads a source's own fields", () => {
    expect(lookupConditionsMet([{ field: "lookup.interest", op: "is", value: "not_interested" }], vars)).toBe(true);
    expect(lookupConditionsMet([{ field: "lookup.interest", op: "is_not", value: "not_interested" }], vars)).toBe(false);
    expect(lookupConditionsMet([{ field: "lookup.company", op: "contains", value: "kennels" }], vars)).toBe(true);
    expect(lookupConditionsMet([{ field: "lookup.Plan", op: "is", value: "pro" }], vars)).toBe(true);
    expect(lookupConditionsMet([{ field: "lookup.title", op: "is_empty" }, { field: "lookup.name", op: "is_not_empty" }], vars)).toBe(true);
    expect(lookupConditionsMet([{ field: "lookup.title", op: "is_not_empty" }], vars)).toBe(false);
  });
  it("treats everything as empty when there was no lookup", () => {
    const bare = mailVariables({ sender: { address: "dana@acme.test", name: "" }, subject: "", mailbox: "", lookup: null });
    expect(lookupConditionsMet([{ field: "lookup.interest", op: "is_not", value: "not_interested" }], bare)).toBe(true);
    expect(lookupConditionsMet([{ field: "lookup.interest", op: "is_empty" }], bare)).toBe(true);
  });
});

describe("waiting for Instantly to see the reply", () => {
  it("is over once the source's last reply is as new as the message (a minute of slack)", () => {
    expect(replyNotSeen(dana, "2026-12-15T10:00:00.000Z")).toBe(false);
    expect(replyNotSeen(dana, "2026-12-15T10:01:00.000Z")).toBe(false);
    expect(replyNotSeen(dana, "2026-12-15T10:05:00.000Z")).toBe(true);
    expect(replyNotSeen({ ...dana, repliedAt: "" }, "2026-12-15T10:00:00.000Z")).toBe(true);
  });
  it("never applies to a source that doesn't say when it saw a reply, or to an unknown sender", () => {
    expect(replyNotSeen({ ...dana, repliedAt: undefined }, "2026-12-15T10:05:00.000Z")).toBe(false);
    expect(replyNotSeen(NOT_FOUND, "2026-12-15T10:05:00.000Z")).toBe(false);
  });
});

it("summarises a run's start and its lookup", () => {
  expect(mailSummary("dana@acme.test", "Re: K9 records")).toBe("Email from dana@acme.test: Re: K9 records");
  expect(mailSummary("dana@acme.test", "")).toBe("Email from dana@acme.test: (no subject)");
  expect(lookupSummary("Instantly", { ...dana, interest: "interested" })).toBe("Instantly: Dana Smith, Acme Kennels, interested");
  expect(lookupSummary("Our CRM", { ...NOT_FOUND, found: true })).toBe("Our CRM: known");
});
