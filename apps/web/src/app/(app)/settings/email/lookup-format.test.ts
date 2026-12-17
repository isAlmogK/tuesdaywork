import { expect, test } from "vitest";
import { answerText, canSaveLookup, lookupState, usedByText, type LookupAnswer } from "./lookup-format";

const answer = (over: Partial<LookupAnswer>): LookupAnswer => ({
  found: true, firstName: "", lastName: "", name: "", company: "", title: "", website: "", phone: "", linkedin: "", campaign: "", interest: "", fields: {}, ...over,
});

test("a lookup's state says what to do when it needs attention", () => {
  expect(lookupState({ kind: "instantly", status: "active", lastError: null })).toEqual({ label: "Active", detail: "", problem: false });
  expect(lookupState({ kind: "instantly", status: "needs_attention", lastError: "Instantly didn't accept the key" }))
    .toEqual({ label: "Needs attention", detail: "Instantly didn't accept the key. Enter a new API key to start again.", problem: true });
  expect(lookupState({ kind: "url", status: "needs_attention", lastError: "crm.example.com refused the request (401)." }))
    .toEqual({ label: "Needs attention", detail: "crm.example.com refused the request (401). Check the URL and save it to start again.", problem: true });
});

test("a lookup can be saved once it has a name and its key or an https URL", () => {
  expect(canSaveLookup({ kind: "instantly", name: "Instantly", apiKey: " ", url: "" })).toBe(false);
  expect(canSaveLookup({ kind: "instantly", name: "Instantly", apiKey: "abc", url: "" })).toBe(true);
  expect(canSaveLookup({ kind: "instantly", name: " ", apiKey: "abc", url: "" })).toBe(false);
  expect(canSaveLookup({ kind: "url", name: "Our CRM", apiKey: "", url: "http://crm.example.com/who" })).toBe(false);
  expect(canSaveLookup({ kind: "url", name: "Our CRM", apiKey: "", url: "https://crm.example.com/who" })).toBe(true);
});

test("a test lookup's answer reads as a sentence", () => {
  expect(answerText(answer({ found: false }))).toBe("Not found: this lookup doesn't know that address.");
  expect(answerText(answer({ name: "Dana Smith", company: "Acme Kennels", title: "Owner", campaign: "K9 Q4", interest: "not_interested" })))
    .toBe("Found: Dana Smith, Acme Kennels, Owner, campaign K9 Q4, interest not interested.");
  expect(answerText(answer({}))).toBe("Found, with no details.");
});

test("the remove dialog names the rules that use the lookup", () => {
  expect(usedByText([])).toBe("No rule uses it.");
  expect(usedByText(["New lead from a cold email reply"])).toBe("1 rule uses it and will show Needs fixing until it gets another lookup: New lead from a cold email reply.");
  expect(usedByText(["A", "B"])).toBe("2 rules use it and will show Needs fixing until they get another lookup: A, B.");
});
