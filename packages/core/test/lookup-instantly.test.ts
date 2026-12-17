import { beforeEach, describe, expect, it } from "vitest";
import { instantlyLookup, instantlyVerify, interestOf } from "../src/lookup/instantly.ts";
import { LookupRefused, LookupTrouble } from "../src/lookup/types.ts";
import { fakeLookup, GOOD_KEY, testLookups } from "./fake-lookup.ts";

const fetch = testLookups.fetch;
beforeEach(() => fakeLookup.reset());

describe("instantlyLookup", () => {
  it("asks for the lead by address and maps its fields", async () => {
    fakeLookup.campaigns.set("c1", "K9 Q4");
    fakeLookup.leads.set("dana@acme.test", [{
      email: "dana@acme.test", first_name: "Dana", last_name: "Smith", company_name: "Acme Kennels", job_title: "Owner", website: "acme.test",
      phone: "+1 555 0100", campaign: "c1", lt_interest_status: 1, timestamp_last_reply: "2026-12-15T10:00:00.000Z",
      payload: { firstName: "Dana", linkedIn: "https://linkedin.com/in/dana", "Dogs Count": 14, personalization: "Saw your kennel" },
    }]);
    const r = await instantlyLookup(fetch, GOOD_KEY, "Dana@Acme.test");
    expect(fakeLookup.calls[0]).toEqual({ url: "https://api.instantly.ai/api/v2/leads/list", body: { contacts: ["dana@acme.test"], limit: 10 } });
    expect(r).toMatchObject({
      found: true, firstName: "Dana", lastName: "Smith", name: "Dana Smith", company: "Acme Kennels", title: "Owner", website: "acme.test",
      phone: "+1 555 0100", linkedin: "https://linkedin.com/in/dana", campaign: "K9 Q4", interest: "interested", repliedAt: "2026-12-15T10:00:00.000Z",
    });
    // The rest of the lead's own fields; the ones already mapped are left out.
    expect(r.fields).toEqual({ "Dogs Count": "14", personalization: "Saw your kennel" });
  });

  it("answers not found for an address Instantly doesn't have", async () => {
    expect((await instantlyLookup(fetch, GOOD_KEY, "nobody@else.test")).found).toBe(false);
  });

  it("takes the lead that replied last when several campaigns hold the address", async () => {
    fakeLookup.leads.set("dana@acme.test", [
      { email: "dana@acme.test", company_name: "Old", timestamp_last_reply: "2026-11-01T00:00:00.000Z" },
      { email: "dana@acme.test", company_name: "New", timestamp_last_reply: "2026-12-14T00:00:00.000Z" },
      { email: "dana@acme.test", company_name: "Never" },
    ]);
    expect((await instantlyLookup(fetch, GOOD_KEY, "dana@acme.test")).company).toBe("New");
  });

  it("uses the campaign id when the key can't read campaign names", async () => {
    fakeLookup.leads.set("dana@acme.test", [{ email: "dana@acme.test", campaign: "c9" }]);
    expect((await instantlyLookup(fetch, GOOD_KEY, "dana@acme.test")).campaign).toBe("c9");
  });

  it("refuses on 401, 403 and 402, and reports trouble on 429 and 5xx", async () => {
    await expect(instantlyLookup(fetch, "wrong", "dana@acme.test")).rejects.toThrow(LookupRefused);
    fakeLookup.status = 402;
    await expect(instantlyLookup(fetch, GOOD_KEY, "dana@acme.test")).rejects.toThrow("Instantly didn't accept the key");
    fakeLookup.status = 429;
    await expect(instantlyLookup(fetch, GOOD_KEY, "dana@acme.test")).rejects.toThrow(LookupTrouble);
    fakeLookup.status = 503;
    await expect(instantlyLookup(fetch, GOOD_KEY, "dana@acme.test")).rejects.toThrow(LookupTrouble);
  });

  it("checks a key with one small request", async () => {
    await expect(instantlyVerify(fetch, GOOD_KEY)).resolves.toBeUndefined();
    await expect(instantlyVerify(fetch, "wrong")).rejects.toThrow(LookupRefused);
  });
});

describe("interestOf", () => {
  it.each([
    [1, "interested"], [-1, "not_interested"], [-3, "not_interested"], [2, "meeting_booked"], [3, "meeting_booked"], [0, "out_of_office"],
    [-2, "wrong_person"], [4, "other"], [-4, "other"], [17, "other"],
  ])("maps label %s to %s", (label, interest) => {
    expect(interestOf({ lt_interest_status: label })).toBe(interest);
  });
  it("has no interest without a label, unless the lead unsubscribed", () => {
    expect(interestOf({})).toBe("");
    expect(interestOf({ status: -2 })).toBe("unsubscribed");
    expect(interestOf({ status: -2, lt_interest_status: 1 })).toBe("interested");
  });
});
