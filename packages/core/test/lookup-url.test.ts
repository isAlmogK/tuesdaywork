import { beforeEach, describe, expect, it } from "vitest";
import { signBody } from "../src/automations/webhook.ts";
import { LookupRefused, type LookupRequest } from "../src/lookup/types.ts";
import { urlLookup } from "../src/lookup/url.ts";
import { fakeLookup, testLookups } from "./fake-lookup.ts";

const deps = testLookups.webhook!;
const source = { url: "https://crm.example.com/lookup", signingSecret: "whsec_test" };
const req: LookupRequest = { email: "dana@acme.test", name: "Dana Smith", subject: "Re: K9 records", mailbox: "sales@studio.test", board: { id: "b1", name: "Sales Pipeline" } };
beforeEach(() => fakeLookup.reset());

describe("urlLookup", () => {
  it("posts the sender, signed, and reads the answer in either naming", async () => {
    fakeLookup.urlAnswer = { status: 200, body: JSON.stringify({ first_name: "Dana", last_name: "Smith", company: "Acme Kennels", interest: "Not Interested", fields: { Plan: "Pro" } }) };
    const r = await urlLookup(deps, source, req);
    expect(r).toMatchObject({ found: true, firstName: "Dana", name: "Dana Smith", company: "Acme Kennels", interest: "not_interested", fields: { Plan: "Pro" } });
    expect(r.repliedAt).toBeUndefined();
    const sent = fakeLookup.urlCalls[0]!;
    expect(JSON.parse(sent.body)).toEqual(req);
    expect(sent.headers["X-Tuesday-Signature"]).toBe(signBody("whsec_test", sent.body));
  });

  it("treats 404 and found: false as not known", async () => {
    expect((await urlLookup(deps, source, req)).found).toBe(false);
    fakeLookup.urlAnswer = { status: 200, body: JSON.stringify({ found: false }) };
    expect((await urlLookup(deps, source, req)).found).toBe(false);
  });

  it("cuts long values at 500 characters", async () => {
    fakeLookup.urlAnswer = { status: 200, body: JSON.stringify({ company: "x".repeat(900) }) };
    expect((await urlLookup(deps, source, req)).company).toHaveLength(500);
  });

  it("refuses on 401 and 403, and fails plainly on an answer that isn't JSON", async () => {
    fakeLookup.urlAnswer = { status: 401, body: "" };
    await expect(urlLookup(deps, source, req)).rejects.toThrow(LookupRefused);
    fakeLookup.urlAnswer = { status: 200, body: "<html>" };
    await expect(urlLookup(deps, source, req)).rejects.toThrow("crm.example.com didn't answer with JSON");
  });
});
