import { describe, expect, it } from "vitest";
import { mailVariables } from "../src/automation-text.ts";
import { fillValues, isRunValue, splitValues, usesSenderEmail } from "../src/automations/templates.ts";

const cols = [
  { id: "text", type: "text", title: "Campaign" }, { id: "email", type: "email", title: "Email" }, { id: "phone", type: "phone", title: "Phone" },
  { id: "link", type: "link", title: "Website" }, { id: "date", type: "date", title: "Follow Up" }, { id: "people", type: "people", title: "Assigned" },
  { id: "status", type: "status", title: "Status" },
];
const mail = mailVariables({
  sender: { address: "dana@acme.test", name: "Dana Smith" }, subject: "Re: K9", mailbox: "sales@studio.test",
  lookup: { firstName: "Dana", lastName: "Smith", name: "Dana Smith", company: "Acme Kennels", title: "Owner", website: "acme.test", phone: "call me", linkedin: "", campaign: "K9 Q4", interest: "interested", fields: {} },
});
const ctx = { mail, board: "Sales Pipeline", today: "2026-12-15", creator: "user-1" };

describe("values an email rule fills when it runs", () => {
  it("knows a template, today and creator from a plain value", () => {
    expect(isRunValue(cols[0]!, "{lookup.campaign}")).toBe(true);
    expect(isRunValue(cols[0]!, "Cold Email")).toBe(false);
    expect(isRunValue(cols[3]!, { url: "{lookup.website}" })).toBe(true);
    expect(isRunValue(cols[4]!, "today")).toBe(true);
    expect(isRunValue(cols[5]!, "creator")).toBe(true);
    expect(isRunValue(cols[6]!, "{lookup.interest}")).toBe(false);
  });

  it("splits what can be checked now from what is filled later, and names unknown variables", () => {
    const split = splitValues(cols, { text: "{lookup.campaign}", email: "{sender.email}", status: "label-1", date: "today", phone: "{sender.phone}" });
    expect(split.fixed).toEqual({ status: "label-1" });
    expect(split.problems).toEqual(["Phone: {sender.phone} isn't a variable. Use {sender.email}, {sender.name}, {lookup.company} and the like."]);
  });

  it("sees {sender.email} in an Email column, and only there", () => {
    expect(usesSenderEmail(cols, { email: " {Sender.Email} " })).toBe(true);
    expect(usesSenderEmail(cols, { text: "{sender.email}" })).toBe(false);
    expect(usesSenderEmail(cols, { email: "sales@studio.test" })).toBe(false);
  });

  it("fills variables, today and creator, and drops what is empty or doesn't fit its column", () => {
    expect(fillValues(cols, {
      text: "{lookup.campaign}", email: "{sender.email}", phone: "{lookup.phone}", link: { url: "{lookup.website}", text: "{lookup.company}" },
      date: "today", people: "creator", status: "label-1",
    }, ctx)).toEqual({
      text: "K9 Q4", email: "dana@acme.test", link: { url: "https://acme.test", text: "Acme Kennels" },
      date: { date: "2026-12-15" }, people: ["user-1"], status: "label-1",
    });
    // The lookup has no LinkedIn: the value is left unset.
    expect(fillValues(cols, { link: { url: "{lookup.linkedin}" }, text: "{lookup.linkedin}" }, ctx)).toEqual({});
    // Only a web address becomes a link: another scheme from a lookup's answer is left unset.
    const odd = (website: string) => fillValues(cols, { link: { url: "{lookup.website}" } }, { ...ctx, mail: { ...mail, "lookup.website": website } });
    expect(odd("javascript://%0Aalert(1)")).toEqual({});
    expect(odd("http://acme.test")).toEqual({ link: { url: "http://acme.test" } });
  });

  it("puts a reply's follow-up day in a Date column, and leaves it unset when there is none", () => {
    expect(isRunValue(cols[4]!, "{reply.follow_up}")).toBe(true);
    expect(splitValues(cols, { date: "{reply.follow_up}" })).toEqual({ fixed: {}, problems: [] });
    const reply = (followUp: string) => ({ ...ctx, mail: { ...mail, "reply.follow_up": followUp, "reply.reason": "Write in March" } });
    expect(fillValues(cols, { date: "{reply.follow_up}", text: "{reply.reason}" }, reply("2027-03-01"))).toEqual({ date: { date: "2027-03-01" }, text: "Write in March" });
    expect(fillValues(cols, { date: "{reply.follow_up}" }, reply(""))).toEqual({});
    expect(fillValues(cols, { date: "{reply.reason}" }, reply(""))).toEqual({});
  });
});
