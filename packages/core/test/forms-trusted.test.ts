import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { member } from "../src/db/schema/auth.ts";
import { formSubmissions } from "../src/db/schema/forms.ts";
import { RATE_PER_PERSON_PER_HOUR, REQUIRED_ANSWER } from "../src/form-text.ts";
import { hashIp } from "../src/forms/spam.ts";
import { type SubmitDeps, type SubmitMeta, submitForm } from "../src/forms/submit.ts";
import { addMember, bus, createTestAccount, db, testStorage } from "./helpers.ts";

const SECRET = "trusted-test-secret";
const THANKS = { text: "Thanks! Your answers were sent." };

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Support" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Support" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Email" });
  const form = await a.call("forms.create", {
    boardId: board.id, title: "Support",
    questions: [{ columnId: "name", label: "Subject", required: true }, { columnId: email.id, label: "Email", required: true }],
  });
  await a.call("forms.publish", { formId: form.id });
  let clock = Date.now();
  const turnstileCalls: string[] = [];
  // Turnstile set up and refusing everything: a trusted submission never asks it.
  const deps: SubmitDeps = {
    db, bus, storage: testStorage, formSecret: SECRET, now: () => new Date(clock),
    turnstile: { verify: async (token) => { turnstileCalls.push(token); return false; } },
  };
  /** What server code sends for a signed-in person: no honeypot, load time or Turnstile token. */
  const trusted = (userId: string, o: Partial<SubmitMeta> = {}): SubmitMeta => ({
    ip: null, honeypot: "", started: "", turnstileToken: null, session: null, trusted: { userId }, ...o,
  });
  const valid = (name = "Help") => ({ name, [email.id]: "ana@acme.test" });
  const submit = (answers: Record<string, unknown>, m: SubmitMeta) => submitForm(deps, form.token, answers, [], m);
  const itemsOf = async () => (await a.call("items.list", { boardId: board.id })).items;
  const tick = (ms: number) => { clock += ms; };
  return { a, board, form, email, deps, trusted, valid, submit, itemsOf, tick, turnstileCalls };
}

test("a trusted submission saves without a honeypot, load time or Turnstile token; the same call without trusted saves nothing", async () => {
  const { trusted, valid, submit, itemsOf, turnstileCalls } = await setup();
  expect(await submit(valid("Trusted"), trusted("user-1"))).toEqual({ ok: true, afterSubmit: THANKS });
  expect((await itemsOf()).map((i) => i.name)).toEqual(["Trusted"]);
  const { trusted: _, ...untrusted } = trusted("user-1");
  expect(await submit(valid("Public"), untrusted)).toEqual({ ok: true, afterSubmit: THANKS });
  expect((await itemsOf()).map((i) => i.name)).toEqual(["Trusted"]);
  expect(turnstileCalls).toEqual([]);
});

test("nothing in the answers makes a submission trusted", async () => {
  const { trusted, valid, submit, itemsOf } = await setup();
  const { trusted: _, ...untrusted } = trusted("user-1");
  expect(await submit({ ...valid("Sneaky"), trusted: { userId: "user-1" } }, untrusted)).toMatchObject({ ok: true });
  expect(await submit({ ...valid("Sneaky 2") }, { ...untrusted, trusted: undefined })).toMatchObject({ ok: true });
  expect(await itemsOf()).toEqual([]);
});

test("the 11th in an hour for one person is limited, counted by person and not address; another person isn't", async () => {
  const { form, trusted, valid, submit, itemsOf, tick } = await setup();
  for (let i = 0; i < RATE_PER_PERSON_PER_HOUR; i++) {
    expect(await submit(valid(`Ask ${i}`), trusted("user-1", { ip: `198.51.100.${i}` }))).toMatchObject({ ok: true });
  }
  expect(await itemsOf()).toHaveLength(RATE_PER_PERSON_PER_HOUR);
  expect(await submit(valid("Eleventh"), trusted("user-1", { ip: "203.0.113.99" }))).toEqual({ ok: false, reason: "limited" });
  // Same address as the first ten, another person.
  expect(await submit(valid("Someone else"), trusted("user-2", { ip: "198.51.100.0" }))).toMatchObject({ ok: true });
  expect(await itemsOf()).toHaveLength(RATE_PER_PERSON_PER_HOUR + 1);
  tick(61 * 60_000);
  expect(await submit(valid("An hour later"), trusted("user-1"))).toMatchObject({ ok: true });
  // The user id isn't stored in the clear: the key is a keyed hash with its own prefix.
  const rows = await db.select({ ipHash: formSubmissions.ipHash }).from(formSubmissions).where(eq(formSubmissions.formId, form.id));
  expect(rows.some((r) => r.ipHash?.includes("user-1"))).toBe(false);
  expect(rows.map((r) => r.ipHash)).not.toContain(hashIp(SECRET, "user-1"));
});

test("the per-form hourly cap still applies to a trusted submission, and answers limited", async () => {
  const { a, form, trusted, valid, submit, itemsOf } = await setup();
  await db.insert(formSubmissions).values(Array.from({ length: 100 }, () => ({ accountId: a.accountId, formId: form.id, ipHash: "x", createdAt: new Date() })));
  expect(await submit(valid(), trusted("user-1"))).toEqual({ ok: false, reason: "limited" });
  expect(await itemsOf()).toEqual([]);
});

test("a closed form, or one whose creator left, is still unavailable; required answers are still checked", async () => {
  const { a, board, form, email, trusted, valid, submit, deps } = await setup();
  expect(await submit({ name: "No email" }, trusted("user-1"))).toEqual({ ok: false, reason: "invalid", fields: { [email.id]: REQUIRED_ANSWER } });
  await a.call("forms.update", { formId: form.id, enabled: false });
  expect(await submit(valid(), trusted("user-1"))).toEqual({ ok: false, reason: "unavailable" });
  const mate = await addMember(a.accountId, "member");
  const theirs = await mate.call("forms.create", { boardId: board.id, title: "Mate's", questions: [{ columnId: "name", label: "Name", required: true }] });
  await mate.call("forms.publish", { formId: theirs.id });
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId)));
  expect(await submitForm(deps, theirs.token, { name: "x" }, [], trusted("user-1"))).toEqual({ ok: false, reason: "unavailable" });
});

test("an unknown form token is unavailable to a trusted submission too", async () => {
  const { trusted, deps } = await setup();
  expect(await submitForm(deps, "x".repeat(32), { name: "x" }, [], trusted("user-1"))).toEqual({ ok: false, reason: "unavailable" });
});
