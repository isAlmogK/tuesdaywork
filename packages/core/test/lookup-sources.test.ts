import { beforeEach, expect, test } from "vitest";
import { decryptSecret } from "../src/ai/crypto.ts";
import { lookupSources } from "../src/db/schema/lookup.ts";
import { runAction } from "../src/runtime/run.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeLookup, GOOD_KEY } from "./fake-lookup.ts";
import { addMember, bus, createTestAccount, db, TEST_SECRET, type TestAccount } from "./helpers.ts";

beforeEach(() => fakeLookup.reset());
const admin = async () => (await createTestAccount()).via("ui");
const stored = (a: TestAccount) => withAccount(db, a.accountId, (tx) => tx.select().from(lookupSources));

test("connecting Instantly checks the key, stores it encrypted and never returns it", async () => {
  const a = await admin();
  await expect(a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: "wrong" }))
    .rejects.toMatchObject({ code: "invalid", message: "Instantly didn't accept the key", details: { field: "apiKey" } });
  const out = await a.call("lookupSources.connect", { kind: "instantly", name: " Instantly ", apiKey: GOOD_KEY });
  expect(out).toMatchObject({ source: { kind: "instantly", name: "Instantly", url: null, status: "active", lastError: null }, signingSecret: null });
  const [row] = await stored(a);
  expect(row!.secret).not.toContain(GOOD_KEY);
  expect(decryptSecret(row!.secret, TEST_SECRET)).toBe(GOOD_KEY);
  const listed = await a.call("lookupSources.list", {});
  expect(listed).toMatchObject({ available: true, sources: [{ id: out.source.id, name: "Instantly", rules: [] }] });
  expect(JSON.stringify([out, listed])).not.toContain(GOOD_KEY);
});

test("connecting a URL makes a signing secret, shown once", async () => {
  const a = await admin();
  await expect(a.call("lookupSources.connect", { kind: "url", name: "Our CRM", url: "http://crm.example.com/lookup" }))
    .rejects.toMatchObject({ code: "invalid", details: { field: "url" } });
  await expect(a.call("lookupSources.connect", { kind: "url", name: "Our CRM", url: "https://user:pw@crm.example.com/lookup" }))
    .rejects.toMatchObject({ code: "invalid", details: { field: "url" } });
  const out = await a.call("lookupSources.connect", { kind: "url", name: "Our CRM", url: "https://crm.example.com/lookup" });
  expect(out.source).toMatchObject({ kind: "url", url: "https://crm.example.com/lookup", status: "active" });
  expect(out.signingSecret).toMatch(/^[A-Za-z0-9_-]{32}$/);
  const [row] = await stored(a);
  expect(decryptSecret(row!.secret, TEST_SECRET)).toBe(out.signingSecret);
  expect(JSON.stringify(await a.call("lookupSources.list", {}))).not.toContain(out.signingSecret!);
});

test("a kind needs its own field", async () => {
  const a = await admin();
  await expect(a.call("lookupSources.connect", { kind: "instantly", name: "Instantly" })).rejects.toMatchObject({ code: "invalid", details: { field: "apiKey" } });
  await expect(a.call("lookupSources.connect", { kind: "url", name: "Our CRM" })).rejects.toMatchObject({ code: "invalid", details: { field: "url" } });
});

test("update renames, and a new key is checked and clears needs attention", async () => {
  const a = await admin();
  const { source } = await a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  await withAccount(db, a.accountId, (tx) => tx.update(lookupSources).set({ status: "needs_attention", lastError: "Instantly didn't accept the key" }));
  expect(await a.call("lookupSources.update", { sourceId: source.id, name: "Instantly (Harbor)" })).toMatchObject({ name: "Instantly (Harbor)", status: "needs_attention" });
  await expect(a.call("lookupSources.update", { sourceId: source.id, apiKey: "wrong" })).rejects.toMatchObject({ code: "invalid", details: { field: "apiKey" } });
  expect(await a.call("lookupSources.update", { sourceId: source.id, apiKey: GOOD_KEY })).toMatchObject({ status: "active", lastError: null });
});

test("test asks the source about one address", async () => {
  const a = await admin();
  const { source } = await a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  fakeLookup.leads.set("dana@acme.test", [{ email: "dana@acme.test", first_name: "Dana", company_name: "Acme Kennels", lt_interest_status: 1 }]);
  expect((await a.call("lookupSources.test", { sourceId: source.id, email: "dana@acme.test" })).result)
    .toMatchObject({ found: true, firstName: "Dana", company: "Acme Kennels", interest: "interested" });
  expect((await a.call("lookupSources.test", { sourceId: source.id, email: "nobody@else.test" })).result.found).toBe(false);
});

test("disconnect deletes the source and its key", async () => {
  const a = await admin();
  const { source } = await a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  expect(await a.call("lookupSources.disconnect", { sourceId: source.id })).toEqual({ disconnected: true });
  expect(await stored(a)).toEqual([]);
});

test("only admins in the web app manage lookups", async () => {
  const a = await admin();
  const member = (await addMember(a.accountId, "member")).via("ui");
  await expect(member.call("lookupSources.list", {})).rejects.toMatchObject({ code: "forbidden" });
  await expect(a.via("mcp").call("lookupSources.list", {})).rejects.toMatchObject({ code: "forbidden", message: "Add and change sender lookups in Tuesday: Settings → Email." });
});

test("another team's lookup is not found", async () => {
  const a = await admin();
  const other = await admin();
  const { source } = await a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  await expect(other.call("lookupSources.update", { sourceId: source.id, name: "Mine" })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("lookupSources.test", { sourceId: source.id, email: "dana@acme.test" })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("lookupSources.disconnect", { sourceId: source.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await other.call("lookupSources.list", {})).sources).toEqual([]);
  expect(await stored(a)).toHaveLength(1);
});

test("without a secret key on the server, lookups are off", async () => {
  const a = await admin();
  const call = (name: string, input: unknown) => runAction({ db, bus }, { name, input, accountId: a.accountId, actor: a.actor });
  expect(await call("lookupSources.list", {})).toEqual({ available: false, sources: [] });
  await expect(call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY }))
    .rejects.toMatchObject({ code: "unavailable", message: "Sender lookups need TUESDAY_SECRET_KEY on the server." });
});
